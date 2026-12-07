import { buildBrandExportFilename } from '@/shared/brand';
import { calculateBasisPointsCents, formatCentsBRL } from '@/src/domain/financialMath';
import type {
  Appointment,
  ClinicDataSnapshot,
  EntityId,
  FeeCalculationRecord,
  LocationRentalAgreement,
  MoneyCents,
  RecurringTaskFrequency,
  RemunerationCondition,
  RemunerationModel,
  ServiceLocation,
} from '@/src/types/models';

export const REMUNERATION_MODEL_LABELS: Record<RemunerationModel, string> = {
  valor_fixo: 'Valor fixo periódico',
  valor_por_atendimento: 'Valor por atendimento',
  valor_por_procedimento: 'Valor por procedimento',
  percentual_contratado: 'Percentual sobre valor contratado',
  percentual_receita_reconhecida: 'Percentual sobre receita reconhecida',
  percentual_recebimento: 'Percentual sobre valor efetivamente recebido',
  pagamento_hora: 'Pagamento por hora',
  pagamento_turno: 'Pagamento por turno',
  misto: 'Modelo misto (fixo + percentual)',
};

export interface CalculateFeeInput {
  condition: RemunerationCondition;
  organizationGrossCents: MoneyCents;
  eligibleBaseCents: MoneyCents;
  quantity?: number; // horas, turnos ou procedimentos
}

export interface CalculateFeeOutput {
  organizationGrossCents: MoneyCents;
  eligibleBaseCents: MoneyCents;
  calculatedFeeCents: MoneyCents;
  organizationRetainedCents: MoneyCents;
  summarySnapshot: string;
}

/**
 * Calcula honorários/repasses em centavos inteiros.
 * Exemplo de referência: 40% (4000 bp) sobre R$ 5.000,00 (500000 cents) => R$ 2.000,00 (200000 cents),
 * mantendo explicitamente R$ 5.000,00 como receita bruta da organização (nunca como receita própria do profissional).
 */
export function calculateRemunerationFee(input: CalculateFeeInput): CalculateFeeOutput {
  const { condition } = input;
  const qty = Math.max(0, input.quantity ?? 1);
  let calculatedFeeCents = 0;
  let summarySnapshot = `${REMUNERATION_MODEL_LABELS[condition.model]} (v${condition.versionNumber})`;

  switch (condition.model) {
    case 'valor_fixo':
    case 'valor_por_atendimento':
    case 'valor_por_procedimento': {
      const unit = Math.max(0, Math.round(condition.fixedAmountCents ?? 0));
      calculatedFeeCents = Math.round(unit * qty);
      summarySnapshot = `${formatCentsBRL(unit)} × ${qty} (${REMUNERATION_MODEL_LABELS[condition.model]}, v${condition.versionNumber})`;
      break;
    }
    case 'percentual_contratado':
    case 'percentual_receita_reconhecida':
    case 'percentual_recebimento': {
      const bp = Math.max(0, Math.round(condition.percentageBp ?? 0));
      calculatedFeeCents = calculateBasisPointsCents(input.eligibleBaseCents, bp);
      summarySnapshot = `${(bp / 100).toFixed(2).replace('.', ',')}% sobre ${condition.calculationBase.replace(/_/g, ' ')} (v${condition.versionNumber})`;
      break;
    }
    case 'pagamento_hora': {
      const rate = Math.max(0, Math.round(condition.hourlyRateCents ?? 0));
      calculatedFeeCents = Math.round(rate * qty);
      summarySnapshot = `${formatCentsBRL(rate)}/h × ${qty}h (v${condition.versionNumber})`;
      break;
    }
    case 'pagamento_turno': {
      const rate = Math.max(0, Math.round(condition.shiftRateCents ?? 0));
      calculatedFeeCents = Math.round(rate * qty);
      summarySnapshot = `${formatCentsBRL(rate)}/turno × ${qty} (v${condition.versionNumber})`;
      break;
    }
    case 'misto': {
      const fixedPart = Math.max(0, Math.round(condition.fixedAmountCents ?? 0));
      const bp = Math.max(0, Math.round(condition.percentageBp ?? 0));
      const pctPart = calculateBasisPointsCents(input.eligibleBaseCents, bp);
      calculatedFeeCents = fixedPart + pctPart;
      summarySnapshot = `${formatCentsBRL(fixedPart)} + ${(bp / 100).toFixed(2).replace('.', ',')}% (misto, v${condition.versionNumber})`;
      break;
    }
  }

  return {
    organizationGrossCents: input.organizationGrossCents,
    eligibleBaseCents: input.eligibleBaseCents,
    calculatedFeeCents,
    organizationRetainedCents: input.organizationGrossCents - calculatedFeeCents,
    summarySnapshot,
  };
}

