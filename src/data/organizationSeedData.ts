import { addDaysToIsoDate } from '@/src/lib/date';
import { DEFAULT_LOCALE_CONFIG } from '@/src/lib/locale';
import { generateUuid } from '@/src/lib/uuid';
import type {
  AbsenceRecord,
  AccessInvitation,
  Appointment,
  CareRoom,
  CareStructureProfile,
  CostCenter,
  Department,
  EmployeeProfile,
  EntityId,
  FeeCalculationRecord,
  InternalAnnouncement,
  InternalTask,
  LocationRentalAgreement,
  OrganizationProfile,
  OrganizationTeam,
  ProcedureCatalogItem,
  Professional,
  ProfessionalExtendedProfile,
  ProfessionalOrgLink,
  ProfessionalScheduleVersion,
  RecurringTaskTemplate,
  RemunerationCondition,
  ResourceReservation,
  ServiceLocation,
  SharedResource,
  TravelBufferRule,
  User,
  UserWorkspacePreference,
} from '@/src/types/models';

export interface OrganizationSeedInput {
  organizationId: EntityId;
  clinicId: EntityId;
  clinicName: string;
  todayIso: string;
  nowIso: string;
  professionals: Professional[];
  users: User[];
  appointments: Appointment[];
  procedures: ProcedureCatalogItem[];
  costCenters: CostCenter[];
  careStructureProfiles: CareStructureProfile[];
}

export interface OrganizationSeedBundle {
  organizationProfiles: OrganizationProfile[];
  departments: Department[];
  serviceLocations: ServiceLocation[];
  careRooms: CareRoom[];
  sharedResources: SharedResource[];
  resourceReservations: ResourceReservation[];
  travelBufferRules: TravelBufferRule[];
  professionalScheduleVersions: ProfessionalScheduleVersion[];
  absenceRecords: AbsenceRecord[];
  professionalExtendedProfiles: ProfessionalExtendedProfile[];
  professionalOrgLinks: ProfessionalOrgLink[];
  employeeProfiles: EmployeeProfile[];
  organizationTeams: OrganizationTeam[];
  accessInvitations: AccessInvitation[];
  remunerationConditions: RemunerationCondition[];
  locationRentalAgreements: LocationRentalAgreement[];
  feeCalculationRecords: FeeCalculationRecord[];
  internalTasks: InternalTask[];
  recurringTaskTemplates: RecurringTaskTemplate[];
  internalAnnouncements: InternalAnnouncement[];
  userWorkspacePreferences: UserWorkspacePreference[];
}

