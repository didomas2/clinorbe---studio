import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CalendarDays,
  CalendarOff,
  CalendarPlus,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Clock,
  Filter,
  LayoutGrid,
  List,
  Lock,
  MapPin,
  ShieldAlert,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import { useSession } from '@/src/app/SessionContext';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { AppointmentStatusIndicator } from '@/src/components/ui/StatusText';
import {
  AGENDA_COLOR_MODE_LABELS,
  AGENDA_PALETTE,
  CLINIC_DEFAULT_LOCATION_COLOR_KEY,
  DEFAULT_AGENDA_DISPLAY_PREFERENCES,
  DEFAULT_AGENDA_VISIBLE_FIELDS,
  calendarViewModeToPreference,
  filterAppointmentsByLocation,
  findUserWorkspacePreference,
  resolveAgendaCalendarViewMode,
  resolveAgendaDisplayPreferences,
  resolveAppointmentCardVisual,
  resolveAppointmentLocationName,
  resolveAuthorizedServiceLocations,
  resolveEntityPaletteKey,
} from '@/src/domain/agendaPreferencesRules';
import { OutOfScheduleConfirmationInput } from '@/src/domain/availabilityRules';
import {
  FlexibleBlockExceptionInput,
  getBlockDailyMinuteRange,
  getBlocksForDate,
} from '@/src/domain/scheduleBlockRules';
import { DragRescheduleProposal } from '@/src/hooks/useAppointmentDragDrop';
import { useClinicData } from '@/src/hooks/useClinicData';
import {
  addDaysToIsoDate,
  addMonthsToIsoDate,
  formatIsoDatePtBr,
  formatLongDatePtBr,
  formatMonthYearPtBr,
  formatShortWeekdayPtBr,
  getTodayIsoDate,
  getWeekDates,
} from '@/src/lib/date';
import {
  APPOINTMENT_STATUS_LABELS,
  APPOINTMENT_TYPE_LABELS,
} from '@/src/lib/locale';
import { isBackendPersistenceMode } from '@/src/lib/persistenceMode';
import { clinicService } from '@/src/services/clinicService';
import { organizationService } from '@/src/services/organizationService';
import {
  AgendaColorMode,
  AgendaDisplayPreferences,
  AgendaPaletteKey,
  AgendaViewPreference,
  AgendaVisibleFields,
  Appointment,
  AppointmentConflictDetail,
  AppointmentType,
  OutOfScheduleDetail,
  RescheduleReason,
  ScheduleBlock,
  ScheduleBlockConflictDetail,
  WaitlistEntry,
} from '@/src/types/models';
import { AgendaCustomizationPanel } from './AgendaCustomizationPanel';
import { AppointmentDetailModal } from './AppointmentDetailModal';
import { AppointmentFormModal } from './AppointmentFormModal';
import { DailyCalendarView } from './DailyCalendarView';
import { FlexibleBlockConfirmModal } from './FlexibleBlockConfirmModal';
import { MonthlyCalendar } from './MonthlyCalendar';
import {
  OutOfScheduleConfirmModal,
  OutOfScheduleConfirmationPayload,
} from './OutOfScheduleConfirmModal';
import {
  OverbookingConfirmModal,
  OverbookingConfirmationPayload,
} from './OverbookingConfirmModal';
import { RescheduleConfirmModal } from './RescheduleConfirmModal';
import { ScheduleBlockModal } from './ScheduleBlockModal';
import { WaitlistPanel } from './WaitlistPanel';
import { WeeklyCalendar } from './WeeklyCalendar';

type AgendaViewMode =
  | 'daily_calendar'
  | 'weekly_calendar'
  | 'monthly_calendar'
  | 'list'
  | 'waitlist';
type ListScope = 'day' | 'week';