/**
 * Calcula custo econômico de uso/aluguel de consultório externo (separado de comissão profissional).
 * Exemplo: 2 horas × R$ 100,00/hora (10000 cents) = R$ 200,00 (20000 cents).
 */
export function calculateExternalRentalCostCents(input: {
  agreement: LocationRentalAgreement;
  hours?: number;
  shifts?: number;
  proceduresCount?: number;
  grossRevenueCents?: MoneyCents;
}): {
  totalCostCents: MoneyCents;
  breakdown: string;
} {
  const { agreement } = input;
  const hours = Math.max(0, input.hours ?? 0);
  const shifts = Math.max(0, input.shifts ?? 0);
  const procs = Math.max(0, input.proceduresCount ?? 0);
  const gross = Math.max(0, input.grossRevenueCents ?? 0);

  let total = 0;
  const parts: string[] = [];

  if (agreement.model === 'aluguel_hora' || agreement.model === 'misto') {
    const cost = Math.round((agreement.hourlyRateCents ?? 0) * hours);
    if (cost > 0) {
      total += cost;
      parts.push(`${hours}h × ${formatCentsBRL(agreement.hourlyRateCents ?? 0)}/h`);
    }
  }
  if (agreement.model === 'aluguel_turno' || agreement.model === 'misto') {
    const cost = Math.round((agreement.shiftRateCents ?? 0) * shifts);
    if (cost > 0) {
      total += cost;
      parts.push(`${shifts} turno(s) × ${formatCentsBRL(agreement.shiftRateCents ?? 0)}`);
    }
  }
  if (agreement.model === 'mensalidade_fixa' || agreement.model === 'misto') {
    const cost = agreement.monthlyFeeCents ?? 0;
    if (cost > 0) {
      total += cost;
      parts.push(`Mensalidade ${formatCentsBRL(cost)}`);
    }
  }
  if (agreement.model === 'percentual_receita' || agreement.model === 'misto') {
    const cost = calculateBasisPointsCents(gross, agreement.percentageBp ?? 0);
    if (cost > 0) {
      total += cost;
      parts.push(`${((agreement.percentageBp ?? 0) / 100).toFixed(2)}% sobre receita`);
    }
  }
  if (agreement.model === 'taxa_procedimento' || agreement.model === 'misto') {
    const cost = Math.round((agreement.perProcedureFeeCents ?? 0) * (procs || 1));
    if (cost > 0) {
      total += cost;
      parts.push(`Taxa procedimento ${formatCentsBRL(cost)}`);
    }
  }
  if (
    agreement.model === 'taxa_equipamento' ||
    agreement.model === 'taxa_procedimento' ||
    agreement.model === 'misto'
  ) {
    const cost = agreement.equipmentFeeCents ?? 0;
    if (cost > 0) {
      total += cost;
      parts.push(`Taxa equipamento ${formatCentsBRL(cost)}`);
    }
  }

  return {
    totalCostCents: total,
    breakdown: parts.length > 0 ? parts.join(' + ') : 'Sem incidência no período',
  };
}