export function createOrganizationSeedData(input: OrganizationSeedInput): OrganizationSeedBundle {
  const {
    organizationId,
    clinicId,
    clinicName,
    todayIso,
    nowIso,
    professionals,
    users,
    appointments,
    procedures,
    costCenters,
    careStructureProfiles,
  } = input;

  const dentist = professionals[0];
  const pediatrician = professionals[1] ?? professionals[0];
  const primaryUser = users[0];
  const secondUser = users[1] ?? users[0];

  const primaryCostCenterId = costCenters[0]?.id;
  const secondCostCenterId = costCenters[1]?.id ?? costCenters[0]?.id;
  const ownProfileId = careStructureProfiles[0]?.id;
  const rentedProfileId =
    careStructureProfiles.find((p) => p.modelType === 'consultorio_alugado_hora')?.id ??
    careStructureProfiles[1]?.id ??
    ownProfileId;
  const hospitalProfileId =
    careStructureProfiles.find((p) => p.modelType === 'hospital')?.id ??
    careStructureProfiles[2]?.id ??
    ownProfileId;

  // 1. Perfil organizacional ampliado
  const organizationProfiles: OrganizationProfile[] = [
    {
      id: generateUuid(),
      organizationId,
      commercialName: clinicName || 'Horizonte Saúde Demo',
      legalName: 'Organização Demo Saúde Integrada Ltda. (Fictícia)',
      entityKind: 'pessoa_juridica',
      taxIdDemo: '00.000.000/0001-00 (CNPJ Fictício Demo)',
      taxIdKind: 'cnpj_demo',
      businessModel: 'centro_multidisciplinar',
      requiresOwnPhysicalClinic: true,
      address: 'Av. Fictícia de Demonstração, 100 — Bairro Demo, Maceió - AL',
      phone: '(82) 3000-0100',
      email: 'gestao-demo@example.com',
      logoMonogram: 'HS',
      specialties: ['Odontologia Clínica', 'Cirurgia Oral', 'Implantodontia', 'Pediatria'],
      administrativeResponsibleName: 'Coordenação Demo Horizonte',
      technicalResponsibleName: dentist?.name ?? 'Dr. Demo Silva',
      technicalResponsibleCouncil: dentist
        ? `${dentist.council} ${dentist.registrationNumber}`
        : 'CRO-DEMO 00001',
      timezone: DEFAULT_LOCALE_CONFIG.defaultTimezone,
      currency: 'BRL',
      locale: 'pt-BR',
      adminPreferences: {
        requireDepartmentOnEmployees: false,
        enableTeamsModule: true,
        enableMultiLocationSchedule: true,
        defaultAppointmentDurationMinutes: 45,
        allowExternalServiceLocations: true,
      },
      onboardingCompleted: true,
      onboardingPreset: 'clinica_multidisciplinar',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  // 2. Departamentos opcionais
  const deptClinicoId = generateUuid();
  const deptOperacoesId = generateUuid();
  const deptAdminFinId = generateUuid();

  const departments: Department[] = [
    {
      id: deptClinicoId,
      organizationId,
      clinicId,
      name: 'Núcleo Assistencial Multidisciplinar',
      code: 'DEP-CLIN',
      description: 'Coordenação clínica de Odontologia, Cirurgia Oral e Pediatria (demo).',
      coordinatorName: dentist?.name ?? 'Dr. Demo Silva',
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: deptOperacoesId,
      organizationId,
      clinicId,
      name: 'Recepção e Operações',
      code: 'DEP-OPER',
      description: 'Atendimento de recepção, confirmação de agenda e esterilização (demo).',
      coordinatorName: 'Colaboradora Demo Recepção',
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: deptAdminFinId,
      organizationId,
      clinicId,
      name: 'Administrativo e Controladoria',
      code: 'DEP-FIN',
      description: 'Faturamento demonstrativo, repasses e compras.',
      coordinatorName: 'Gestor Demo Financeiro',
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  // 3. Unidades próprias e locais externos de atendimento
  const unitSedeId = generateUuid();
  const unitFilialId = generateUuid();
  const locConsultorioAlugadoId = generateUuid();
  const locHospitalParceiroId = generateUuid();

  const serviceLocations: ServiceLocation[] = [
    {
      id: unitSedeId,
      organizationId,
      clinicId,
      ownership: 'unidade_propria',
      kind: 'unidade_propria',
      name: 'Unidade Sede — Centro Demo',
      internalCode: 'UNI-001',
      address: 'Av. Fictícia de Demonstração, 100 — Centro Demo, Maceió - AL',
      phone: '(82) 3000-0100',
      email: 'sede-demo@example.com',
      responsibleName: dentist?.name ?? 'Dr. Demo Silva',
      businessHours: 'Seg a Sex: 08:00 às 18:00 · Sáb: 08:00 às 12:00',
      specialties: ['Odontologia Clínica', 'Cirurgia Oral', 'Pediatria'],
      linkedProfessionalIds: professionals.map((p) => p.id),
      costCenterId: primaryCostCenterId,
      careStructureProfileId: ownProfileId,
      isolateRecordsFromExternalOwner: true,
      notes: 'Unidade principal própria da organização demonstrativa.',
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: unitFilialId,
      organizationId,
      clinicId,
      ownership: 'unidade_propria',
      kind: 'unidade_propria',
      name: 'Unidade Ponta Verde Demo',
      internalCode: 'UNI-002',
      address: 'Rua Sintética Beira-Mar, 250 — Ponta Verde Demo, Maceió - AL',
      phone: '(82) 3000-0102',
      email: 'pontaverde-demo@example.com',
      responsibleName: pediatrician?.name ?? 'Dra. Demo Costa',
      businessHours: 'Seg a Sex: 08:00 às 17:00',
      specialties: ['Pediatria', 'Odontologia Clínica'],
      linkedProfessionalIds: professionals.map((p) => p.id),
      costCenterId: secondCostCenterId,
      careStructureProfileId: ownProfileId,
      isolateRecordsFromExternalOwner: true,
      notes: 'Segunda unidade própria para demonstração multiunidade.',
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: locConsultorioAlugadoId,
      organizationId,
      clinicId: undefined,
      ownership: 'local_externo',
      kind: 'consultorio_alugado',
      name: 'Consultório Alugado — Espaço Saúde Demo',
      internalCode: 'EXT-001',
      address: 'Av. Empresarial Fictícia, 400, Sala 304 — Jatiúca Demo, Maceió - AL',
      phone: '(82) 3000-0201',
      email: 'espaco-externo-demo@example.com',
      responsibleName: 'Administração Externa Demo',
      businessHours: 'Seg a Sáb: 07:30 às 20:00 (por reserva)',
      specialties: ['Odontologia Clínica', 'Implantodontia'],
      linkedProfessionalIds: dentist ? [dentist.id] : [],
      costCenterId: secondCostCenterId,
      careStructureProfileId: rentedProfileId,
      isolateRecordsFromExternalOwner: true,
      notes:
        'Local externo alugado por hora. Dados clínicos e financeiros permanecem isolados nesta organização.',
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: locHospitalParceiroId,
      organizationId,
      clinicId: undefined,
      ownership: 'local_externo',
      kind: 'hospital',
      name: 'Hospital Parceiro Demo — Centro Cirúrgico',
      internalCode: 'EXT-002',
      address: 'Alameda Hospitalar Fictícia, 900 — Farol Demo, Maceió - AL',
      phone: '(82) 3000-0300',
      email: 'centro-cirurgico-demo@example.com',
      responsibleName: 'Coordenação Cirúrgica Externa Demo',
      businessHours: '24h (agendamento cirúrgico programado)',
      specialties: ['Cirurgia Oral', 'Cirurgia Bucomaxilofacial'],
      linkedProfessionalIds: dentist ? [dentist.id] : [],
      costCenterId: primaryCostCenterId,
      careStructureProfileId: hospitalProfileId,
      isolateRecordsFromExternalOwner: true,
      notes:
        'Hospital externo parceiro para procedimentos cirúrgicos. Sem vínculo societário nem compartilhamento automático de prontuários.',
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  // 4. Salas de atendimento
  const roomConsultorio1Id = generateUuid();
  const roomSalaCirurgicaId = generateUuid();
  const roomPediatriaId = generateUuid();
  const roomAlugadaId = generateUuid();

  const careRooms: CareRoom[] = [
    {
      id: roomConsultorio1Id,
      organizationId,
      serviceLocationId: unitSedeId,
      clinicId,
      name: 'Consultório Odontológico 01',
      roomType: 'consultorio',
      capacity: 1,
      exclusive: true,
      availabilityNotes: 'Segunda a Sábado — uso exclusivo por atendimento.',
      equipmentSummary: 'Cadeira odontológica completa, raio-X periapical demo',
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: roomSalaCirurgicaId,
      organizationId,
      serviceLocationId: unitSedeId,
      clinicId,
      name: 'Sala Cirúrgica Ambulatorial',
      roomType: 'sala_cirurgica',
      capacity: 1,
      exclusive: true,
      availabilityNotes: 'Reservada para cirurgias orais e implantodontia.',
      equipmentSummary: 'Foco cirúrgico LED, monitor multiparamétrico demo, motor cirúrgico',
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: roomPediatriaId,
      organizationId,
      serviceLocationId: unitFilialId,
      clinicId,
      name: 'Consultório Pediátrico 01',
      roomType: 'consultorio',
      capacity: 1,
      exclusive: true,
      availabilityNotes: 'Atendimento pediátrico e puericultura.',
      equipmentSummary: 'Balança pediátrica, estadiômetro, otoscópio demo',
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: roomAlugadaId,
      organizationId,
      serviceLocationId: locConsultorioAlugadoId,
      clinicId: undefined,
      name: 'Sala 304 (Consultório Alugado)',
      roomType: 'consultorio',
      capacity: 1,
      exclusive: true,
      availabilityNotes: 'Locação avulsa por hora no Espaço Saúde Demo.',
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  // 5. Recursos reserváveis compartilhados (explicitamente distintos de estoque consumível)
  const resourceScannerId = generateUuid();
  const resourceMotorId = generateUuid();
  const resourceEsterilizacaoId = generateUuid();

  const sharedResources: SharedResource[] = [
    {
      id: resourceScannerId,
      organizationId,
      serviceLocationId: unitSedeId,
      roomId: roomConsultorio1Id,
      name: 'Scanner Intraoral 3D (Demo)',
      category: 'scanner_intraoral',
      assetCode: 'PAT-SCAN-01',
      exclusive: true,
      maxConcurrentReservations: 1,
      notes: 'Equipamento de uso exclusivo (1 atendimento por horário).',
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: resourceMotorId,
      organizationId,
      serviceLocationId: unitSedeId,
      roomId: roomSalaCirurgicaId,
      name: 'Motor Cirúrgico de Implantodontia (Demo)',
      category: 'motor_cirurgico',
      assetCode: 'PAT-MOT-01',
      exclusive: true,
      maxConcurrentReservations: 1,
      notes: 'Patrimônio cirúrgico reservável — não é item consumível de estoque.',
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: resourceEsterilizacaoId,
      organizationId,
      serviceLocationId: unitSedeId,
      name: 'Estação de Apoio Compartilhada (2 vagas)',
      category: 'equipamento_compartilhado',
      assetCode: 'PAT-APOIO-02',
      exclusive: false,
      maxConcurrentReservations: 2,
      notes: 'Recurso compartilhável que admite até 2 reservas simultâneas.',
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  // 6. Reservas demonstrativas vinculadas aos agendamentos de hoje
  const resourceReservations: ResourceReservation[] = [];
  if (appointments[0] && dentist) {
    resourceReservations.push({
      id: generateUuid(),
      organizationId,
      appointmentId: appointments[0].id,
      serviceLocationId: unitSedeId,
      roomId: roomConsultorio1Id,
      resourceId: resourceScannerId,
      professionalId: dentist.id,
      date: appointments[0].date,
      startTime: appointments[0].startTime,
      endTime: appointments[0].endTime,
      status: 'reservado',
      notes: 'Reserva demonstrativa vinculada à avaliação inicial.',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }
  if (appointments[1] && dentist) {
    resourceReservations.push({
      id: generateUuid(),
      organizationId,
      appointmentId: appointments[1].id,
      serviceLocationId: unitSedeId,
      roomId: roomSalaCirurgicaId,
      resourceId: resourceMotorId,
      professionalId: dentist.id,
      date: appointments[1].date,
      startTime: appointments[1].startTime,
      endTime: appointments[1].endTime,
      status: 'reservado',
      notes: 'Reserva cirúrgica demonstrativa.',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  // 7. Regras manuais de deslocamento entre locais (zero API externa de mapas)
  const travelBufferRules: TravelBufferRule[] = [
    {
      id: generateUuid(),
      organizationId,
      fromLocationId: unitSedeId,
      toLocationId: unitFilialId,
      bufferMinutes: 30,
      bidirectional: true,
      notes: 'Tempo médio estimado manualmente entre Unidade Sede e Ponta Verde (demo).',
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      fromLocationId: unitSedeId,
      toLocationId: locHospitalParceiroId,
      bufferMinutes: 40,
      bidirectional: true,
      notes: 'Deslocamento manual até Hospital Parceiro Demo.',
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      fromLocationId: unitSedeId,
      toLocationId: locConsultorioAlugadoId,
      bufferMinutes: 25,
      bidirectional: true,
      notes: 'Deslocamento manual até Consultório Alugado Demo.',
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  // 8. Escalas versionadas por profissional
  const professionalScheduleVersions: ProfessionalScheduleVersion[] = [];
  if (dentist) {
    professionalScheduleVersions.push({
      id: generateUuid(),
      organizationId,
      professionalId: dentist.id,
      versionNumber: 1,
      title: 'Escala Padrão 2026 — Sede + Consultório Alugado',
      recurrence: 'semanal',
      effectiveFrom: addDaysToIsoDate(todayIso, -60),
      slots: [
        {
          id: generateUuid(),
          weekday: 'mon',
          startTime: '08:00',
          endTime: '12:00',
          serviceLocationId: unitSedeId,
          roomId: roomConsultorio1Id,
          label: 'Manhã Clínica Sede',
        },
        {
          id: generateUuid(),
          weekday: 'mon',
          startTime: '14:00',
          endTime: '18:00',
          serviceLocationId: unitSedeId,
          roomId: roomSalaCirurgicaId,
          label: 'Tarde Cirúrgica Sede',
        },
        {
          id: generateUuid(),
          weekday: 'wed',
          startTime: '08:00',
          endTime: '12:00',
          serviceLocationId: unitSedeId,
          roomId: roomConsultorio1Id,
          label: 'Manhã Clínica Sede',
        },
        {
          id: generateUuid(),
          weekday: 'thu',
          startTime: '14:00',
          endTime: '18:00',
          serviceLocationId: locConsultorioAlugadoId,
          roomId: roomAlugadaId,
          label: 'Atendimento Externo (Consultório Alugado)',
        },
        {
          id: generateUuid(),
          weekday: 'fri',
          startTime: '08:00',
          endTime: '12:00',
          serviceLocationId: locHospitalParceiroId,
          label: 'Bloco Cirúrgico Hospital Parceiro',
        },
      ],
      exceptions: [],
      status: 'ativa',
      notes: 'Versão inicial demonstrativa de escala multiunidade.',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }
  if (pediatrician && pediatrician.id !== dentist?.id) {
    professionalScheduleVersions.push({
      id: generateUuid(),
      organizationId,
      professionalId: pediatrician.id,
      versionNumber: 1,
      title: 'Escala Pediátrica 2026 — Sede e Ponta Verde',
      recurrence: 'semanal',
      effectiveFrom: addDaysToIsoDate(todayIso, -60),
      slots: [
        {
          id: generateUuid(),
          weekday: 'tue',
          startTime: '08:00',
          endTime: '12:00',
          serviceLocationId: unitSedeId,
          label: 'Manhã Pediatria Sede',
        },
        {
          id: generateUuid(),
          weekday: 'thu',
          startTime: '08:00',
          endTime: '12:00',
          serviceLocationId: unitFilialId,
          roomId: roomPediatriaId,
          label: 'Manhã Pediatria Ponta Verde',
        },
      ],
      exceptions: [],
      status: 'ativa',
      notes: 'Escala pediátrica demonstrativa.',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  // 9. Ausência administrativa demonstrativa futura (sem diagnóstico médico)
  const absenceRecords: AbsenceRecord[] = [];
  if (pediatrician) {
    absenceRecords.push({
      id: generateUuid(),
      organizationId,
      personKind: 'professional',
      personId: pediatrician.id,
      personNameSnapshot: pediatrician.name,
      type: 'congresso',
      startDate: addDaysToIsoDate(todayIso, 21),
      endDate: addDaysToIsoDate(todayIso, 23),
      allDay: true,
      status: 'programada',
      administrativeNotes:
        'Participação em congresso científico (registro administrativo demonstrativo).',
      impactedAppointmentIds: [],
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  // 10. Perfis avançados e vínculos organizacionais dos profissionais existentes
  const professionalExtendedProfiles: ProfessionalExtendedProfile[] = professionals.map(
    (prof, idx) => ({
      id: generateUuid(),
      organizationId,
      professionalId: prof.id,
      professionalDisplayName: prof.name,
      profession: idx === 0 ? 'Cirurgião-dentista' : 'Médico',
      isCustomProfession: false,
      specialties:
        idx === 0 ? ['Odontologia Clínica', 'Cirurgia Oral', 'Implantodontia'] : ['Pediatria'],
      practiceAreas:
        idx === 0
          ? ['Cirurgia de terceiros molares', 'Reabilitação com implantes', 'Dentística']
          : ['Puericultura', 'Atenção primária pediátrica'],
      councilStateUf: 'AL',
      registrationUnverified: true,
      serviceLocationIds:
        idx === 0
          ? [unitSedeId, locConsultorioAlugadoId, locHospitalParceiroId]
          : [unitSedeId, unitFilialId],
      availableProcedureIds: procedures
        .filter((p) => (idx === 0 ? p.code?.startsWith('OD-') : p.code?.startsWith('PED-')))
        .map((p) => p.id),
      agendaProfileNotes:
        idx === 0
          ? 'Atende Sede (Seg/Qua), Consultório Alugado (Qui) e Hospital Parceiro (Sex).'
          : 'Atende Sede e Unidade Ponta Verde.',
      economicProfileId: idx === 0 ? ownProfileId : rentedProfileId,
      administrativeNotes: 'Registro profissional demonstrativo — conselho não validado externamente.',
      createdAt: nowIso,
      updatedAt: nowIso,
    })
  );

  const professionalOrgLinks: ProfessionalOrgLink[] = [];
  if (dentist) {
    professionalOrgLinks.push({
      id: generateUuid(),
      organizationId,
      professionalId: dentist.id,
      clinicId,
      serviceLocationId: unitSedeId,
      linkType: 'socio',
      startDate: addDaysToIsoDate(todayIso, -365),
      status: 'ativo',
      linkedUserId: primaryUser?.id,
      notes: 'Vínculo principal demonstrativo na organização.',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }
  if (pediatrician && pediatrician.id !== dentist?.id) {
    professionalOrgLinks.push({
      id: generateUuid(),
      organizationId,
      professionalId: pediatrician.id,
      clinicId,
      serviceLocationId: unitFilialId,
      linkType: 'parceiro',
      startDate: addDaysToIsoDate(todayIso, -240),
      status: 'ativo',
      linkedUserId: secondUser?.id,
      notes: 'Vínculo assistencial demonstrativo (não determina enquadramento jurídico).',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  // 11. Colaboradores (incluindo explicitamente colaborador SEM acesso ao aplicativo)
  const empRecepcaoId = generateUuid();
  const empAuxiliarId = generateUuid();
  const empEsterilizacaoId = generateUuid();

  const employeeProfiles: EmployeeProfile[] = [
    {
      id: empRecepcaoId,
      organizationId,
      clinicId,
      serviceLocationId: unitSedeId,
      departmentId: deptOperacoesId,
      fullName: 'Colaboradora Demo 001 (Recepção)',
      jobTitle: 'Recepcionista Sênior',
      phone: '(82) 99000-0101',
      email: 'recepcao.demo001@example.com',
      startDate: addDaysToIsoDate(todayIso, -300),
      declaredLinkType: 'CLT (declarado — sem folha de pagamento)',
      managerName: 'Coordenação Demo Horizonte',
      status: 'ativo',
      hasAppAccess: true,
      notes: 'Atua na recepção da Unidade Sede com perfil operacional demonstrativo.',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: empAuxiliarId,
      organizationId,
      clinicId,
      serviceLocationId: unitSedeId,
      departmentId: deptClinicoId,
      fullName: 'Colaborador Demo 002 (ASB)',
      jobTitle: 'Auxiliar de Saúde Bucal',
      phone: '(82) 99000-0102',
      email: 'asb.demo002@example.com',
      startDate: addDaysToIsoDate(todayIso, -180),
      declaredLinkType: 'CLT (declarado)',
      managerName: dentist?.name ?? 'Dr. Demo Silva',
      status: 'ativo',
      hasAppAccess: false,
      notes: 'Cadastrado na equipe operacional sem conta de acesso ao sistema.',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: empEsterilizacaoId,
      organizationId,
      clinicId,
      serviceLocationId: unitFilialId,
      departmentId: deptOperacoesId,
      fullName: 'Colaboradora Demo 003 (Apoio Operacional)',
      jobTitle: 'Técnica de Esterilização e Apoio',
      phone: '(82) 99000-0103',
      email: 'apoio.demo003@example.com',
      startDate: addDaysToIsoDate(todayIso, -120),
      declaredLinkType: 'Prestação de serviço (declarado)',
      managerName: 'Colaboradora Demo 001 (Recepção)',
      status: 'ativo',
      hasAppAccess: false,
      notes: 'Exemplo explícito de colaborador sem conta de acesso no aplicativo.',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  // 12. Equipes personalizadas (participação em equipe nunca concede acesso clínico cruzado)
  const teamCirurgicaId = generateUuid();
  const teamRecepcaoId = generateUuid();

  const organizationTeams: OrganizationTeam[] = [
    {
      id: teamCirurgicaId,
      organizationId,
      clinicId,
      serviceLocationId: unitSedeId,
      departmentId: deptClinicoId,
      name: 'Equipe Cirúrgica Oral Demo',
      category: 'Assistencial / Cirúrgica',
      coordinatorName: dentist?.name ?? 'Dr. Demo Silva',
      coordinatorPersonId: dentist?.id,
      members: [
        ...(dentist
          ? [
              {
                kind: 'professional' as const,
                personId: dentist.id,
                personNameSnapshot: dentist.name,
                roleInTeam: 'Cirurgião responsável',
                joinedAt: nowIso,
              },
            ]
          : []),
        {
          kind: 'employee',
          personId: empAuxiliarId,
          personNameSnapshot: 'Colaborador Demo 002 (ASB)',
          roleInTeam: 'Auxiliar de instrumentação',
          joinedAt: nowIso,
        },
      ],
      active: true,
      notes: 'A participação na equipe organiza rotinas sem conceder acesso clínico automático.',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: teamRecepcaoId,
      organizationId,
      clinicId,
      serviceLocationId: unitSedeId,
      departmentId: deptOperacoesId,
      name: 'Equipe Recepção e Confirmação',
      category: 'Operacional',
      coordinatorName: 'Colaboradora Demo 001 (Recepção)',
      coordinatorPersonId: empRecepcaoId,
      members: [
        {
          kind: 'employee',
          personId: empRecepcaoId,
          personNameSnapshot: 'Colaboradora Demo 001 (Recepção)',
          roleInTeam: 'Coordenação de frente',
          joinedAt: nowIso,
        },
        {
          kind: 'employee',
          personId: empEsterilizacaoId,
          personNameSnapshot: 'Colaboradora Demo 003 (Apoio Operacional)',
          roleInTeam: 'Apoio operacional',
          joinedAt: nowIso,
        },
      ],
      active: true,
      notes: 'Equipe operacional de atendimento inicial e confirmação de agenda.',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  // 13. Convite demonstrativo de acesso (zero envio real de e-mail)
  const accessInvitations: AccessInvitation[] = [
    {
      id: generateUuid(),
      organizationId,
      inviteeName: 'Colaboradora Demo 001 (Recepção)',
      inviteeEmail: 'recepcao.demo001@example.com',
      targetKind: 'employee',
      targetEntityId: empRecepcaoId,
      roleCode: 'receptionist',
      clinicScopeIds: [clinicId],
      hasClinicalCareLink: false,
      status: 'pendente',
      invitedByUserId: primaryUser?.id ?? 'demo-admin',
      invitedByName: primaryUser?.name ?? 'Administrador Demo',
      expiresAt: addDaysToIsoDate(todayIso, 7),
      demoOnlyNotice:
        'Convite exclusivamente demonstrativo — nenhum e-mail externo foi enviado.',
      notes: 'Acesso operacional restrito à recepção e agenda.',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  // 14. Condições versionadas de remuneração e aluguel de consultório externo
  const condDentistId = generateUuid();
  const condPediatricianId = generateUuid();

  const remunerationConditions: RemunerationCondition[] = [];
  if (dentist) {
    remunerationConditions.push({
      id: condDentistId,
      organizationId,
      professionalId: dentist.id,
      serviceLocationId: unitSedeId,
      clinicId,
      versionNumber: 1,
      procedureIds: [],
      model: 'percentual_recebimento',
      calculationBase: 'valor_recebido',
      percentageBp: 4000, // 40%
      effectiveFrom: addDaysToIsoDate(todayIso, -90),
      contractType: 'Parceria assistencial (demo)',
      contractDocumentReference: 'REF-CONTRATO-DEMO-001 (metadado ilustrativo)',
      status: 'ativa',
      notes: '40% sobre valores efetivamente recebidos na Unidade Sede.',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }
  if (pediatrician && pediatrician.id !== dentist?.id) {
    remunerationConditions.push({
      id: condPediatricianId,
      organizationId,
      professionalId: pediatrician.id,
      serviceLocationId: unitFilialId,
      clinicId,
      versionNumber: 1,
      procedureIds: [],
      model: 'valor_por_atendimento',
      calculationBase: 'valor_fixo_unitario',
      fixedAmountCents: 18000, // R$ 180,00 por atendimento
      effectiveFrom: addDaysToIsoDate(todayIso, -90),
      contractType: 'Prestação de serviço (demo)',
      contractDocumentReference: 'REF-CONTRATO-DEMO-002 (metadado ilustrativo)',
      status: 'ativa',
      notes: 'Valor fixo demonstrativo por consulta concluída.',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  const locationRentalAgreements: LocationRentalAgreement[] = [
    {
      id: generateUuid(),
      organizationId,
      serviceLocationId: locConsultorioAlugadoId,
      professionalId: dentist?.id,
      careStructureProfileId: rentedProfileId,
      model: 'aluguel_hora',
      hourlyRateCents: 10000, // R$ 100,00 / hora
      effectiveFrom: addDaysToIsoDate(todayIso, -60),
      contractReference: 'LOC-EXT-DEMO-304',
      active: true,
      notes: 'Locação por hora do Consultório Alugado (separada de repasse/comissão).',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      serviceLocationId: locHospitalParceiroId,
      professionalId: dentist?.id,
      careStructureProfileId: hospitalProfileId,
      model: 'taxa_procedimento',
      perProcedureFeeCents: 45000, // R$ 450,00 / cirurgia
      equipmentFeeCents: 12000, // R$ 120,00 taxa de sala/equipamento
      effectiveFrom: addDaysToIsoDate(todayIso, -60),
      contractReference: 'HOSP-EXT-DEMO-CC',
      active: true,
      notes: 'Taxa de utilização de centro cirúrgico externo para procedimentos hospitalares.',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  // 15. Snapshots históricos de honorários (ex.: 40% de R$ 5.000,00 = R$ 2.000,00)
  const feeCalculationRecords: FeeCalculationRecord[] = [];
  if (dentist) {
    feeCalculationRecords.push({
      id: generateUuid(),
      organizationId,
      clinicId,
      serviceLocationId: unitSedeId,
      professionalId: dentist.id,
      remunerationConditionId: condDentistId,
      conditionVersionSnapshot: 1,
      conditionSummarySnapshot: '40,00% sobre valor recebido (v1)',
      calculationBase: 'valor_recebido',
      referenceDate: addDaysToIsoDate(todayIso, -7),
      procedureId: procedures.find((p) => p.code === 'OD-007')?.id,
      procedureNameSnapshot: 'Instalação de Implante Dentário',
      organizationGrossCents: 500000, // R$ 5.000,00 da organização
      eligibleBaseCents: 500000,
      calculatedFeeCents: 200000, // R$ 2.000,00 do profissional
      status: 'apurado',
      notes:
        'Exemplo de transparência: receita bruta da organização (R$ 5.000,00) separada do honorário devido ao profissional (R$ 2.000,00).',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  // 16. Central Unificada de Tarefas Internas + Recorrências + Avisos Administrativos
  const recurringTemplate1Id = generateUuid();
  const recurringTemplate2Id = generateUuid();

  const recurringTaskTemplates: RecurringTaskTemplate[] = [
    {
      id: recurringTemplate1Id,
      organizationId,
      clinicId,
      teamId: teamRecepcaoId,
      category: 'operacional',
      title: 'Conferir confirmações da agenda do dia seguinte',
      description:
        'Revisar lista de pacientes agendados para o próximo dia útil e registrar status de confirmação.',
      responsibleName: 'Colaboradora Demo 001 (Recepção)',
      responsibleId: empRecepcaoId,
      frequency: 'diaria',
      priority: 'alta',
      active: true,
      lastGeneratedOccurrenceKey: `${recurringTemplate1Id}:${todayIso}`,
      lastGeneratedAt: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: recurringTemplate2Id,
      organizationId,
      clinicId,
      teamId: teamCirurgicaId,
      category: 'estoque',
      title: 'Conferência semanal de validade de insumos cirúrgicos',
      description:
        'Verificar lotes com vencimento em até 30 dias na sala cirúrgica e reportar necessidade de compra.',
      responsibleName: 'Colaborador Demo 002 (ASB)',
      responsibleId: empAuxiliarId,
      frequency: 'semanal',
      priority: 'media',
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const internalTasks: InternalTask[] = [
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      serviceLocationId: unitSedeId,
      teamId: teamRecepcaoId,
      category: 'operacional',
      title: 'Conferir confirmações da agenda do dia seguinte',
      description:
        'Revisar lista de pacientes agendados para o próximo dia útil e registrar status de confirmação.',
      responsibleKind: 'employee',
      responsibleId: empRecepcaoId,
      responsibleName: 'Colaboradora Demo 001 (Recepção)',
      dueDate: todayIso,
      priority: 'alta',
      status: 'em_andamento',
      recurrenceTemplateId: recurringTemplate1Id,
      occurrenceKey: `${recurringTemplate1Id}:${todayIso}`,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      serviceLocationId: unitSedeId,
      category: 'financeira',
      title: 'Conferir apuração de repasses mensais dos profissionais',
      description:
        'Validar honorários apurados no período antes da programação de pagamento demonstrativo.',
      responsibleKind: 'user',
      responsibleId: primaryUser?.id,
      responsibleName: primaryUser?.name ?? 'Dr. Demo Silva',
      dueDate: addDaysToIsoDate(todayIso, 2),
      priority: 'media',
      status: 'pendente',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      serviceLocationId: locConsultorioAlugadoId,
      category: 'administrativa',
      title: 'Confirmar reserva mensal da Sala 304 (Consultório Alugado)',
      description:
        'Validar agenda de quintas-feiras no Espaço Saúde Demo e estimativa de horas de aluguel.',
      responsibleKind: 'user',
      responsibleId: primaryUser?.id,
      responsibleName: primaryUser?.name ?? 'Dr. Demo Silva',
      dueDate: addDaysToIsoDate(todayIso, 3),
      priority: 'baixa',
      status: 'pendente',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const internalAnnouncements: InternalAnnouncement[] = [
    {
      id: generateUuid(),
      organizationId,
      title: 'Fluxo de reserva obrigatória da Sala Cirúrgica e Scanner 3D',
      body: 'Lembramos a toda a equipe que agendamentos utilizando a Sala Cirúrgica Ambulatorial ou o Scanner Intraoral 3D devem registrar a reserva do recurso para evitar conflitos entre profissionais. (Aviso administrativo — não registrar dados de pacientes aqui.)',
      targetScope: 'organizacao',
      validUntil: addDaysToIsoDate(todayIso, 30),
      authorUserId: primaryUser?.id ?? 'demo-admin',
      authorName: primaryUser?.name ?? 'Dr. Demo Silva',
      readByUserIds: primaryUser ? [primaryUser.id] : [],
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      title: 'Regra de deslocamento entre Unidade Sede e Ponta Verde',
      body: 'Considerar intervalo mínimo de 30 minutos ao escalar o mesmo profissional entre Unidade Sede e Unidade Ponta Verde no mesmo turno.',
      targetScope: 'unidade',
      targetUnitId: unitFilialId,
      validUntil: addDaysToIsoDate(todayIso, 45),
      authorUserId: primaryUser?.id ?? 'demo-admin',
      authorName: primaryUser?.name ?? 'Dr. Demo Silva',
      readByUserIds: [],
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  // 17. Preferências individuais por usuário (isoladas por userId)
  const userWorkspacePreferences: UserWorkspacePreference[] = users.map((u, idx) => ({
    id: generateUuid(),
    organizationId,
    userId: u.id,
    defaultUnitId: clinicId,
    defaultServiceLocationId: idx === 0 ? unitSedeId : unitFilialId,
    defaultAgendaView: idx === 0 ? 'week' : 'day',
    preferredDashboardProfile: idx === 0 ? 'gestor' : 'profissional_autonomo',
    pinnedShortcuts:
      idx === 0
        ? ['/agenda', '/pacientes', '/organizacao', '/equipe']
        : ['/agenda', '/prontuarios', '/pacientes'],
    compactNavigation: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  }));

  return {
    organizationProfiles,
    departments,
    serviceLocations,
    careRooms,
    sharedResources,
    resourceReservations,
    travelBufferRules,
    professionalScheduleVersions,
    absenceRecords,
    professionalExtendedProfiles,
    professionalOrgLinks,
    employeeProfiles,
    organizationTeams,
    accessInvitations,
    remunerationConditions,
    locationRentalAgreements,
    feeCalculationRecords,
    internalTasks,
    recurringTaskTemplates,
    internalAnnouncements,
    userWorkspacePreferences,
  };
}