export function AppointmentsPage() {
  const { snapshot, refresh } = useClinicData();
  const { activeProfessional, session } = useSession();
  const { showToast } = useToast();

  const timezone = snapshot?.clinic.timezone ?? 'America/Maceio';
  const todayIso = getTodayIsoDate(timezone);
  const currentUserId = session?.userId ?? 'demo-user';
  const activeOrgId = snapshot?.selectedOrganizationId ?? '';
  const activeClinicId = snapshot?.selectedClinicId ?? '';

  const authorizedLocations = useMemo(
    () =>
      snapshot
        ? resolveAuthorizedServiceLocations({
            serviceLocations: snapshot.serviceLocations,
            organizationId: activeOrgId,
            clinicId: activeClinicId,
            includeInactive: false,
          })
        : [],
    [snapshot, activeOrgId, activeClinicId]
  );

  const savedUserPreference = useMemo(
    () =>
      findUserWorkspacePreference(
        snapshot?.userWorkspacePreferences,
        activeOrgId,
        currentUserId
      ),
    [snapshot?.userWorkspacePreferences, activeOrgId, currentUserId]
  );

  const [viewMode, setViewMode] = useState<AgendaViewMode>('weekly_calendar');
  const [savedDefaultView, setSavedDefaultView] = useState<AgendaViewPreference>('week');
  const [listScope, setListScope] = useState<ListScope>('day');
  const [selectedDate, setSelectedDate] = useState<string>(todayIso);
  const [locationFilter, setLocationFilter] = useState<string>('all');
  const [professionalFilter, setProfessionalFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [agendaPreferences, setAgendaPreferences] = useState<AgendaDisplayPreferences>({
    ...DEFAULT_AGENDA_DISPLAY_PREFERENCES,
    visibleFields: { ...DEFAULT_AGENDA_VISIBLE_FIELDS },
    colorOverrides: {},
  });
  const [customizationOpen, setCustomizationOpen] = useState(false);
  const [savingPreferences, setSavingPreferences] = useState(false);
  const hydratedScopeRef = useRef<string>('');

  const [formOpen, setFormOpen] = useState(false);
  const [editingAppt, setEditingAppt] = useState<Appointment | null>(null);
  const [detailAppt, setDetailAppt] = useState<Appointment | null>(null);
  const [presetDateForNew, setPresetDateForNew] = useState<string>(todayIso);
  const [presetStartTimeForNew, setPresetStartTimeForNew] = useState<string | undefined>(undefined);
  const [presetEndTimeForNew, setPresetEndTimeForNew] = useState<string | undefined>(undefined);
  const [presetProfForNew, setPresetProfForNew] = useState<string | undefined>(undefined);
  const [presetLocationForNew, setPresetLocationForNew] = useState<string | undefined>(undefined);
  const [presetPatientForNew, setPresetPatientForNew] = useState<string | undefined>(undefined);
  const [presetTypeForNew, setPresetTypeForNew] = useState<AppointmentType | undefined>(undefined);
  const [presetWaitlistIdForNew, setPresetWaitlistIdForNew] = useState<string | undefined>(undefined);

  const [blockModalOpen, setBlockModalOpen] = useState(false);
  const [editingBlock, setEditingBlock] = useState<ScheduleBlock | null>(null);

  // Drag-and-drop confirmation & overbooking state
  const [rescheduleProposal, setRescheduleProposal] = useState<DragRescheduleProposal | null>(null);
  const [pendingRescheduleChoice, setPendingRescheduleChoice] = useState<{
    reason: RescheduleReason;
    professionalChangeConfirmed: boolean;
  } | null>(null);
  const [rescheduleOverbookingOpen, setRescheduleOverbookingOpen] = useState(false);
  const [rescheduleProfConflicts, setRescheduleProfConflicts] = useState<
    AppointmentConflictDetail[]
  >([]);
  const [reschedulePatConflicts, setReschedulePatConflicts] = useState<
    AppointmentConflictDetail[]
  >([]);
  const [rescheduleOutOfScheduleOpen, setRescheduleOutOfScheduleOpen] = useState(false);
  const [rescheduleOutOfScheduleDetail, setRescheduleOutOfScheduleDetail] =
    useState<OutOfScheduleDetail | null>(null);
  const [confirmedRescheduleOutOfSchedule, setConfirmedRescheduleOutOfSchedule] = useState<
    OutOfScheduleConfirmationInput | undefined
  >(undefined);
  const [confirmedRescheduleOverbooking, setConfirmedRescheduleOverbooking] = useState<
    Parameters<typeof clinicService.rescheduleAppointmentViaDragDrop>[0]['overbookingConfirmation']
  >(undefined);
  const [rescheduleFlexBlockOpen, setRescheduleFlexBlockOpen] = useState(false);
  const [rescheduleFlexBlocks, setRescheduleFlexBlocks] = useState<ScheduleBlockConflictDetail[]>(
    []
  );
  const [confirmedRescheduleFlexBlock, setConfirmedRescheduleFlexBlock] = useState<
    FlexibleBlockExceptionInput | undefined
  >(undefined);
  const [rescheduleSubmitting, setRescheduleSubmitting] = useState(false);

  const backendMode = isBackendPersistenceMode();
  const [backendAppointments, setBackendAppointments] = useState<Appointment[] | null>(null);
  const [backendAgendaError, setBackendAgendaError] = useState<string | null>(null);

  const weekDates = useMemo(() => getWeekDates(selectedDate), [selectedDate]);
  const weekDateSet = useMemo(() => new Set(weekDates), [weekDates]);
  const monthPrefix = selectedDate.slice(0, 7);

  useEffect(() => {
    if (!backendMode || !snapshot) return;
    let active = true;
    const isWeekly =
      viewMode === 'weekly_calendar' || (viewMode === 'list' && listScope === 'week');
    const isMonthly = viewMode === 'monthly_calendar';
    const dateFrom = isMonthly
      ? `${monthPrefix}-01`
      : isWeekly
        ? weekDates[0]
        : selectedDate;
    const dateTo = isMonthly
      ? `${monthPrefix}-31`
      : isWeekly
        ? weekDates[weekDates.length - 1]
        : selectedDate;

    void clinicService
      .queryAppointments({
        page: 1,
        pageSize: 100,
        professionalId: professionalFilter,
        status: statusFilter,
        dateFrom,
        dateTo,
      })
      .then((res) => {
        if (!active) return;
        if (res.ok && res.data) {
          setBackendAppointments(res.data.items);
          setBackendAgendaError(null);
        } else {
          setBackendAppointments([]);
          setBackendAgendaError(res.error ?? 'Erro ao consultar agendamentos no servidor backend.');
        }
      });

    return () => {
      active = false;
    };
  }, [
    backendMode,
    snapshot,
    viewMode,
    listScope,
    selectedDate,
    monthPrefix,
    weekDates,
    professionalFilter,
    statusFilter,
  ]);

  // Restaura preferências individuais da Agenda por (organizationId, userId) ao carregar ou trocar contexto
  useEffect(() => {
    if (!snapshot || !activeOrgId) return;
    const resolvedMode = resolveAgendaCalendarViewMode(savedUserPreference);
    const resolvedDisplay = resolveAgendaDisplayPreferences(
      savedUserPreference,
      authorizedLocations
    );
    const scopeKey = `${activeOrgId}:${currentUserId}`;
    const scopeChanged = hydratedScopeRef.current !== scopeKey;

    setSavedDefaultView(calendarViewModeToPreference(resolvedMode));
    setAgendaPreferences(resolvedDisplay);
    setLocationFilter(resolvedDisplay.selectedLocationId ?? 'all');

    if (scopeChanged) {
      hydratedScopeRef.current = scopeKey;
      setViewMode(resolvedMode);
    }
  }, [snapshot, activeOrgId, currentUserId, savedUserPreference, authorizedLocations]);

  const persistAgendaPreferences = async (patch: {
    defaultAgendaView?: AgendaViewPreference;
    selectedLocationId?: string;
    colorBy?: AgendaColorMode;
    colorOverrides?: Record<string, AgendaPaletteKey>;
    visibleFields?: Partial<AgendaVisibleFields>;
  }) => {
    if (backendMode) return;
    setSavingPreferences(true);
    const res = await organizationService.saveAgendaPreferences({
      userId: currentUserId,
      ...patch,
    });
    setSavingPreferences(false);
    if (!res.ok) {
      showToast({
        variant: 'error',
        title: 'Não foi possível salvar preferências da agenda',
        description: res.error,
      });
      return;
    }
    await refresh();
  };

  const handleSwitchCalendarView = (nextMode: 'daily_calendar' | 'weekly_calendar' | 'monthly_calendar') => {
    setViewMode(nextMode);
    const nextPref = calendarViewModeToPreference(nextMode);
    setSavedDefaultView(nextPref);
    void persistAgendaPreferences({ defaultAgendaView: nextPref });
  };

  const handleChangeLocationFilter = (nextLocationId: string) => {
    setLocationFilter(nextLocationId);
    setAgendaPreferences((prev) => ({ ...prev, selectedLocationId: nextLocationId }));
    void persistAgendaPreferences({ selectedLocationId: nextLocationId });
  };

  const handleSaveAgendaCustomization = async (
    nextDefaultView: AgendaViewPreference,
    nextPreferences: AgendaDisplayPreferences
  ): Promise<boolean> => {
    if (backendMode) {
      showToast({
        variant: 'error',
        title: 'Operação indisponível no modo backend',
        description:
          'A persistência remota da personalização visual da agenda ainda não está habilitada neste ambiente.',
      });
      return false;
    }
    setSavingPreferences(true);
    const sanitizedVisibleFields: AgendaVisibleFields = {
      ...nextPreferences.visibleFields,
      time: true,
      patient: true,
    };
    const res = await organizationService.saveAgendaPreferences({
      userId: currentUserId,
      defaultAgendaView: nextDefaultView,
      selectedLocationId: nextPreferences.selectedLocationId ?? locationFilter,
      colorBy: nextPreferences.colorBy,
      colorOverrides: nextPreferences.colorOverrides ?? {},
      visibleFields: sanitizedVisibleFields,
    });
    setSavingPreferences(false);
    if (!res.ok) {
      showToast({
        variant: 'error',
        title: 'Não foi possível salvar personalização da agenda',
        description: res.error,
      });
      return false;
    }
    setSavedDefaultView(nextDefaultView);
    setViewMode(resolveAgendaCalendarViewMode({ defaultAgendaView: nextDefaultView }));
    setAgendaPreferences({
      ...nextPreferences,
      selectedLocationId: nextPreferences.selectedLocationId ?? locationFilter,
      visibleFields: sanitizedVisibleFields,
    });
    await refresh();
    showToast({
      variant: 'success',
      title: 'Personalização da agenda salva',
      description: 'As preferências visuais, cores e campos dos cartões foram gravados com sucesso.',
    });
    return true;
  };

  const filteredAppointments = useMemo(() => {
    if (!snapshot) return [];
    const sourceList =
      backendMode && backendAppointments !== null ? backendAppointments : snapshot.appointments;
    const locationScoped = filterAppointmentsByLocation({
      appointments: sourceList,
      locationFilter,
      authorizedLocations,
    });
    return locationScoped
      .filter((a) => {
        if (professionalFilter !== 'all' && a.professionalId !== professionalFilter) {
          return false;
        }
        if (statusFilter !== 'all' && a.status !== statusFilter) {
          return false;
        }
        if (typeFilter !== 'all' && a.type !== typeFilter) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        const d = a.date.localeCompare(b.date);
        return d !== 0 ? d : a.startTime.localeCompare(b.startTime);
      });
  }, [
    snapshot,
    backendMode,
    backendAppointments,
    locationFilter,
    authorizedLocations,
    professionalFilter,
    statusFilter,
    typeFilter,
  ]);

  if (!snapshot) return null;

  const patientMap = new Map(snapshot.patients.map((p) => [p.id, p]));
  const profMap = new Map(snapshot.professionals.map((p) => [p.id, p]));

  const dayAppointments = filteredAppointments.filter((a) => a.date === selectedDate);
  const weekAppointments = filteredAppointments.filter((a) => weekDateSet.has(a.date));
  const monthAppointments = filteredAppointments.filter((a) => a.date.startsWith(monthPrefix));

  const isWeeklyActive =
    viewMode === 'weekly_calendar' || (viewMode === 'list' && listScope === 'week');
  const isMonthlyActive = viewMode === 'monthly_calendar';

  const periodAppointments = isMonthlyActive
    ? monthAppointments
    : isWeeklyActive
      ? weekAppointments
      : dayAppointments;
  const activePeriodCount = periodAppointments.filter((a) => a.status !== 'cancelado').length;
  const waitlistActiveCount = snapshot.waitlistEntries.filter(
    (w) => w.status === 'aguardando' || w.status === 'contatado'
  ).length;
  const dayBlocks = getBlocksForDate({
    blocks: snapshot.scheduleBlocks,
    isoDate: selectedDate,
    professionalFilter,
    timezone,
  });

  const prevNavLabel = isMonthlyActive
    ? 'Mês anterior'
    : isWeeklyActive
      ? 'Semana anterior'
      : 'Dia anterior';
  const nextNavLabel = isMonthlyActive
    ? 'Próximo mês'
    : isWeeklyActive
      ? 'Próxima semana'
      : 'Próximo dia';

  const handleNavigatePrev = () => {
    setSelectedDate((prev) => {
      if (isMonthlyActive) return addMonthsToIsoDate(prev, -1);
      return addDaysToIsoDate(prev, isWeeklyActive ? -7 : -1);
    });
  };

  const handleNavigateNext = () => {
    setSelectedDate((prev) => {
      if (isMonthlyActive) return addMonthsToIsoDate(prev, 1);
      return addDaysToIsoDate(prev, isWeeklyActive ? 7 : 1);
    });
  };

  const handleToday = () => {
    setSelectedDate(todayIso);
  };

  const openNewAppointment = (
    dateOverride?: string,
    startTimeOverride?: string,
    endTimeOverride?: string,
    explicitProfOverride?: string,
    waitlistEntry?: WaitlistEntry
  ) => {
    setEditingAppt(null);
    setPresetDateForNew(
      dateOverride ?? waitlistEntry?.preferredDateStart ?? selectedDate
    );
    setPresetStartTimeForNew(
      startTimeOverride ??
        (waitlistEntry?.preferredShift === 'tarde' ? '14:00' : undefined)
    );
    setPresetEndTimeForNew(
      endTimeOverride ??
        (waitlistEntry?.preferredShift === 'tarde' ? '14:45' : undefined)
    );
    setPresetProfForNew(
      explicitProfOverride !== undefined
        ? explicitProfOverride
        : waitlistEntry?.preferredProfessionalId !== undefined
          ? waitlistEntry.preferredProfessionalId
          : professionalFilter !== 'all'
            ? professionalFilter
            : undefined
    );
    setPresetPatientForNew(waitlistEntry?.patientId);
    setPresetTypeForNew(waitlistEntry?.preferredAppointmentType);
    setPresetWaitlistIdForNew(waitlistEntry?.id);
    const authorizedIds = new Set(authorizedLocations.map((l) => l.id));
    const preferredLoc =
      locationFilter !== 'all' && authorizedIds.has(locationFilter)
        ? locationFilter
        : savedUserPreference?.defaultServiceLocationId &&
            authorizedIds.has(savedUserPreference.defaultServiceLocationId)
          ? savedUserPreference.defaultServiceLocationId
          : undefined;
    setPresetLocationForNew(preferredLoc);
    setFormOpen(true);
  };

  const handleSelectFreeSlot = (date: string, startTime: string, endTime: string) => {
    openNewAppointment(
      date,
      startTime,
      endTime,
      professionalFilter !== 'all' ? professionalFilter : ''
    );
  };

  const handleSelectDayHeader = (date: string) => {
    setSelectedDate(date);
    setViewMode('daily_calendar');
  };

  const clearRescheduleState = () => {
    setRescheduleOverbookingOpen(false);
    setRescheduleOutOfScheduleOpen(false);
    setRescheduleOutOfScheduleDetail(null);
    setConfirmedRescheduleOutOfSchedule(undefined);
    setConfirmedRescheduleOverbooking(undefined);
    setRescheduleFlexBlockOpen(false);
    setRescheduleFlexBlocks([]);
    setConfirmedRescheduleFlexBlock(undefined);
    setRescheduleProposal(null);
    setPendingRescheduleChoice(null);
    setRescheduleProfConflicts([]);
    setReschedulePatConflicts([]);
    setRescheduleSubmitting(false);
  };

  const handleRequestReschedule = (proposal: DragRescheduleProposal) => {
    setPendingRescheduleChoice(null);
    setRescheduleProfConflicts([]);
    setReschedulePatConflicts([]);
    setRescheduleOverbookingOpen(false);
    setRescheduleOutOfScheduleOpen(false);
    setRescheduleOutOfScheduleDetail(null);
    setConfirmedRescheduleOutOfSchedule(undefined);
    setConfirmedRescheduleOverbooking(undefined);
    setRescheduleFlexBlockOpen(false);
    setRescheduleFlexBlocks([]);
    setConfirmedRescheduleFlexBlock(undefined);
    setRescheduleProposal(proposal);
  };

  const executeDragReschedule = async (params: {
    choice: { reason: RescheduleReason; professionalChangeConfirmed: boolean };
    overbookingConf?: Parameters<typeof clinicService.rescheduleAppointmentViaDragDrop>[0]['overbookingConfirmation'];
    outOfScheduleConf?: OutOfScheduleConfirmationInput;
    flexibleBlockConf?: FlexibleBlockExceptionInput;
  }) => {
    if (!rescheduleProposal) return;

    const authUserId =
      session?.userId ?? activeProfessional?.id ?? snapshot.professionals[0]?.id ?? '';

    setRescheduleSubmitting(true);
    const res = await clinicService.rescheduleAppointmentViaDragDrop(
      {
        appointmentId: rescheduleProposal.appointment.id,
        newDate: rescheduleProposal.targetDate,
        newStartTime: rescheduleProposal.newStartTime,
        newEndTime: rescheduleProposal.newEndTime,
        newProfessionalId: rescheduleProposal.targetProfessionalId,
        reason: params.choice.reason,
        professionalChangeConfirmed: params.choice.professionalChangeConfirmed,
        changedByUserId: authUserId,
        changedByProfessionalId: activeProfessional?.id,
        changedByName: activeProfessional?.name ?? 'Profissional demonstrativo',
        overbookingConfirmation: params.overbookingConf,
        outOfScheduleConfirmation: params.outOfScheduleConf,
        flexibleBlockExceptionConfirmation: params.flexibleBlockConf,
      },
      rescheduleProposal.appointment.rowVersion
    );
    setRescheduleSubmitting(false);

    if (!res.ok || !res.data) {
      if (res.hasRestrictiveBlockConflict) {
        showToast({
          variant: 'error',
          title: 'Movimentação bloqueada',
          description: res.error,
        });
        clearRescheduleState();
        return;
      }

      const flexConflicts = (res.scheduleBlockConflicts ?? []).filter(
        (b) => b.modality === 'flexivel'
      );
      if (flexConflicts.length > 0 && !params.flexibleBlockConf) {
        setRescheduleFlexBlocks(flexConflicts);
        setRescheduleFlexBlockOpen(true);
        return;
      }

      if (
        (res.conflictDetails && res.conflictDetails.length > 0) ||
        (res.patientConflictDetails && res.patientConflictDetails.length > 0)
      ) {
        setRescheduleProfConflicts(res.conflictDetails ?? []);
        setReschedulePatConflicts(res.patientConflictDetails ?? []);
        setRescheduleOverbookingOpen(true);
        if (params.overbookingConf) {
          showToast({
            variant: 'info',
            title: 'Conflitos atualizados no destino',
            description: 'Revise os conflitos identificados antes de confirmar o encaixe.',
          });
        }
        return;
      }

      if (res.outOfScheduleDetail) {
        setRescheduleOutOfScheduleDetail(res.outOfScheduleDetail);
        setRescheduleOverbookingOpen(false);
        setRescheduleOutOfScheduleOpen(true);
        return;
      }

      showToast({
        variant: 'error',
        title: 'Não foi possível reagendar',
        description: res.error,
      });
      clearRescheduleState();
      return;
    }

    await refresh();
    showToast({
      variant: 'success',
      title: res.data.overbooking?.isOverbooking
        ? 'Reagendamento com encaixe confirmado'
        : res.data.outOfSchedule?.authorized
          ? 'Reagendamento excepcional confirmado'
          : 'Agendamento reagendado',
      description: `${formatIsoDatePtBr(res.data.date)} · ${res.data.startTime}–${res.data.endTime}.`,
    });
    clearRescheduleState();
  };

  const handleConfirmReschedule = async (choice: {
    reason: RescheduleReason;
    professionalChangeConfirmed: boolean;
  }) => {
    setPendingRescheduleChoice(choice);
    await executeDragReschedule({ choice });
  };

  const handleConfirmRescheduleOverbooking = async (
    payload: OverbookingConfirmationPayload
  ) => {
    if (!rescheduleProposal || !pendingRescheduleChoice) return;
    const authUserId =
      session?.userId ?? activeProfessional?.id ?? snapshot.professionals[0]?.id ?? '';
    const overConf = {
      confirmed: true as const,
      reason: payload.reason,
      justification: payload.justification || undefined,
      patientConflictJustification: payload.patientConflictJustification || undefined,
      acknowledgedConflictIds: rescheduleProfConflicts.map((c) => c.conflictingAppointmentId),
      acknowledgedPatientConflictIds: reschedulePatConflicts.map(
        (c) => c.conflictingAppointmentId
      ),
      authorizedByUserId: authUserId,
      authorizedByProfessionalId: activeProfessional?.id,
      authorizedByName: activeProfessional?.name ?? 'Profissional demonstrativo',
    };
    setConfirmedRescheduleOverbooking(overConf);
    setRescheduleOverbookingOpen(false);
    await executeDragReschedule({
      choice: pendingRescheduleChoice,
      overbookingConf: overConf,
      outOfScheduleConf: confirmedRescheduleOutOfSchedule,
      flexibleBlockConf: confirmedRescheduleFlexBlock,
    });
  };

  const handleConfirmRescheduleOutOfSchedule = async (
    payload: OutOfScheduleConfirmationPayload
  ) => {
    if (!rescheduleProposal || !pendingRescheduleChoice) return;
    const authUserId =
      session?.userId ?? activeProfessional?.id ?? snapshot.professionals[0]?.id ?? '';
    const outConf: OutOfScheduleConfirmationInput = {
      confirmed: true,
      reason: payload.reason,
      justification: payload.justification || undefined,
      authorizedByUserId: authUserId,
      authorizedByProfessionalId: activeProfessional?.id,
      authorizedByName: activeProfessional?.name ?? 'Profissional demonstrativo',
    };
    setConfirmedRescheduleOutOfSchedule(outConf);
    setRescheduleOutOfScheduleOpen(false);
    await executeDragReschedule({
      choice: pendingRescheduleChoice,
      overbookingConf: confirmedRescheduleOverbooking,
      outOfScheduleConf: outConf,
      flexibleBlockConf: confirmedRescheduleFlexBlock,
    });
  };

  const handleConfirmRescheduleFlexBlock = async (justification: string) => {
    if (!rescheduleProposal || !pendingRescheduleChoice) return;
    const authUserId =
      session?.userId ?? activeProfessional?.id ?? snapshot.professionals[0]?.id ?? '';
    const flexConf: FlexibleBlockExceptionInput = {
      confirmed: true,
      acknowledgedBlockIds: rescheduleFlexBlocks.map((b) => b.blockId),
      justification,
      authorizedByUserId: authUserId,
      authorizedByProfessionalId: activeProfessional?.id,
      authorizedByName: activeProfessional?.name ?? 'Profissional demonstrativo',
    };
    setConfirmedRescheduleFlexBlock(flexConf);
    setRescheduleFlexBlockOpen(false);
    await executeDragReschedule({
      choice: pendingRescheduleChoice,
      overbookingConf: confirmedRescheduleOverbooking,
      outOfScheduleConf: confirmedRescheduleOutOfSchedule,
      flexibleBlockConf: flexConf,
    });
  };

  return (
    <div className="space-y-6">
      {backendMode && backendAgendaError && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-start gap-3 text-sm text-red-900"
        >
          <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Erro ao consultar agenda no servidor backend</p>
            <p className="text-xs text-red-800 mt-0.5">{backendAgendaError}</p>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold text-[#142D40] tracking-tight">
            Agenda
          </h1>
          <div className="flex flex-wrap items-center gap-2 mt-0.5">
            <p className="text-xs sm:text-sm text-[#64748B] capitalize">
              {viewMode === 'waitlist'
                ? 'Lista de espera demonstrativa'
                : isMonthlyActive
                  ? formatMonthYearPtBr(selectedDate, timezone)
                  : isWeeklyActive
                    ? `Semana de ${formatIsoDatePtBr(weekDates[0])} a ${formatIsoDatePtBr(weekDates[6])}`
                    : formatLongDatePtBr(selectedDate, timezone)}
            </p>
            {viewMode !== 'waitlist' && (
              <span className="font-mono tabular-nums text-xs font-medium text-[#142D40] bg-white border border-slate-200 rounded-md px-2 py-0.5">
                {activePeriodCount}{' '}
                {activePeriodCount === 1 ? 'atendimento ativo' : 'atendimentos ativos'} no período
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            onClick={() => {
              setEditingBlock(null);
              setBlockModalOpen(true);
            }}
            icon={<CalendarOff className="w-4 h-4" />}
          >
            Novo bloqueio
          </Button>
          <Button
            variant="primary"
            onClick={() => openNewAppointment()}
            icon={<CalendarPlus className="w-4 h-4" />}
          >
            Novo agendamento
          </Button>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col gap-3">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          {/* Date Navigation & Today */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-lg border border-slate-300 bg-white overflow-hidden">
              <button
                type="button"
                onClick={handleNavigatePrev}
                aria-label={prevNavLabel}
                title={prevNavLabel}
                className="h-9 px-2.5 text-[#172B3A] hover:bg-slate-50 border-r border-slate-200 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleToday}
                className="h-9 px-3 text-xs font-medium text-[#142D40] hover:bg-slate-50 cursor-pointer"
              >
                Hoje
              </button>
              <button
                type="button"
                onClick={handleNavigateNext}
                aria-label={nextNavLabel}
                title={nextNavLabel}
                className="h-9 px-2.5 text-[#172B3A] hover:bg-slate-50 border-l border-slate-200 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <input
              type="date"
              aria-label="Selecionar data na agenda"
              value={selectedDate}
              onChange={(e) => {
                if (e.target.value) setSelectedDate(e.target.value);
              }}
              className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-mono tabular-nums text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#24677D]/25 focus:border-[#24677D]"
            />

            {isWeeklyActive && (
              <span className="hidden sm:inline-flex items-center px-2.5 h-9 rounded-lg bg-[#F4F7FA] border border-slate-200 font-mono tabular-nums text-xs text-[#142D40]">
                {formatIsoDatePtBr(weekDates[0])} – {formatIsoDatePtBr(weekDates[6])}
              </span>
            )}

            {isMonthlyActive && (
              <span className="hidden sm:inline-flex items-center px-2.5 h-9 rounded-lg bg-[#F4F7FA] border border-slate-200 text-xs font-medium text-[#142D40]">
                {formatMonthYearPtBr(selectedDate, timezone)}
              </span>
            )}
          </div>

          {/* View Switcher */}
          <div className="flex flex-wrap items-center gap-3">
            {viewMode === 'list' && (
              <div
                role="group"
                aria-label="Período da lista"
                className="inline-flex items-center p-1 bg-[#F4F7FA] border border-slate-200 rounded-lg"
              >
                <button
                  type="button"
                  onClick={() => setListScope('day')}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    listScope === 'day'
                      ? 'bg-white text-[#142D40] shadow-xs'
                      : 'text-[#64748B] hover:text-[#172B3A]'
                  }`}
                >
                  Dia
                </button>
                <button
                  type="button"
                  onClick={() => setListScope('week')}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    listScope === 'week'
                      ? 'bg-white text-[#142D40] shadow-xs'
                      : 'text-[#64748B] hover:text-[#172B3A]'
                  }`}
                >
                  Semana
                </button>
              </div>
            )}

            <div
              role="group"
              aria-label="Modo de visualização da agenda"
              className="inline-flex flex-wrap items-center p-1 bg-[#F4F7FA] border border-slate-200 rounded-lg"
            >
              <button
                type="button"
                onClick={() => handleSwitchCalendarView('daily_calendar')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  viewMode === 'daily_calendar'
                    ? 'bg-white text-[#142D40] shadow-xs'
                    : 'text-[#64748B] hover:text-[#172B3A]'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>Diária</span>
              </button>
              <button
                type="button"
                onClick={() => handleSwitchCalendarView('weekly_calendar')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  viewMode === 'weekly_calendar'
                    ? 'bg-white text-[#142D40] shadow-xs'
                    : 'text-[#64748B] hover:text-[#172B3A]'
                }`}
              >
                <CalendarRange className="w-3.5 h-3.5" />
                <span>Semanal</span>
              </button>
              <button
                type="button"
                onClick={() => handleSwitchCalendarView('monthly_calendar')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  viewMode === 'monthly_calendar'
                    ? 'bg-white text-[#142D40] shadow-xs'
                    : 'text-[#64748B] hover:text-[#172B3A]'
                }`}
              >
                <Calendar className="w-3.5 h-3.5" />
                <span>Mensal</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  viewMode === 'list'
                    ? 'bg-white text-[#142D40] shadow-xs'
                    : 'text-[#64748B] hover:text-[#172B3A]'
                }`}
              >
                <List className="w-3.5 h-3.5" />
                <span>Lista</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('waitlist')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  viewMode === 'waitlist'
                    ? 'bg-white text-[#142D40] shadow-xs'
                    : 'text-[#64748B] hover:text-[#172B3A]'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>Lista de espera ({waitlistActiveCount})</span>
              </button>
            </div>
          </div>
        </div>

        {/* Filters Row: Attendance Location, Professional, Status, Appointment Type & Customization */}
        {viewMode !== 'waitlist' && (
          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#64748B]">
                <Filter className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Filtros:</span>
              </span>

              <select
                aria-label="Filtrar agenda por local de atendimento"
                value={locationFilter}
                onChange={(e) => handleChangeLocationFilter(e.target.value)}
                className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#24677D]/25 focus:border-[#24677D]"
              >
                <option value="all">Todos os locais autorizados</option>
                {authorizedLocations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filtrar agenda por profissional"
                value={professionalFilter}
                onChange={(e) => setProfessionalFilter(e.target.value)}
                className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#24677D]/25 focus:border-[#24677D]"
              >
                <option value="all">Todos os profissionais</option>
                {snapshot.professionals.map((prof) => (
                  <option key={prof.id} value={prof.id}>
                    {prof.name} ({prof.category})
                  </option>
                ))}
              </select>

              <select
                aria-label="Filtrar agenda por situação"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#24677D]/25 focus:border-[#24677D]"
              >
                <option value="all">Todas as situações</option>
                {Object.entries(APPOINTMENT_STATUS_LABELS).map(([val, label]) => (
                  <option key={val} value={val}>
                    {label}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filtrar agenda por tipo de atendimento"
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#24677D]/25 focus:border-[#24677D]"
              >
                <option value="all">Todos os tipos</option>
                {Object.entries(APPOINTMENT_TYPE_LABELS).map(([val, label]) => (
                  <option key={val} value={val}>
                    {label}
                  </option>
                ))}
              </select>

              {(locationFilter !== 'all' ||
                professionalFilter !== 'all' ||
                statusFilter !== 'all' ||
                typeFilter !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    handleChangeLocationFilter('all');
                    setProfessionalFilter('all');
                    setStatusFilter('all');
                    setTypeFilter('all');
                  }}
                  className="text-xs font-medium text-[#24677D] hover:underline cursor-pointer px-1"
                >
                  Limpar filtros
                </button>
              )}
            </div>

            <Button
              type="button"
              variant={customizationOpen ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setCustomizationOpen((prev) => !prev)}
              icon={<SlidersHorizontal className="w-3.5 h-3.5" />}
            >
              Personalizar
            </Button>
          </div>
        )}

        {/* Compact Color Legend when coloring by Location, Type, or Professional */}
        {viewMode !== 'waitlist' && agendaPreferences.colorBy !== 'status' && (
          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-[#64748B]">
            <span className="font-medium text-[#142D40]">
              Cores por {AGENDA_COLOR_MODE_LABELS[agendaPreferences.colorBy].toLowerCase()}:
            </span>
            {(agendaPreferences.colorBy === 'location'
              ? [
                  ...authorizedLocations.map((loc) => ({ key: loc.id, label: loc.name })),
                  {
                    key: CLINIC_DEFAULT_LOCATION_COLOR_KEY,
                    label: `${snapshot.clinic.tradeName || snapshot.clinic.name} (padrão)`,
                  },
                ]
              : agendaPreferences.colorBy === 'type'
                ? Object.entries(APPOINTMENT_TYPE_LABELS).map(([key, label]) => ({ key, label }))
                : snapshot.professionals.map((p) => ({ key: p.id, label: p.name }))
            ).map((item, _, arr) => {
              const palKey = resolveEntityPaletteKey({
                colorBy: agendaPreferences.colorBy,
                entityKey: item.key,
                orderedIds: arr.map((x) => x.key),
                colorOverrides: agendaPreferences.colorOverrides,
              });
              return (
                <span key={item.key} className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className={`w-2.5 h-2.5 rounded-full shrink-0 ${AGENDA_PALETTE[palKey].swatchClass}`}
                  />
                  <span className="text-[#172B3A]">{item.label}</span>
                </span>
              );
            })}
          </div>
        )}
      </div>

      {/* Inline Agenda Customization Panel */}
      {customizationOpen && viewMode !== 'waitlist' && (
        <AgendaCustomizationPanel
          defaultAgendaView={savedDefaultView}
          agendaPreferences={agendaPreferences}
          authorizedLocations={authorizedLocations}
          professionals={snapshot.professionals}
          clinic={snapshot.clinic}
          saving={savingPreferences}
          backendMode={backendMode}
          onSave={handleSaveAgendaCustomization}
          onClose={() => setCustomizationOpen(false)}
        />
      )}

      {/* Daily Calendar View */}
      {viewMode === 'daily_calendar' && (
        <DailyCalendarView
          selectedDate={selectedDate}
          todayIso={todayIso}
          appointments={dayAppointments}
          allOrgAppointments={snapshot.appointments}
          professionals={snapshot.professionals}
          availabilities={snapshot.professionalAvailabilities}
          scheduleBlocks={snapshot.scheduleBlocks}
          patients={snapshot.patients}
          serviceLocations={snapshot.serviceLocations}
          clinic={snapshot.clinic}
          agendaPreferences={agendaPreferences}
          organizationId={snapshot.selectedOrganizationId}
          timezone={timezone}
          selectedProfessionalFilter={professionalFilter}
          onSelectAppointment={(appt) => setDetailAppt(appt)}
          onSelectBlock={(block) => {
            setEditingBlock(block);
            setBlockModalOpen(true);
          }}
          onRequestReschedule={handleRequestReschedule}
        />
      )}

      {/* Weekly Calendar View */}
      {viewMode === 'weekly_calendar' && (
        <WeeklyCalendar
          weekDates={weekDates}
          todayIso={todayIso}
          appointments={weekAppointments}
          allOrgAppointments={snapshot.appointments}
          professionals={snapshot.professionals}
          availabilities={snapshot.professionalAvailabilities}
          scheduleBlocks={snapshot.scheduleBlocks}
          patients={snapshot.patients}
          serviceLocations={snapshot.serviceLocations}
          clinic={snapshot.clinic}
          agendaPreferences={agendaPreferences}
          organizationId={snapshot.selectedOrganizationId}
          timezone={timezone}
          selectedProfessionalFilter={professionalFilter}
          onSelectAppointment={(appt) => setDetailAppt(appt)}
          onSelectBlock={(block) => {
            setEditingBlock(block);
            setBlockModalOpen(true);
          }}
          onSelectFreeSlot={handleSelectFreeSlot}
          onSelectDayHeader={handleSelectDayHeader}
          onRequestReschedule={handleRequestReschedule}
        />
      )}

      {/* Monthly Calendar View */}
      {viewMode === 'monthly_calendar' && (
        <MonthlyCalendar
          selectedDate={selectedDate}
          todayIso={todayIso}
          appointments={filteredAppointments}
          scheduleBlocks={snapshot.scheduleBlocks}
          professionalFilter={professionalFilter}
          timezone={timezone}
          onSelectDay={handleSelectDayHeader}
          onCreateAppointmentForDate={(date) => openNewAppointment(date)}
        />
      )}

      {/* Waitlist View */}
      {viewMode === 'waitlist' && (
        <WaitlistPanel
          onScheduleFromWaitlist={(entry) =>
            openNewAppointment(undefined, undefined, undefined, undefined, entry)
          }
        />
      )}

      {/* Daily List View (preserved + shows active blocks) */}
      {viewMode === 'list' && listScope === 'day' && (
        <>
          {dayBlocks.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2">
              <p className="text-xs font-semibold text-[#142D40]">
                Bloqueios ativos em {formatIsoDatePtBr(selectedDate)}
              </p>
              <div className="flex flex-wrap gap-2">
                {dayBlocks.map((block) => {
                  const range = getBlockDailyMinuteRange(block);
                  const isRestrictive = block.modality === 'restritivo';
                  return (
                    <button
                      key={block.id}
                      type="button"
                      onClick={() => {
                        setEditingBlock(block);
                        setBlockModalOpen(true);
                      }}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                        isRestrictive
                          ? 'border-red-300 bg-red-50 text-red-950'
                          : 'border-amber-300 bg-amber-50 text-amber-950'
                      }`}
                    >
                      {isRestrictive ? (
                        <Lock className="w-3.5 h-3.5" />
                      ) : (
                        <ShieldAlert className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {block.title} ({range.label} ·{' '}
                        {block.professionalId
                          ? profMap.get(block.professionalId)?.name ?? 'Profissional'
                          : 'Toda a clínica'}
                        )
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {dayAppointments.length === 0 ? (
            <EmptyState
              icon={<CalendarDays className="w-5 h-5" />}
              title="Nenhum agendamento para esta data"
              description={`Não há registros na agenda para ${formatIsoDatePtBr(selectedDate)} com o filtro selecionado.`}
              action={
                <Button variant="primary" size="sm" onClick={() => openNewAppointment(selectedDate)}>
                  Novo agendamento nesta data
                </Button>
              }
            />
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="divide-y divide-slate-100">
                {dayAppointments.map((appt) => {
                  const patient = patientMap.get(appt.patientId);
                  const prof = profMap.get(appt.professionalId);
                  const isOverbooking = Boolean(appt.overbooking?.isOverbooking);
                  const locationName = resolveAppointmentLocationName({
                    appointment: appt,
                    serviceLocations: snapshot.serviceLocations,
                    clinic: snapshot.clinic,
                  });
                  const visual = resolveAppointmentCardVisual({
                    appointment: appt,
                    colorBy: agendaPreferences.colorBy,
                    colorOverrides: agendaPreferences.colorOverrides,
                    locations: snapshot.serviceLocations,
                    professionals: snapshot.professionals,
                  });
                  const procedureLabel =
                    appt.procedureNameSnapshot ||
                    APPOINTMENT_TYPE_LABELS[appt.type] ||
                    appt.type;
                  const visibleFields = agendaPreferences.visibleFields;

                  return (
                    <button
                      key={appt.id}
                      type="button"
                      onClick={() => setDetailAppt(appt)}
                      className={`w-full text-left px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#24677D] ${
                        isOverbooking ? 'bg-amber-50/35' : ''
                      }`}
                    >
                      <div className="flex items-start sm:items-center gap-4 min-w-0">
                        {visibleFields.time && (
                          <div
                            className={`font-mono tabular-nums text-xs font-semibold text-[#142D40] bg-[#F4F7FA] rounded-md px-3 py-2 shrink-0 flex items-center gap-1.5 ${
                              isOverbooking ? 'border border-amber-500' : 'border border-slate-200'
                            }`}
                          >
                            <span
                              aria-hidden="true"
                              className={`w-2 h-2 rounded-full shrink-0 ${visual.swatchClass}`}
                            />
                            <Clock className="w-3.5 h-3.5 text-[#24677D]" />
                            <span>
                              {appt.startTime} – {appt.endTime}
                            </span>
                          </div>
                        )}
                        <div className="min-w-0">
                          {visibleFields.patient && (
                            <div className="text-sm font-semibold text-[#172B3A] truncate">
                              {patient?.fullName ?? 'Paciente não identificado'}{' '}
                              <span className="font-mono text-xs font-normal text-[#64748B]">
                                {patient?.internalCode}
                              </span>
                            </div>
                          )}
                          {visibleFields.location && (
                            <div className="inline-flex items-center gap-1 text-xs text-[#24677D] font-medium mt-0.5 truncate max-w-full">
                              <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" />
                              <span className="truncate">{locationName}</span>
                            </div>
                          )}
                          <div className="text-xs text-[#64748B] flex flex-wrap items-center gap-1.5 mt-0.5">
                            {visibleFields.procedure && (
                              <span className="font-medium text-[#172B3A]">{procedureLabel}</span>
                            )}
                            {visibleFields.procedure && visibleFields.professional && (
                              <span aria-hidden="true">·</span>
                            )}
                            {visibleFields.professional && (
                              <span>{prof?.name ?? 'Profissional'}</span>
                            )}
                            {appt.notes && (
                              <>
                                {(visibleFields.procedure || visibleFields.professional) && (
                                  <span aria-hidden="true">·</span>
                                )}
                                <span className="truncate max-w-xs">{appt.notes}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {isOverbooking && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-amber-500 bg-amber-50 text-amber-900 text-xs font-medium whitespace-nowrap">
                            <AlertTriangle className="w-3 h-3" />
                            <span>Encaixe</span>
                          </span>
                        )}
                        {visibleFields.status ? (
                          <AppointmentStatusIndicator status={appt.status} />
                        ) : (
                          <span
                            aria-label={`Situação: ${visual.statusMeta.fullLabel}`}
                            title={`Situação: ${visual.statusMeta.fullLabel}`}
                            className="inline-flex items-center px-1.5 py-0.5 rounded border border-slate-300 bg-white text-xs font-semibold text-[#172B3A]"
                          >
                            {visual.statusMeta.symbol}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}

      {/* Weekly List View (preserved) */}
      {viewMode === 'list' && listScope === 'week' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-7 gap-3">
          {weekDates.map((date) => {
            const { weekday, dayMonth } = formatShortWeekdayPtBr(date);
            const isToday = date === todayIso;
            const items = filteredAppointments.filter((a) => a.date === date);

            return (
              <div
                key={date}
                className={`bg-white rounded-xl border flex flex-col min-h-[240px] ${
                  isToday ? 'border-[#24677D]' : 'border-slate-200'
                }`}
              >
                <div
                  className={`px-3 py-2.5 border-b flex items-center justify-between gap-2 rounded-t-xl ${
                    isToday
                      ? 'bg-[#142D40] text-white border-[#142D40]'
                      : 'bg-[#F4F7FA] text-[#172B3A] border-slate-200'
                  }`}
                >
                  <div>
                    <div className="text-xs font-semibold">{weekday}</div>
                    <div
                      className={`text-[11px] font-mono tabular-nums ${
                        isToday ? 'text-slate-200' : 'text-[#64748B]'
                      }`}
                    >
                      {dayMonth}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => openNewAppointment(date)}
                    title={`Agendar em ${dayMonth}`}
                    aria-label={`Novo agendamento em ${dayMonth}`}
                    className={`p-1 rounded hover:bg-black/10 cursor-pointer ${
                      isToday ? 'text-white' : 'text-[#24677D]'
                    }`}
                  >
                    <CalendarPlus className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="p-2 space-y-2 flex-1">
                  {items.length === 0 ? (
                    <p className="text-[11px] text-[#64748B] text-center py-6">Sem horários</p>
                  ) : (
                    items.map((appt) => {
                      const patient = patientMap.get(appt.patientId);
                      const prof = profMap.get(appt.professionalId);
                      const isOverbooking = Boolean(appt.overbooking?.isOverbooking);
                      const locationName = resolveAppointmentLocationName({
                        appointment: appt,
                        serviceLocations: snapshot.serviceLocations,
                        clinic: snapshot.clinic,
                      });
                      const visual = resolveAppointmentCardVisual({
                        appointment: appt,
                        colorBy: agendaPreferences.colorBy,
                        colorOverrides: agendaPreferences.colorOverrides,
                        locations: snapshot.serviceLocations,
                        professionals: snapshot.professionals,
                      });
                      const procedureLabel =
                        appt.procedureNameSnapshot ||
                        APPOINTMENT_TYPE_LABELS[appt.type] ||
                        appt.type;
                      const visibleFields = agendaPreferences.visibleFields;

                      return (
                        <button
                          key={appt.id}
                          type="button"
                          onClick={() => setDetailAppt(appt)}
                          className={`w-full text-left p-2.5 rounded-lg border text-xs transition-colors cursor-pointer ${visual.cardClasses} ${
                            isOverbooking ? 'border-amber-500 ring-1 ring-amber-400/50' : ''
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            {visibleFields.time && (
                              <span className="font-mono tabular-nums font-semibold">
                                {appt.startTime} – {appt.endTime}
                              </span>
                            )}
                            <span className="inline-flex items-center gap-1 shrink-0">
                              <span
                                aria-label={`Situação: ${visual.statusMeta.fullLabel}`}
                                title={`Situação: ${visual.statusMeta.fullLabel}`}
                                className="inline-flex items-center px-1 rounded border border-current/20 bg-white/60 text-[10px] font-semibold"
                              >
                                {visual.statusMeta.symbol}
                              </span>
                              {isOverbooking && (
                                <span className="text-[10px] font-semibold text-amber-900">
                                  Encaixe
                                </span>
                              )}
                            </span>
                          </div>
                          {visibleFields.patient && (
                            <div className="font-medium truncate mt-0.5">
                              {patient?.fullName ?? 'Paciente'}
                            </div>
                          )}
                          {visibleFields.location && (
                            <div className="inline-flex items-center gap-1 text-[11px] opacity-85 truncate max-w-full mt-0.5">
                              <MapPin className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                              <span className="truncate">{locationName}</span>
                            </div>
                          )}
                          {(visibleFields.procedure || visibleFields.professional) && (
                            <div className="text-[11px] opacity-80 truncate mt-0.5">
                              {[
                                visibleFields.procedure ? procedureLabel : null,
                                visibleFields.professional
                                  ? prof?.name.replace(/^(Dr\.|Dra\.)\s*/i, '').split(' ')[0]
                                  : null,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </div>
                          )}
                          {visibleFields.status && (
                            <div className="mt-1.5">
                              <AppointmentStatusIndicator status={appt.status} />
                            </div>
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Detail, Form & Reschedule Modals */}
      <AppointmentDetailModal
        appointment={detailAppt}
        onClose={() => setDetailAppt(null)}
        onEdit={(appt) => {
          setEditingAppt(appt);
          setFormOpen(true);
        }}
      />

      <AppointmentFormModal
        open={formOpen}
        onClose={() => {
          setFormOpen(false);
          setPresetPatientForNew(undefined);
          setPresetTypeForNew(undefined);
          setPresetWaitlistIdForNew(undefined);
          setPresetLocationForNew(undefined);
        }}
        editingAppointment={editingAppt}
        defaultPatientId={presetPatientForNew}
        defaultDate={presetDateForNew}
        defaultStartTime={presetStartTimeForNew}
        defaultEndTime={presetEndTimeForNew}
        defaultProfessionalId={presetProfForNew}
        defaultType={presetTypeForNew}
        defaultWaitlistEntryId={presetWaitlistIdForNew}
        defaultServiceLocationId={presetLocationForNew}
      />

      <ScheduleBlockModal
        open={blockModalOpen}
        onClose={() => {
          setBlockModalOpen(false);
          setEditingBlock(null);
        }}
        editingBlock={editingBlock}
        defaultDate={selectedDate}
        defaultProfessionalId={professionalFilter !== 'all' ? professionalFilter : undefined}
      />

      <RescheduleConfirmModal
        proposal={
          rescheduleOverbookingOpen || rescheduleOutOfScheduleOpen || rescheduleFlexBlockOpen
            ? null
            : rescheduleProposal
        }
        patient={
          rescheduleProposal ? patientMap.get(rescheduleProposal.appointment.patientId) : undefined
        }
        previousProfessional={
          rescheduleProposal
            ? profMap.get(rescheduleProposal.appointment.professionalId)
            : undefined
        }
        targetProfessional={
          rescheduleProposal ? profMap.get(rescheduleProposal.targetProfessionalId) : undefined
        }
        submitting={rescheduleSubmitting}
        onCancel={clearRescheduleState}
        onConfirm={(choice) => void handleConfirmReschedule(choice)}
      />

      <FlexibleBlockConfirmModal
        open={rescheduleFlexBlockOpen}
        onBack={clearRescheduleState}
        onConfirm={(justification) => void handleConfirmRescheduleFlexBlock(justification)}
        conflicts={rescheduleFlexBlocks}
        submitting={rescheduleSubmitting}
      />

      <OverbookingConfirmModal
        open={rescheduleOverbookingOpen}
        onBack={clearRescheduleState}
        onConfirm={(payload) => void handleConfirmRescheduleOverbooking(payload)}
        conflictDetails={rescheduleProfConflicts}
        patientConflictDetails={reschedulePatConflicts}
        submitting={rescheduleSubmitting}
      />

      <OutOfScheduleConfirmModal
        open={rescheduleOutOfScheduleOpen}
        onBack={clearRescheduleState}
        onConfirm={(payload) => void handleConfirmRescheduleOutOfSchedule(payload)}
        detail={rescheduleOutOfScheduleDetail}
        submitting={rescheduleSubmitting}
      />
    </div>
  );
}