/**
 * Bloqueia vinculação duplicada de honorário a um segundo repasse financeiro.
 */
export function validateFeePayoutLink(record: FeeCalculationRecord): {
  allowed: boolean;
  error?: string;
} {
  if (record.linkedPayoutId || record.status === 'pago') {
    return {
      allowed: false,
      error:
        'Repasse duplicado bloqueado: este honorário já foi vinculado a um repasse/pagamento registrado.',
    };
  }
  if (record.status === 'estornado') {
    return {
      allowed: false,
      error: 'Honorário estornado não pode ser incluído em repasse.',
    };
  }
  return { allowed: true };
}

/**
 * Gera chave determinística de ocorrência por período para impedir duplicação
 * de tarefas recorrentes no mesmo período.
 */
export function buildRecurringTaskOccurrenceKey(
  templateId: EntityId,
  frequency: RecurringTaskFrequency,
  referenceDateIso: string
): string {
  const [yearStr, monthStr, dayStr] = referenceDateIso.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);

  if (frequency === 'diaria') {
    return `${templateId}:${referenceDateIso}`;
  }
  if (frequency === 'mensal') {
    return `${templateId}:${yearStr}-${monthStr}`;
  }

  // Calcula número da semana ISO aproximado de forma puramente civil/UTC
  const dateUtc = new Date(Date.UTC(year, month - 1, day));
  const startOfYear = new Date(Date.UTC(year, 0, 1));
  const dayOfYear = Math.floor((dateUtc.getTime() - startOfYear.getTime()) / 86400000) + 1;
  const weekNumber = Math.ceil(dayOfYear / 7);

  if (frequency === 'quinzenal') {
    const biweekNumber = Math.ceil(weekNumber / 2);
    return `${templateId}:${yearStr}-BW${String(biweekNumber).padStart(2, '0')}`;
  }
  return `${templateId}:${yearStr}-W${String(weekNumber).padStart(2, '0')}`;
}

export interface OrganizationalDashboardMetrics {
  ownUnitsCount: number;
  externalLocationsCount: number;
  activeRoomsCount: number;
  activeSharedResourcesCount: number;
  activeProfessionalsCount: number;
  activeEmployeesCount: number;
  employeesWithoutAppAccessCount: number;
  activeTeamsCount: number;
  activeReservationsCount: number;
  totalAppointmentsCount: number;
  completedAppointmentsCount: number;
  openInternalTasksCount: number;
  overdueInternalTasksCount: number;
  activeAnnouncementsCount: number;
  totalOrganizationGrossFromFeesCents: MoneyCents;
  totalCalculatedFeesCents: MoneyCents;
  estimatedExternalRentalExposureCents: MoneyCents;
}

export function computeOrganizationDashboardMetrics(
  snapshot: ClinicDataSnapshot,
  todayIso: string
): OrganizationalDashboardMetrics {
  const locations = snapshot.serviceLocations ?? [];
  const rooms = snapshot.careRooms ?? [];
  const resources = snapshot.sharedResources ?? [];
  const employees = snapshot.employeeProfiles ?? [];
  const teams = snapshot.organizationTeams ?? [];
  const reservations = snapshot.resourceReservations ?? [];
  const tasks = snapshot.internalTasks ?? [];
  const announcements = snapshot.internalAnnouncements ?? [];
  const fees = snapshot.feeCalculationRecords ?? [];
  const rentals = snapshot.locationRentalAgreements ?? [];

  const ownUnitsCount = locations.filter((l) => l.active && l.ownership === 'unidade_propria').length;
  const externalLocationsCount = locations.filter(
    (l) => l.active && l.ownership === 'local_externo'
  ).length;
  const activeRoomsCount = rooms.filter((r) => r.active).length;
  const activeSharedResourcesCount = resources.filter((r) => r.active).length;
  const activeProfessionalsCount = snapshot.professionals.filter((p) => p.active).length;
  const activeEmployees = employees.filter((e) => e.status === 'ativo');
  const employeesWithoutAppAccessCount = activeEmployees.filter((e) => !e.hasAppAccess).length;
  const activeTeamsCount = teams.filter((t) => t.active).length;
  const activeReservationsCount = reservations.filter((r) => r.status === 'reservado').length;

  const nonCancelledAppts = snapshot.appointments.filter((a) => a.status !== 'cancelado');
  const completedAppointmentsCount = snapshot.appointments.filter(
    (a) => a.status === 'concluido'
  ).length;

  const openTasks = tasks.filter((t) => t.status !== 'concluida' && t.status !== 'cancelada');
  const overdueTasks = openTasks.filter((t) => t.dueDate < todayIso);
  const activeAnnouncementsCount = announcements.filter(
    (a) => a.active && a.validUntil >= todayIso
  ).length;

  const nonReversedFees = fees.filter((f) => f.status !== 'estornado');
  const totalOrganizationGrossFromFeesCents = nonReversedFees.reduce(
    (sum, f) => sum + f.organizationGrossCents,
    0
  );
  const totalCalculatedFeesCents = nonReversedFees.reduce(
    (sum, f) => sum + f.calculatedFeeCents,
    0
  );

  // Estimativa conservadora de referência mensal/unitária para contratos ativos de locação externa
  const estimatedExternalRentalExposureCents = rentals
    .filter((r) => r.active)
    .reduce(
      (sum, r) =>
        sum +
        (r.monthlyFeeCents ?? 0) +
        (r.hourlyRateCents ? r.hourlyRateCents * 8 : 0) +
        (r.perProcedureFeeCents ?? 0),
      0
    );

  return {
    ownUnitsCount,
    externalLocationsCount,
    activeRoomsCount,
    activeSharedResourcesCount,
    activeProfessionalsCount,
    activeEmployeesCount: activeEmployees.length,
    employeesWithoutAppAccessCount,
    activeTeamsCount,
    activeReservationsCount,
    totalAppointmentsCount: nonCancelledAppts.length,
    completedAppointmentsCount,
    openInternalTasksCount: openTasks.length,
    overdueInternalTasksCount: overdueTasks.length,
    activeAnnouncementsCount,
    totalOrganizationGrossFromFeesCents,
    totalCalculatedFeesCents,
    estimatedExternalRentalExposureCents,
  };
}

export interface ProfessionalProductivityRow {
  professionalId: EntityId;
  professionalName: string;
  specialty: string;
  active: boolean;
  scheduledCount: number;
  completedCount: number;
  noShowCount: number;
  attendanceRatePct: number;
  calculatedFeesCents: MoneyCents;
  organizationGrossLinkedCents: MoneyCents;
  disclaimer: string;
}

/**
 * Produtividade profissional derivada exclusivamente de registros existentes.
 * Explicitamente NÃO associa volume financeiro à qualidade clínica.
 */
export function computeProfessionalProductivityRows(
  snapshot: ClinicDataSnapshot
): ProfessionalProductivityRow[] {
  const fees = (snapshot.feeCalculationRecords ?? []).filter((f) => f.status !== 'estornado');

  return snapshot.professionals.map((prof) => {
    const profAppts = snapshot.appointments.filter(
      (a) => a.professionalId === prof.id && a.status !== 'cancelado'
    );
    const completed = profAppts.filter((a) => a.status === 'concluido').length;
    const noShows = profAppts.filter((a) => a.status === 'nao_compareceu').length;
    const rate = profAppts.length > 0 ? Math.round((completed / profAppts.length) * 100) : 0;

    const profFees = fees.filter((f) => f.professionalId === prof.id);
    const calculatedFeesCents = profFees.reduce((s, f) => s + f.calculatedFeeCents, 0);
    const organizationGrossLinkedCents = profFees.reduce((s, f) => s + f.organizationGrossCents, 0);

    return {
      professionalId: prof.id,
      professionalName: prof.name,
      specialty: prof.specialty,
      active: prof.active,
      scheduledCount: profAppts.length,
      completedCount: completed,
      noShowCount: noShows,
      attendanceRatePct: rate,
      calculatedFeesCents,
      organizationGrossLinkedCents,
      disclaimer:
        'Indicador estritamente operacional/financeiro — volume financeiro não representa qualidade clínica.',
    };
  });
}

export interface UnitPerformanceRow {
  locationId: EntityId;
  locationName: string;
  ownership: ServiceLocation['ownership'];
  kind: ServiceLocation['kind'];
  active: boolean;
  roomsCount: number;
  reservationsCount: number;
  appointmentsCount: number;
  organizationGrossCents: MoneyCents;
  calculatedFeesCents: MoneyCents;
  comparabilityNote: string;
}

/**
 * Comparativo de desempenho por unidade própria e local externo,
 * destacando métricas não comparáveis e excluindo receitas de terceiros.
 */
export function computeUnitPerformanceRows(snapshot: ClinicDataSnapshot): UnitPerformanceRow[] {
  const locations = snapshot.serviceLocations ?? [];
  const rooms = snapshot.careRooms ?? [];
  const reservations = snapshot.resourceReservations ?? [];
  const fees = (snapshot.feeCalculationRecords ?? []).filter((f) => f.status !== 'estornado');

  return locations.map((loc) => {
    const locRooms = rooms.filter((r) => r.serviceLocationId === loc.id && r.active);
    const locReservations = reservations.filter(
      (r) => r.serviceLocationId === loc.id && r.status === 'reservado'
    );
    const locAppts = snapshot.appointments.filter(
      (a: Appointment) => a.serviceLocationId === loc.id && a.status !== 'cancelado'
    );
    const locFees = fees.filter((f) => f.serviceLocationId === loc.id);
    const gross = locFees.reduce((s, f) => s + f.organizationGrossCents, 0);
    const totalFees = locFees.reduce((s, f) => s + f.calculatedFeeCents, 0);

    return {
      locationId: loc.id,
      locationName: loc.name,
      ownership: loc.ownership,
      kind: loc.kind,
      active: loc.active,
      roomsCount: locRooms.length,
      reservationsCount: locReservations.length,
      appointmentsCount: locAppts.length,
      organizationGrossCents: gross,
      calculatedFeesCents: totalFees,
      comparabilityNote:
        loc.ownership === 'local_externo'
          ? 'Local externo: considera apenas atendimentos e valores da sua organização (receita de terceiros excluída; não comparável diretamente a unidade própria).'
          : 'Unidade própria: métricas comparáveis entre unidades próprias da organização.',
    };
  });
}

export type OrganizationalCsvReportId =
  | 'profissionais'
  | 'colaboradores'
  | 'equipes'
  | 'unidades_locais'
  | 'salas_recursos'
  | 'reservas_recursos'
  | 'escalas_vigentes'
  | 'ausencias'
  | 'condicoes_remuneracao'
  | 'honorarios_repasses'
  | 'tarefas_internas'
  | 'produtividade_unidades';

export interface OrganizationalReportMeta {
  id: OrganizationalCsvReportId;
  title: string;
  description: string;
}

export const ORGANIZATIONAL_CSV_REPORTS: readonly OrganizationalReportMeta[] = [
  {
    id: 'profissionais',
    title: '1. Profissionais e vínculos',
    description: 'Cadastro profissional, especialidades, conselho (não validado) e status de vínculo.',
  },
  {
    id: 'colaboradores',
    title: '2. Colaboradores administrativos',
    description: 'Equipe operacional com separação explícita de acesso ao aplicativo.',
  },
  {
    id: 'equipes',
    title: '3. Equipes e coordenações',
    description: 'Composição de equipes e coordenadores cadastrados.',
  },
  {
    id: 'unidades_locais',
    title: '4. Unidades próprias e locais externos',
    description: 'Estabelecimentos com distinção de posse e isolamento de prontuários.',
  },
  {
    id: 'salas_recursos',
    title: '5. Salas e recursos reserváveis',
    description: 'Salas exclusivas e equipamentos compartilháveis com capacidade.',
  },
  {
    id: 'reservas_recursos',
    title: '6. Reservas de salas e recursos',
    description: 'Ocupação agendada por local, sala, recurso e profissional.',
  },
  {
    id: 'escalas_vigentes',
    title: '7. Escalas profissionais versionadas',
    description: 'Versões de escala, vigência, recorrência e total de turnos.',
  },
  {
    id: 'ausencias',
    title: '8. Ausências administrativas',
    description: 'Férias, congressos e afastamentos sem dados clínicos sensíveis.',
  },
  {
    id: 'condicoes_remuneracao',
    title: '9. Condições de remuneração e aluguel',
    description: 'Modelos versionados de honorários e acordos de locação externa.',
  },
  {
    id: 'honorarios_repasses',
    title: '10. Honorários e repasses apurados',
    description: 'Snapshots históricos separando receita bruta organizacional e honorário devido.',
  },
  {
    id: 'tarefas_internas',
    title: '11. Central de tarefas internas',
    description: 'Tarefas operacionais, administrativas, financeiras e recorrências.',
  },
  {
    id: 'produtividade_unidades',
    title: '12. Produtividade e desempenho por unidade',
    description: 'Resumo operacional por profissional e unidade com notas de comparabilidade.',
  },
];

export function buildOrganizationalCsvReport(
  reportId: OrganizationalCsvReportId,
  snapshot: ClinicDataSnapshot,
  dateTag: string
): { filename: string; headers: string[]; rows: Array<Array<string | number>> } {
  const locById = new Map((snapshot.serviceLocations ?? []).map((l) => [l.id, l.name]));
  const profById = new Map(snapshot.professionals.map((p) => [p.id, p.name]));
  const roomById = new Map((snapshot.careRooms ?? []).map((r) => [r.id, r.name]));
  const resById = new Map((snapshot.sharedResources ?? []).map((r) => [r.id, r.name]));

  switch (reportId) {
    case 'profissionais': {
      const extByProf = new Map(
        (snapshot.professionalExtendedProfiles ?? []).map((e) => [e.professionalId, e])
      );
      const linkByProf = new Map(
        (snapshot.professionalOrgLinks ?? []).map((l) => [l.professionalId, l])
      );
      return {
        filename: buildBrandExportFilename(`profissionais-${dateTag}`, 'csv'),
        headers: ['Nome', 'Profissão', 'Especialidades', 'Conselho', 'Registro (não verificado)', 'Vínculo', 'Status'],
        rows: snapshot.professionals.map((p) => {
          const ext = extByProf.get(p.id);
          const link = linkByProf.get(p.id);
          return [
            p.name,
            ext?.profession ?? p.category,
            (ext?.specialties ?? [p.specialty]).join('; '),
            p.council,
            p.registrationNumber,
            link?.linkType ?? 'nao_informado',
            p.active ? 'Ativo' : 'Inativo',
          ];
        }),
      };
    }
    case 'colaboradores':
      return {
        filename: buildBrandExportFilename(`colaboradores-${dateTag}`, 'csv'),
        headers: ['Nome', 'Cargo', 'Local', 'Vínculo declarado', 'Acesso ao app', 'Status', 'E-mail'],
        rows: (snapshot.employeeProfiles ?? []).map((e) => [
          e.fullName,
          e.jobTitle,
          e.serviceLocationId ? (locById.get(e.serviceLocationId) ?? '-') : '-',
          e.declaredLinkType,
          e.hasAppAccess ? 'Sim' : 'Sem acesso',
          e.status,
          e.email,
        ]),
      };
    case 'equipes':
      return {
        filename: buildBrandExportFilename(`equipes-${dateTag}`, 'csv'),
        headers: ['Equipe', 'Categoria', 'Coordenador', 'Integrantes', 'Status'],
        rows: (snapshot.organizationTeams ?? []).map((t) => [
          t.name,
          t.category,
          t.coordinatorName ?? '-',
          t.members.map((m) => m.personNameSnapshot).join('; '),
          t.active ? 'Ativa' : 'Inativa',
        ]),
      };
    case 'unidades_locais':
      return {
        filename: buildBrandExportFilename(`unidades-locais-${dateTag}`, 'csv'),
        headers: ['Código', 'Nome', 'Posse', 'Tipo', 'Responsável', 'Isolamento externo', 'Status'],
        rows: (snapshot.serviceLocations ?? []).map((l) => [
          l.internalCode,
          l.name,
          l.ownership === 'unidade_propria' ? 'Unidade própria' : 'Local externo',
          l.kind,
          l.responsibleName ?? '-',
          l.isolateRecordsFromExternalOwner ? 'Isolado' : 'Verificar',
          l.active ? 'Ativo' : 'Inativo',
        ]),
      };
    case 'salas_recursos':
      return {
        filename: buildBrandExportFilename(`salas-recursos-${dateTag}`, 'csv'),
        headers: ['Categoria', 'Nome', 'Local', 'Exclusivo', 'Capacidade simultânea', 'Status'],
        rows: [
          ...(snapshot.careRooms ?? []).map((r) => [
            `Sala (${r.roomType})`,
            r.name,
            locById.get(r.serviceLocationId) ?? '-',
            r.exclusive ? 'Sim' : 'Não',
            r.exclusive ? 1 : r.capacity,
            r.active ? 'Ativa' : 'Inativa',
          ]),
          ...(snapshot.sharedResources ?? []).map((res) => [
            `Recurso (${res.category})`,
            res.name,
            locById.get(res.serviceLocationId) ?? '-',
            res.exclusive ? 'Sim' : 'Não',
            res.maxConcurrentReservations,
            res.active ? 'Ativo' : 'Inativo',
          ]),
        ],
      };
    case 'reservas_recursos':
      return {
        filename: buildBrandExportFilename(`reservas-recursos-${dateTag}`, 'csv'),
        headers: ['Data', 'Início', 'Fim', 'Local', 'Sala', 'Recurso', 'Profissional', 'Status'],
        rows: (snapshot.resourceReservations ?? []).map((r) => [
          r.date,
          r.startTime,
          r.endTime,
          locById.get(r.serviceLocationId) ?? '-',
          r.roomId ? (roomById.get(r.roomId) ?? '-') : '-',
          r.resourceId ? (resById.get(r.resourceId) ?? '-') : '-',
          profById.get(r.professionalId) ?? '-',
          r.status,
        ]),
      };
    case 'escalas_vigentes':
      return {
        filename: buildBrandExportFilename(`escalas-${dateTag}`, 'csv'),
        headers: ['Profissional', 'Versão', 'Título', 'Recorrência', 'Vigência início', 'Vigência fim', 'Turnos', 'Status'],
        rows: (snapshot.professionalScheduleVersions ?? []).map((s) => [
          profById.get(s.professionalId) ?? '-',
          `v${s.versionNumber}`,
          s.title,
          s.recurrence,
          s.effectiveFrom,
          s.effectiveTo ?? 'Indeterminada',
          s.slots.length,
          s.status,
        ]),
      };
    case 'ausencias':
      return {
        filename: buildBrandExportFilename(`ausencias-${dateTag}`, 'csv'),
        headers: ['Pessoa', 'Perfil', 'Tipo administrativo', 'Início', 'Fim', 'Consultas impactadas', 'Status'],
        rows: (snapshot.absenceRecords ?? []).map((a) => [
          a.personNameSnapshot,
          a.personKind === 'professional' ? 'Profissional' : 'Colaborador',
          a.type,
          a.startDate,
          a.endDate,
          a.impactedAppointmentIds.length,
          a.status,
        ]),
      };
    case 'condicoes_remuneracao':
      return {
        filename: buildBrandExportFilename(`contratos-remuneracao-${dateTag}`, 'csv'),
        headers: ['Tipo', 'Profissional / Local', 'Versão / Modelo', 'Base / Valor', 'Vigência', 'Status'],
        rows: [
          ...(snapshot.remunerationConditions ?? []).map((c) => [
            'Remuneração profissional',
            profById.get(c.professionalId) ?? '-',
            `v${c.versionNumber} · ${REMUNERATION_MODEL_LABELS[c.model]}`,
            c.percentageBp
              ? `${(c.percentageBp / 100).toFixed(2)}% (${c.calculationBase})`
              : formatCentsBRL(c.fixedAmountCents ?? c.hourlyRateCents ?? c.shiftRateCents ?? 0),
            c.effectiveFrom,
            c.status,
          ]),
          ...(snapshot.locationRentalAgreements ?? []).map((r) => [
            'Aluguel local externo',
            locById.get(r.serviceLocationId) ?? '-',
            r.model,
            formatCentsBRL(
              r.hourlyRateCents ?? r.shiftRateCents ?? r.monthlyFeeCents ?? r.perProcedureFeeCents ?? 0
            ),
            r.effectiveFrom,
            r.active ? 'Ativo' : 'Inativo',
          ]),
        ],
      };
    case 'honorarios_repasses':
      return {
        filename: buildBrandExportFilename(`honorarios-repasses-${dateTag}`, 'csv'),
        headers: [
          'Data',
          'Profissional',
          'Procedimento',
          'Regra (snapshot)',
          'Receita bruta org (R$)',
          'Honorário profissional (R$)',
          'Status',
        ],
        rows: (snapshot.feeCalculationRecords ?? []).map((f) => [
          f.referenceDate,
          profById.get(f.professionalId) ?? '-',
          f.procedureNameSnapshot,
          f.conditionSummarySnapshot,
          (f.organizationGrossCents / 100).toFixed(2),
          (f.calculatedFeeCents / 100).toFixed(2),
          f.status,
        ]),
      };
    case 'tarefas_internas':
      return {
        filename: buildBrandExportFilename(`tarefas-internas-${dateTag}`, 'csv'),
        headers: ['Categoria', 'Título', 'Responsável', 'Prazo', 'Prioridade', 'Status', 'Chave recorrência'],
        rows: (snapshot.internalTasks ?? []).map((t) => [
          t.category,
          t.title,
          t.responsibleName,
          t.dueDate,
          t.priority,
          t.status,
          t.occurrenceKey ?? '-',
        ]),
      };
    case 'produtividade_unidades': {
      const unitRows = computeUnitPerformanceRows(snapshot);
      return {
        filename: buildBrandExportFilename(`produtividade-unidades-${dateTag}`, 'csv'),
        headers: [
          'Local',
          'Posse',
          'Salas ativas',
          'Reservas ativas',
          'Atendimentos',
          'Receita bruta org (R$)',
          'Honorários apurados (R$)',
          'Nota de comparabilidade',
        ],
        rows: unitRows.map((u) => [
          u.locationName,
          u.ownership === 'unidade_propria' ? 'Unidade própria' : 'Local externo',
          u.roomsCount,
          u.reservationsCount,
          u.appointmentsCount,
          (u.organizationGrossCents / 100).toFixed(2),
          (u.calculatedFeesCents / 100).toFixed(2),
          u.comparabilityNote,
        ]),
      };
    }
  }
}
