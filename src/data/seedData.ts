import { createDefaultStandardAvailabilityDays } from '@/src/domain/availabilityRules';
import { createInitialClinicalTemplates } from '@/src/data/clinicalTemplatesSeed';
import {
  createBudgetsSeed,
  createCashFlowSeed,
  createCommissionsSeed,
  createFinancialFoundationSeed,
  createPayablesSeed,
  createReceivablesSeed,
} from '@/src/data/financialSeedData';
import { createPricingSeedData } from '@/src/data/pricingSeedData';
import { createSurgerySeedData } from '@/src/data/surgerySeedData';
import { createInventorySeedData } from '@/src/data/inventorySeedData';
import { createCrmSeedData } from '@/src/data/crmSeedData';
import { APP_VERSION, DATA_SCHEMA_VERSION } from '@/shared/version';
import { createAnalyticsSeedData } from '@/src/data/analyticsSeedData';
import { createOrganizationSeedData } from '@/src/data/organizationSeedData';
import { createInsuranceSeedData } from '@/src/data/insuranceSeedData';
import { createDocumentTemplatesSeed } from '@/src/data/documentTemplatesSeedData';
import { createDefaultDocumentControlSettings } from '@/src/domain/documentSignatureAndControlRules';
import { addDaysToIsoDate, getTodayIsoDate, getWeekDates } from '@/src/lib/date';
import { DEFAULT_LOCALE_CONFIG } from '@/src/lib/locale';
import { generateUuid } from '@/src/lib/uuid';
import {
  DEMO_SIGNATURE_DISCLAIMER,
  DocumentAuditEvent,
  DocumentShareRecord,
  SignatureRequestRecord,
} from '@/src/types/models';
import {
  Appointment,
  AppointmentStatus,
  AppointmentType,
  ClinicalAttachmentRecord,
  ClinicalDocumentRecord,
  ClinicalFormRecord,
  ClinicalNote,
  MedicalHistory,
  OdontogramRecord,
  Patient,
  PatientClinicalAlertsRecord,
  ProcedureCatalogItem,
  Professional,
  ProfessionalAvailability,
  ScheduleBlock,
  StorageSchemaV1,
  TreatmentPlan,
  VitalSignsRecord,
  WaitlistEntry,
} from '@/src/types/models';

export function createDefaultProcedures(
  organizationId: string,
  clinicId: string,
  nowIso: string
): ProcedureCatalogItem[] {
  const items: Array<
    Omit<ProcedureCatalogItem, 'id' | 'organizationId' | 'clinicId' | 'createdAt' | 'updatedAt'>
  > = [
    {
      code: 'OD-001',
      name: 'Avaliação Odontológica Inicial',
      category: 'Diagnóstico',
      specialty: 'Odontologia Clínica',
      classification: 'consulta',
      defaultDurationMinutes: 45,
      description: 'Anamnese odontológica, exame clínico inicial e levantamento de necessidades.',
      observations: 'Duração padrão demonstrativa editável.',
      active: true,
      financialPrep: { eligibleForInsuranceFuture: true },
    },
    {
      code: 'OD-002',
      name: 'Profilaxia e Limpeza Dental',
      category: 'Prevenção',
      specialty: 'Odontologia Clínica',
      classification: 'procedimento',
      defaultDurationMinutes: 45,
      description: 'Raspagem supragengival, profilaxia e orientação de higiene bucal.',
      active: true,
      financialPrep: { eligibleForInsuranceFuture: true },
    },
    {
      code: 'OD-003',
      name: 'Restauração em Resina Composta',
      category: 'Dentística',
      specialty: 'Odontologia Clínica',
      classification: 'procedimento',
      defaultDurationMinutes: 60,
      description: 'Restauração direta em resina composta fotopolimerizável (1 ou mais faces).',
      active: true,
      financialPrep: { eligibleForInsuranceFuture: true },
    },
    {
      code: 'OD-004',
      name: 'Tratamento Endodôntico Unirradicular',
      category: 'Endodontia',
      specialty: 'Endodontia',
      classification: 'procedimento',
      defaultDurationMinutes: 90,
      description: 'Preparo químico-mecânico e obturação de canal em dente unirradicular.',
      active: true,
      financialPrep: { eligibleForInsuranceFuture: true },
    },
    {
      code: 'OD-005',
      name: 'Exodontia Simples',
      category: 'Cirurgia Oral',
      specialty: 'Cirurgia Oral',
      classification: 'cirurgia',
      defaultDurationMinutes: 45,
      description: 'Extração dentária simples sob anestesia local.',
      active: true,
      financialPrep: { eligibleForInsuranceFuture: true },
    },
    {
      code: 'OD-006',
      name: 'Exodontia de Terceiro Molar',
      category: 'Cirurgia Oral',
      specialty: 'Cirurgia Oral',
      classification: 'cirurgia',
      defaultDurationMinutes: 60,
      description: 'Remoção cirúrgica programada de terceiro molar.',
      observations: 'Verificar disponibilidade de sala e exames prévios.',
      active: true,
      financialPrep: { eligibleForInsuranceFuture: false },
    },
    {
      code: 'OD-007',
      name: 'Instalação de Implante Dentário',
      category: 'Implantodontia',
      specialty: 'Cirurgia Oral',
      classification: 'cirurgia',
      defaultDurationMinutes: 90,
      description: 'Procedimento cirúrgico para instalação de implante osseointegrável.',
      active: true,
      financialPrep: { eligibleForInsuranceFuture: false },
    },
    {
      code: 'OD-008',
      name: 'Retorno Pós-Operatório Odontológico',
      category: 'Acompanhamento',
      specialty: 'Cirurgia Oral',
      classification: 'consulta',
      defaultDurationMinutes: 30,
      description: 'Reavaliação cicatricial e remoção de sutura quando aplicável.',
      active: true,
      financialPrep: { eligibleForInsuranceFuture: true },
    },
    {
      code: 'OD-009',
      name: 'Clareamento Dental em Consultório',
      category: 'Estética',
      specialty: 'Odontologia Clínica',
      classification: 'procedimento',
      defaultDurationMinutes: 60,
      description: 'Sessão clínica de clareamento dental supervisionado.',
      active: true,
      financialPrep: { eligibleForInsuranceFuture: false },
    },
    {
      code: 'PED-001',
      name: 'Consulta Pediátrica de Rotina',
      category: 'Atenção Primária',
      specialty: 'Pediatria',
      classification: 'consulta',
      defaultDurationMinutes: 45,
      description: 'Avaliação clínica geral pediátrica e orientações preventivas.',
      active: true,
      financialPrep: { eligibleForInsuranceFuture: true },
    },
    {
      code: 'PED-002',
      name: 'Consulta de Puericultura',
      category: 'Desenvolvimento Infantil',
      specialty: 'Pediatria',
      classification: 'consulta',
      defaultDurationMinutes: 45,
      description: 'Acompanhamento periódico de crescimento, desenvolvimento e orientações.',
      active: true,
      financialPrep: { eligibleForInsuranceFuture: true },
    },
    {
      code: 'PED-003',
      name: 'Retorno Pediátrico Breve',
      category: 'Acompanhamento',
      specialty: 'Pediatria',
      classification: 'consulta',
      defaultDurationMinutes: 30,
      description: 'Reavaliação clínica após conduta inicial ou solicitação de exames.',
      active: true,
      financialPrep: { eligibleForInsuranceFuture: true },
    },
    {
      code: 'PED-004',
      name: 'Avaliação Pré-Operatória Pediátrica',
      category: 'Avaliação Clínica',
      specialty: 'Pediatria',
      classification: 'consulta',
      defaultDurationMinutes: 40,
      description: 'Avaliação clínica geral prévia a procedimentos eletivos.',
      active: true,
      financialPrep: { eligibleForInsuranceFuture: true },
    },
    {
      code: 'MED-001',
      name: 'Pequeno Procedimento Ambulatorial',
      category: 'Ambulatorial',
      specialty: 'Clínica Médica',
      classification: 'procedimento',
      defaultDurationMinutes: 30,
      description: 'Curativo especializado ou pequeno procedimento ambulatorial simples.',
      active: true,
      financialPrep: { eligibleForInsuranceFuture: true },
    },
  ];

  return items.map((item) => ({
    ...item,
    id: generateUuid(),
    organizationId,
    clinicId,
    createdAt: nowIso,
    updatedAt: nowIso,
  }));
}

export function createDemoSeedData(): StorageSchemaV1 {
  const nowIso = new Date().toISOString();
  const today = getTodayIsoDate(DEFAULT_LOCALE_CONFIG.defaultTimezone);
  const weekDates = getWeekDates(today);

  const organizationId = generateUuid();
  const clinicId = generateUuid();
  const dentistId = generateUuid();
  const pediatricianId = generateUuid();
  const userDentistId = generateUuid();
  const userPediatricianId = generateUuid();

  const organizations = [
    {
      id: organizationId,
      name: 'Organização Demo Saúde Integrada',
      slug: 'org-demo-saude-integrada',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const clinics = [
    {
      id: clinicId,
      organizationId,
      name: 'Clínica Demo Horizonte Saúde',
      tradeName: 'Horizonte Saúde Demo',
      phone: '(82) 3000-0100',
      email: 'contato-demo@example.com',
      address: 'Av. Fictícia de Demonstração, 100 — Bairro Demo, Maceió - AL',
      businessHours: 'Seg a Sex: 08:00 às 18:00 · Sáb: 08:00 às 12:00',
      timezone: DEFAULT_LOCALE_CONFIG.defaultTimezone,
      locale: DEFAULT_LOCALE_CONFIG.locale,
      currency: DEFAULT_LOCALE_CONFIG.currency,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const professionals: Professional[] = [
    {
      id: dentistId,
      organizationId,
      clinicId,
      name: 'Dr. Henrique Demo Silveira',
      category: 'Cirurgião-Dentista',
      specialty: 'Odontologia Clínica e Cirurgia Oral',
      council: 'CRO-AL',
      registrationNumber: '00001-DEMO',
      phone: '(82) 90000-0101',
      email: 'henrique.demo@example.com',
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: pediatricianId,
      organizationId,
      clinicId,
      name: 'Dra. Camila Demo Vasconcelos',
      category: 'Médica',
      specialty: 'Pediatria',
      council: 'CRM-AL',
      registrationNumber: '00002-DEMO',
      phone: '(82) 90000-0102',
      email: 'camila.demo@example.com',
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const users = [
    {
      id: userDentistId,
      organizationId,
      name: professionals[0].name,
      email: professionals[0].email,
      role: 'demo_practitioner' as const,
      professionalId: dentistId,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: userPediatricianId,
      organizationId,
      name: professionals[1].name,
      email: professionals[1].email,
      role: 'demo_practitioner' as const,
      professionalId: pediatricianId,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const rawPatients: Array<{
    code: string;
    name: string;
    birthDate: string;
    sex: Patient['sex'];
    phone: string;
    email: string;
    address: string;
    guardianName?: string;
    guardianContact?: string;
    notes?: string;
    status: Patient['status'];
  }> = [
    {
      code: 'PAC-0001',
      name: 'Paciente Demo 001 (Adulto)',
      birthDate: '1988-04-12',
      sex: 'feminino',
      phone: '(82) 90000-1001',
      email: 'paciente.demo001@example.com',
      address: 'Rua Fictícia 001, Bairro Demo, Maceió - AL',
      notes: 'Preferência por atendimento no período da manhã.',
      status: 'active',
    },
    {
      code: 'PAC-0002',
      name: 'Paciente Demo 002 (Pediátrico)',
      birthDate: '2019-09-23',
      sex: 'masculino',
      phone: '(82) 90000-1002',
      email: 'responsavel.demo002@example.com',
      address: 'Rua Fictícia 002, Bairro Demo, Maceió - AL',
      guardianName: 'Responsável Demo 002',
      guardianContact: '(82) 90000-2002',
      notes: 'Acompanhamento pediátrico de rotina.',
      status: 'active',
    },
    {
      code: 'PAC-0003',
      name: 'Paciente Demo 003 (Adulto)',
      birthDate: '1979-11-05',
      sex: 'masculino',
      phone: '(82) 90000-1003',
      email: 'paciente.demo003@example.com',
      address: 'Av. Exemplo 003, Bairro Demo, Maceió - AL',
      notes: 'Retorno odontológico pós-avaliação.',
      status: 'active',
    },
    {
      code: 'PAC-0004',
      name: 'Paciente Demo 004 (Pediátrico)',
      birthDate: '2022-02-14',
      sex: 'feminino',
      phone: '(82) 90000-1004',
      email: 'responsavel.demo004@example.com',
      address: 'Travessa Fictícia 004, Bairro Demo, Maceió - AL',
      guardianName: 'Responsável Demo 004',
      guardianContact: '(82) 90000-2004',
      status: 'active',
    },
    {
      code: 'PAC-0005',
      name: 'Paciente Demo 005 (Adulto)',
      birthDate: '1993-07-19',
      sex: 'feminino',
      phone: '(82) 90000-1005',
      email: 'paciente.demo005@example.com',
      address: 'Rua Fictícia 005, Bairro Demo, Maceió - AL',
      notes: 'Avaliação pré-operatória de terceiro molar.',
      status: 'active',
    },
    {
      code: 'PAC-0006',
      name: 'Paciente Demo 006 (Adulto)',
      birthDate: '1967-01-30',
      sex: 'masculino',
      phone: '(82) 90000-1006',
      email: 'paciente.demo006@example.com',
      address: 'Rua Fictícia 006, Bairro Demo, Maceió - AL',
      status: 'active',
    },
    {
      code: 'PAC-0007',
      name: 'Paciente Demo 007 (Pediátrico)',
      birthDate: '2015-06-08',
      sex: 'masculino',
      phone: '(82) 90000-1007',
      email: 'responsavel.demo007@example.com',
      address: 'Rua Fictícia 007, Bairro Demo, Maceió - AL',
      guardianName: 'Responsável Demo 007',
      guardianContact: '(82) 90000-2007',
      status: 'active',
    },
    {
      code: 'PAC-0008',
      name: 'Paciente Demo 008 (Adulto)',
      birthDate: '1998-12-03',
      sex: 'nao_informar',
      phone: '(82) 90000-1008',
      email: 'paciente.demo008@example.com',
      address: 'Alameda Fictícia 008, Bairro Demo, Maceió - AL',
      status: 'active',
    },
    {
      code: 'PAC-0009',
      name: 'Paciente Demo 009 (Lactente)',
      birthDate: addDaysToIsoDate(today, -145),
      sex: 'feminino',
      phone: '(82) 90000-1009',
      email: 'responsavel.demo009@example.com',
      address: 'Rua Fictícia 009, Bairro Demo, Maceió - AL',
      guardianName: 'Responsável Demo 009',
      guardianContact: '(82) 90000-2009',
      notes: 'Consulta de puericultura (lactente).',
      status: 'active',
    },
    {
      code: 'PAC-0010',
      name: 'Paciente Demo 010 (Adulto)',
      birthDate: '1984-08-27',
      sex: 'feminino',
      phone: '(82) 90000-1010',
      email: 'paciente.demo010@example.com',
      address: 'Rua Fictícia 010, Bairro Demo, Maceió - AL',
      status: 'active',
    },
    {
      code: 'PAC-0011',
      name: 'Paciente Demo 011 (Adulto)',
      birthDate: '1972-05-11',
      sex: 'masculino',
      phone: '(82) 90000-1011',
      email: 'paciente.demo011@example.com',
      address: 'Rua Fictícia 011, Bairro Demo, Maceió - AL',
      status: 'active',
    },
    {
      code: 'PAC-0012',
      name: 'Paciente Demo 012 (Pediátrico)',
      birthDate: '2017-10-15',
      sex: 'feminino',
      phone: '(82) 90000-1012',
      email: 'responsavel.demo012@example.com',
      address: 'Rua Fictícia 012, Bairro Demo, Maceió - AL',
      guardianName: 'Responsável Demo 012',
      guardianContact: '(82) 90000-2012',
      status: 'active',
    },
    {
      code: 'PAC-0013',
      name: 'Paciente Demo 013 (Adulto)',
      birthDate: '1991-03-22',
      sex: 'masculino',
      phone: '(82) 90000-1013',
      email: 'paciente.demo013@example.com',
      address: 'Rua Fictícia 013, Bairro Demo, Maceió - AL',
      status: 'active',
    },
    {
      code: 'PAC-0014',
      name: 'Paciente Demo 014 (Pediátrico)',
      birthDate: '2013-01-09',
      sex: 'masculino',
      phone: '(82) 90000-1014',
      email: 'responsavel.demo014@example.com',
      address: 'Rua Fictícia 014, Bairro Demo, Maceió - AL',
      guardianName: 'Responsável Demo 014',
      guardianContact: '(82) 90000-2014',
      status: 'active',
    },
    {
      code: 'PAC-0015',
      name: 'Paciente Demo 015 (Adulto)',
      birthDate: '1986-11-29',
      sex: 'feminino',
      phone: '(82) 90000-1015',
      email: 'paciente.demo015@example.com',
      address: 'Rua Fictícia 015, Bairro Demo, Maceió - AL',
      status: 'active',
    },
    {
      code: 'PAC-0016',
      name: 'Paciente Demo 016 (Adulto)',
      birthDate: '1975-09-02',
      sex: 'outro',
      phone: '(82) 90000-1016',
      email: 'paciente.demo016@example.com',
      address: 'Rua Fictícia 016, Bairro Demo, Maceió - AL',
      status: 'active',
    },
    {
      code: 'PAC-0017',
      name: 'Paciente Demo 017 (Pediátrico)',
      birthDate: '2020-07-04',
      sex: 'feminino',
      phone: '(82) 90000-1017',
      email: 'responsavel.demo017@example.com',
      address: 'Rua Fictícia 017, Bairro Demo, Maceió - AL',
      guardianName: 'Responsável Demo 017',
      guardianContact: '(82) 90000-2017',
      status: 'active',
    },
    {
      code: 'PAC-0018',
      name: 'Paciente Demo 018 (Adulto)',
      birthDate: '1995-02-17',
      sex: 'masculino',
      phone: '(82) 90000-1018',
      email: 'paciente.demo018@example.com',
      address: 'Rua Fictícia 018, Bairro Demo, Maceió - AL',
      notes: 'Cadastro inativo apenas para demonstração de filtro.',
      status: 'inactive',
    },
    {
      code: 'PAC-0019',
      name: 'Paciente Demo 019 (Adulto)',
      birthDate: '1981-06-25',
      sex: 'feminino',
      phone: '(82) 90000-1019',
      email: 'paciente.demo019@example.com',
      address: 'Rua Fictícia 019, Bairro Demo, Maceió - AL',
      status: 'active',
    },
    {
      code: 'PAC-0020',
      name: 'Paciente Demo 020 (Pediátrico)',
      birthDate: '2018-04-01',
      sex: 'masculino',
      phone: '(82) 90000-1020',
      email: 'responsavel.demo020@example.com',
      address: 'Rua Fictícia 020, Bairro Demo, Maceió - AL',
      guardianName: 'Responsável Demo 020',
      guardianContact: '(82) 90000-2020',
      status: 'active',
    },
    {
      code: 'PAC-0021',
      name: 'Paciente Demo 021 (Recém-nascido)',
      birthDate: addDaysToIsoDate(today, -18),
      sex: 'feminino',
      phone: '(82) 90000-1021',
      email: 'responsavel.demo021@example.com',
      address: 'Rua Fictícia 021, Bairro Demo, Maceió - AL',
      guardianName: 'Responsável Demo 021',
      guardianContact: '(82) 90000-2021',
      notes: 'Primeira avaliação pediátrica de puericultura neonatal (dados fictícios).',
      status: 'active',
    },
  ];

  const patients: Patient[] = rawPatients.map((item, idx) => {
    const createdAt = addDaysToIsoDate(today, -30 + idx) + 'T10:00:00.000Z';
    const isPediatric = Boolean(item.guardianName);
    const contactsGuardians = item.guardianName
      ? [
          {
            id: generateUuid(),
            name: item.guardianName,
            relationship: 'Responsável legal (demo)',
            phone: item.guardianContact ?? item.phone,
            isLegalGuardian: true,
            isFinancialResponsible: idx !== 1, // Demonstrate separation on PAC-0002
            isPrimaryContact: true,
            notes: idx === 1 ? 'Responsável financeiro separado para demonstração.' : undefined,
          },
          ...(idx === 1
            ? [
                {
                  id: generateUuid(),
                  name: 'Responsável Financeiro Demo 002',
                  relationship: 'Genitor(a) / Financeiro',
                  phone: '(82) 90000-2902',
                  isLegalGuardian: false,
                  isFinancialResponsible: true,
                  isPrimaryContact: false,
                },
              ]
            : []),
        ]
      : undefined;

    return {
      id: generateUuid(),
      organizationId,
      clinicId,
      internalCode: item.code,
      fullName: item.name,
      socialName: idx === 0 ? 'Demo 001' : undefined,
      birthDate: item.birthDate,
      sex: item.sex,
      phone: item.phone,
      secondaryPhone: idx === 0 ? '(82) 90000-3001' : undefined,
      email: item.email,
      cpf: '',
      address: item.address,
      emergencyContact: idx === 4 ? 'Contato Emergência Demo (82) 90000-3005' : undefined,
      contactPreference: idx % 2 === 0 ? 'whatsapp' : 'ligacao',
      origin: idx % 3 === 0 ? 'Indicação de paciente' : 'Busca orgânica (demo)',
      referenceProfessionalId: isPediatric ? pediatricianId : dentistId,
      insuranceName: idx % 4 === 0 ? 'Convênio Saúde Demo (Particular/Demo)' : 'Particular',
      guardianName: item.guardianName,
      guardianContact: item.guardianContact,
      contactsGuardians,
      administrativeNotes: item.notes,
      status: item.status,
      createdAt,
      updatedAt: createdAt,
    };
  });

  // Build appointments for today and across the current week without conflicts
  const apptBlueprints: Array<{
    date: string;
    startTime: string;
    endTime: string;
    patientIndex: number;
    profId: string;
    type: AppointmentType;
    status: AppointmentStatus;
    notes: string;
  }> = [
    // Today appointments (various statuses & types, including surgery)
    {
      date: today,
      startTime: '08:30',
      endTime: '09:15',
      patientIndex: 0,
      profId: dentistId,
      type: 'avaliacao',
      status: 'concluido',
      notes: 'Avaliação odontológica inicial (registro demonstrativo).',
    },
    {
      date: today,
      startTime: '09:30',
      endTime: '10:30',
      patientIndex: 4,
      profId: dentistId,
      type: 'cirurgia',
      status: 'confirmado',
      notes: 'Cirurgia oral programada (dados sintéticos).',
    },
    {
      date: today,
      startTime: '09:00',
      endTime: '09:45',
      patientIndex: 1,
      profId: pediatricianId,
      type: 'consulta',
      status: 'confirmado',
      notes: 'Consulta pediátrica de acompanhamento.',
    },
    {
      date: today,
      startTime: '10:30',
      endTime: '11:15',
      patientIndex: 3,
      profId: pediatricianId,
      type: 'retorno',
      status: 'em_atendimento',
      notes: 'Retorno para reavaliação clínica.',
    },
    {
      date: today,
      startTime: '14:00',
      endTime: '14:45',
      patientIndex: 2,
      profId: dentistId,
      type: 'procedimento',
      status: 'agendado',
      notes: 'Procedimento restaurador demonstrativo.',
    },
    {
      date: today,
      startTime: '15:00',
      endTime: '15:45',
      patientIndex: 8,
      profId: pediatricianId,
      type: 'consulta',
      status: 'confirmado',
      notes: 'Puericultura — calendário demonstrativo.',
    },
    {
      date: today,
      startTime: '16:00',
      endTime: '16:30',
      patientIndex: 5,
      profId: dentistId,
      type: 'pos_operatorio',
      status: 'agendado',
      notes: 'Acompanhamento pós-operatório de 7 dias.',
    },
  ];

  // Add appointments on other days of the current week
  const otherDays = weekDates.filter((d) => d !== today && d !== weekDates[6]); // Mon-Sat excluding today
  otherDays.forEach((day, index) => {
    const pA = (index * 2 + 6) % 17;
    const pB = (index * 2 + 7) % 17;
    const isPastDay = day < today;

    apptBlueprints.push({
      date: day,
      startTime: '09:00',
      endTime: '09:45',
      patientIndex: pA,
      profId: dentistId,
      type: index % 2 === 0 ? 'consulta' : 'procedimento',
      status: isPastDay ? 'concluido' : index % 2 === 0 ? 'confirmado' : 'agendado',
      notes: 'Atendimento odontológico semanal demonstrativo.',
    });

    apptBlueprints.push({
      date: day,
      startTime: '10:00',
      endTime: '10:45',
      patientIndex: pB,
      profId: pediatricianId,
      type: index === 1 ? 'retorno' : 'consulta',
      status: isPastDay ? (index === 0 ? 'nao_compareceu' : 'concluido') : 'agendado',
      notes: 'Atendimento pediátrico semanal demonstrativo.',
    });
  });

  const appointments: Appointment[] = apptBlueprints.map((bp) => ({
    id: generateUuid(),
    organizationId,
    clinicId,
    patientId: patients[bp.patientIndex].id,
    professionalId: bp.profId,
    date: bp.date,
    startTime: bp.startTime,
    endTime: bp.endTime,
    type: bp.type,
    status: bp.status,
    notes: bp.notes,
    createdAt: nowIso,
    updatedAt: nowIso,
  }));

  const medicalHistories: MedicalHistory[] = [
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      patientId: patients[0].id,
      chiefComplaint: {
        status: 'informed',
        details: 'Sensibilidade dentária em região posterior direita há 2 semanas (dado sintético).',
      },
      medicalHistory: {
        status: 'informed',
        details: 'Acompanhamento clínico regular sem intercorrências recentes.',
      },
      preexistingConditions: {
        status: 'denied',
        details: '',
      },
      allergies: {
        status: 'informed',
        details: 'Alergia relatada a dipirona (dado fictício para demonstração).',
      },
      currentMedications: {
        status: 'denied',
        details: '',
      },
      surgicalHistory: {
        status: 'unknown',
        details: '',
      },
      clinicalObservations: 'Paciente orientado sobre registro demonstrativo sem validade clínica real.',
      updatedByProfessionalId: dentistId,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      patientId: patients[1].id,
      chiefComplaint: {
        status: 'informed',
        details: 'Consulta pediátrica de acompanhamento de crescimento (dado sintético).',
      },
      medicalHistory: {
        status: 'informed',
        details: 'Nascimento a termo, desenvolvimento compatível com a faixa etária.',
      },
      preexistingConditions: {
        status: 'denied',
        details: '',
      },
      allergies: {
        status: 'denied',
        details: '',
      },
      currentMedications: {
        status: 'denied',
        details: '',
      },
      surgicalHistory: {
        status: 'denied',
        details: '',
      },
      clinicalObservations: 'Acompanhado por Responsável Demo 002.',
      updatedByProfessionalId: pediatricianId,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      patientId: patients[4].id,
      chiefComplaint: {
        status: 'informed',
        details: 'Avaliação para exodontia eletiva de terceiro molar inferior (dado sintético).',
      },
      medicalHistory: {
        status: 'informed',
        details: 'Sem alterações sistêmicas referidas na entrevista demonstrativa.',
      },
      preexistingConditions: {
        status: 'unknown',
        details: '',
      },
      allergies: {
        status: 'denied',
        details: '',
      },
      currentMedications: {
        status: 'informed',
        details: 'Uso eventual de suplemento vitamínico (dado fictício).',
      },
      surgicalHistory: {
        status: 'denied',
        details: '',
      },
      clinicalObservations: 'Aguardando procedimento cirúrgico demonstrativo.',
      updatedByProfessionalId: dentistId,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const finalizedNoteId = generateUuid();

  const clinicalNotes: ClinicalNote[] = [
    {
      id: finalizedNoteId,
      organizationId,
      clinicId,
      patientId: patients[0].id,
      professionalId: dentistId,
      appointmentId: appointments[0].id,
      dateTime: `${today}T08:45`,
      reason: 'Avaliação odontológica inicial',
      evolutionDescription:
        'Paciente Demo 001 compareceu para avaliação odontológica inicial. Exame clínico demonstrativo sem achados agudos além de sensibilidade localizada.',
      conduct: 'Orientação de higiene bucal e agendamento de acompanhamento (registro sintético).',
      guidance: 'Evitar estímulos térmicos intensos até reavaliação.',
      complementaryNotes: 'Registro demonstrativo finalizado para validação de imutabilidade.',
      status: 'finalized',
      finalizedAt: nowIso,
      isRectification: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      patientId: patients[0].id,
      professionalId: dentistId,
      dateTime: `${today}T09:05`,
      reason: 'Retificação — Complemento de informação clínica',
      evolutionDescription:
        'Adendo demonstrativo: confirmado relato prévio de sensibilidade exclusivamente ao frio, sem dor espontânea.',
      conduct: 'Mantida a conduta registrada na evolução original.',
      guidance: 'Manter observação.',
      complementaryNotes: 'Retificação vinculada ao registro original preservado.',
      status: 'finalized',
      finalizedAt: nowIso,
      parentNoteId: finalizedNoteId,
      isRectification: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      patientId: patients[1].id,
      professionalId: pediatricianId,
      appointmentId: appointments[2].id,
      dateTime: `${today}T09:20`,
      reason: 'Consulta pediátrica de rotina',
      evolutionDescription:
        'Rascunho demonstrativo: Paciente Demo 002 em bom estado geral, acompanhado pelo responsável.',
      conduct: 'Aguardando conclusão da avaliação em consultório.',
      guidance: '',
      complementaryNotes: 'Rascunho editável para demonstração de fluxo.',
      status: 'draft',
      isRectification: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      patientId: patients[2].id,
      professionalId: pediatricianId,
      dateTime: `${today}T11:30`,
      reason: 'Consulta médica geral — Acompanhamento clínico (SOAP)',
      evolutionFormat: 'soap',
      soap: {
        subjective:
          'Paciente Demo 003 compareceu para avaliação clínica de rotina sem queixas agudas no momento (dado fictício).',
        objective:
          'Bom estado geral, corado, hidratado, eupneico ao repouso. Sem alterações referidas ao exame físico demonstrativo.',
        assessment:
          'Evolução clínica descritiva estável em acompanhamento ambulatorial demonstrativo.',
        plan: 'Manter acompanhamento periódico e registrar sinais vitais na próxima consulta.',
      },
      evolutionDescription:
        'S: Paciente Demo 003 compareceu para avaliação clínica de rotina sem queixas agudas no momento.\nO: Bom estado geral, corado, hidratado, eupneico.\nA: Evolução clínica descritiva estável.',
      conduct: 'Manter acompanhamento periódico e registrar sinais vitais na próxima consulta.',
      guidance: 'Manter hábitos saudáveis e retorno conforme programação clínica.',
      complementaryNotes: 'Registro estruturado no formato SOAP (dados sintéticos).',
      status: 'finalized',
      finalizedAt: nowIso,
      isRectification: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const professionalAvailabilities: ProfessionalAvailability[] = [
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      professionalId: dentistId,
      days: createDefaultStandardAvailabilityDays(),
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const sundayInWeek = weekDates[6];
  const wednesdayInWeek = weekDates[2];
  const nextWeekEnd = addDaysToIsoDate(today, 28);

  const scheduleBlocks: ScheduleBlock[] = [
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      professionalId: dentistId,
      title: 'Reunião clínica semanal (demonstrativo)',
      type: 'reuniao',
      modality: 'flexivel',
      startDate: wednesdayInWeek,
      endDate: nextWeekEnd,
      allDay: false,
      startTime: '12:00',
      endTime: '13:30',
      recurrence: 'weekly',
      recurrenceWeekdays: ['wed'],
      reason: 'Alinhamento interno semanal — permite exceções justificadas.',
      createdByUserId: userDentistId,
      createdByName: 'Dr. Demo Silva',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      professionalId: undefined,
      title: 'Manutenção preventiva da clínica (demonstrativo)',
      type: 'manutencao',
      modality: 'restritivo',
      startDate: sundayInWeek,
      endDate: sundayInWeek,
      allDay: false,
      startTime: '13:00',
      endTime: '18:00',
      recurrence: 'none',
      reason: 'Manutenção elétrica programada em toda a clínica.',
      createdByUserId: userDentistId,
      createdByName: 'Dr. Demo Silva',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const waitlistEntries: WaitlistEntry[] = [
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      patientId: patients[6].id,
      preferredProfessionalId: dentistId,
      preferredAppointmentType: 'avaliacao',
      preferredShift: 'manha',
      preferredDateStart: today,
      preferredDateEnd: addDaysToIsoDate(today, 14),
      priority: 'alta',
      status: 'aguardando',
      notes: 'Solicitou encaixe caso haja desistência no período da manhã.',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      patientId: patients[8].id,
      preferredProfessionalId: pediatricianId,
      preferredAppointmentType: 'retorno',
      preferredShift: 'tarde',
      preferredDateStart: today,
      preferredDateEnd: addDaysToIsoDate(today, 21),
      priority: 'media',
      status: 'contatado',
      notes: 'Contato telefônico demonstrativo em andamento para confirmação de horário.',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      patientId: patients[10].id,
      preferredAppointmentType: 'consulta',
      preferredShift: 'qualquer',
      priority: 'baixa',
      status: 'aguardando',
      notes: 'Flexibilidade total de profissional e horário.',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const procedures = createDefaultProcedures(organizationId, clinicId, nowIso);

  // Attach procedure snapshots to initial today appointments for richer demonstration
  const procAval = procedures.find((p) => p.code === 'OD-001');
  const procSiso = procedures.find((p) => p.code === 'OD-006');
  const procPed = procedures.find((p) => p.code === 'PED-001');
  const procRest = procedures.find((p) => p.code === 'OD-003');

  if (appointments[0] && procAval) {
    appointments[0].procedureId = procAval.id;
    appointments[0].procedureNameSnapshot = procAval.name;
    appointments[0].plannedDurationMinutesSnapshot = procAval.defaultDurationMinutes;
  }
  if (appointments[1] && procSiso) {
    appointments[1].procedureId = procSiso.id;
    appointments[1].procedureNameSnapshot = procSiso.name;
    appointments[1].plannedDurationMinutesSnapshot = procSiso.defaultDurationMinutes;
  }
  if (appointments[2] && procPed) {
    appointments[2].procedureId = procPed.id;
    appointments[2].procedureNameSnapshot = procPed.name;
    appointments[2].plannedDurationMinutesSnapshot = procPed.defaultDurationMinutes;
  }
  if (appointments[4] && procRest) {
    appointments[4].procedureId = procRest.id;
    appointments[4].procedureNameSnapshot = procRest.name;
    appointments[4].plannedDurationMinutesSnapshot = procRest.defaultDurationMinutes;
  }

  const procProf = procedures.find((p) => p.code === 'OD-002');
  const procRet = procedures.find((p) => p.code === 'OD-008');
  const procPuer = procedures.find((p) => p.code === 'PED-002');

  const plan1Id = generateUuid();
  const plan1Stage1Id = generateUuid();
  const plan2Id = generateUuid();
  const plan2Stage1Id = generateUuid();

  if (appointments[0]) {
    appointments[0].treatmentPlanId = plan1Id;
    appointments[0].treatmentStageId = plan1Stage1Id;
  }
  if (appointments[1]) {
    appointments[1].treatmentPlanId = plan2Id;
    appointments[1].treatmentStageId = plan2Stage1Id;
  }

  const treatmentPlans: TreatmentPlan[] = [
    {
      id: plan1Id,
      organizationId,
      clinicId,
      patientId: patients[0].id,
      responsibleProfessionalId: dentistId,
      title: 'Reabilitação Preventiva e Dentística (Demo)',
      objective:
        'Organização sequencial de avaliação inicial, profilaxia e restauração em resina composta.',
      specialty: 'Odontologia Clínica',
      status: 'em_andamento',
      acceptedAt: nowIso,
      generalNotes: 'Plano demonstrativo com primeira etapa concluída e etapas seguintes planejadas.',
      stages: [
        {
          id: plan1Stage1Id,
          order: 1,
          procedureId: procAval?.id,
          procedureNameSnapshot: procAval?.name ?? 'Avaliação Odontológica Inicial',
          title: 'Avaliação odontológica inicial e exame clínico',
          description: 'Levantamento de necessidades e registro de anamnese.',
          professionalId: dentistId,
          plannedDurationMinutes: procAval?.defaultDurationMinutes ?? 45,
          status: 'realizada',
          linkedAppointmentId: appointments[0]?.id,
          completedAt: nowIso,
        },
        {
          id: generateUuid(),
          order: 2,
          procedureId: procProf?.id,
          procedureNameSnapshot: procProf?.name ?? 'Profilaxia e Limpeza Dental',
          title: 'Profilaxia e orientação de higiene bucal',
          professionalId: dentistId,
          plannedDurationMinutes: procProf?.defaultDurationMinutes ?? 45,
          status: 'planejada',
        },
        {
          id: generateUuid(),
          order: 3,
          procedureId: procRest?.id,
          procedureNameSnapshot: procRest?.name ?? 'Restauração em Resina Composta',
          title: 'Restauração direta em resina composta',
          professionalId: dentistId,
          plannedDurationMinutes: procRest?.defaultDurationMinutes ?? 60,
          status: 'planejada',
          notes: 'Agendar após conclusão da profilaxia.',
        },
      ],
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: plan2Id,
      organizationId,
      clinicId,
      patientId: patients[4].id,
      responsibleProfessionalId: dentistId,
      title: 'Planejamento Cirúrgico de Terceiro Molar (Demo)',
      objective:
        'Sequência programada de exodontia eletiva de terceiro molar e retorno pós-operatório.',
      specialty: 'Cirurgia Oral',
      status: 'proposto',
      generalNotes: 'Aguardando confirmação administrativa final e execução cirúrgica.',
      stages: [
        {
          id: plan2Stage1Id,
          order: 1,
          procedureId: procSiso?.id,
          procedureNameSnapshot: procSiso?.name ?? 'Exodontia de Terceiro Molar',
          title: 'Exodontia programada de terceiro molar',
          professionalId: dentistId,
          plannedDurationMinutes: procSiso?.defaultDurationMinutes ?? 60,
          status: 'agendada',
          linkedAppointmentId: appointments[1]?.id,
        },
        {
          id: generateUuid(),
          order: 2,
          procedureId: procRet?.id,
          procedureNameSnapshot: procRet?.name ?? 'Retorno Pós-Operatório Odontológico',
          title: 'Retorno pós-operatório (7 dias)',
          professionalId: dentistId,
          plannedDurationMinutes: procRet?.defaultDurationMinutes ?? 30,
          status: 'planejada',
        },
      ],
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      patientId: patients[1].id,
      responsibleProfessionalId: pediatricianId,
      title: 'Acompanhamento Pediátrico Semestral (Demo)',
      objective: 'Sequência demonstrativa de acompanhamento pediátrico e puericultura.',
      specialty: 'Pediatria',
      status: 'rascunho',
      generalNotes: 'Rascunho administrativo demonstrativo para acompanhamento periódico.',
      stages: [
        {
          id: generateUuid(),
          order: 1,
          procedureId: procPed?.id,
          procedureNameSnapshot: procPed?.name ?? 'Consulta Pediátrica de Rotina',
          title: 'Consulta pediátrica de rotina',
          professionalId: pediatricianId,
          plannedDurationMinutes: procPed?.defaultDurationMinutes ?? 45,
          status: 'planejada',
        },
        {
          id: generateUuid(),
          order: 2,
          procedureId: procPuer?.id,
          procedureNameSnapshot: procPuer?.name ?? 'Consulta de Puericultura',
          title: 'Reavaliação de puericultura (90 dias)',
          professionalId: pediatricianId,
          plannedDurationMinutes: procPuer?.defaultDurationMinutes ?? 45,
          status: 'planejada',
        },
      ],
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const clinicalTemplates = createInitialClinicalTemplates(organizationId, clinicId, nowIso);
  const odontoTemplate = clinicalTemplates.find((t) => t.code === 'ANAM-ODONTO');
  const pedTemplate = clinicalTemplates.find((t) => t.code === 'ANAM-PEDIATRIA');
  const medTemplate = clinicalTemplates.find((t) => t.code === 'ANAM-MEDICA');
  const bmfTemplate = clinicalTemplates.find((t) => t.code === 'ANAM-BMF');
  const implantTemplate = clinicalTemplates.find((t) => t.code === 'ANAM-IMPLANT');

  const clinicalFormRecords: ClinicalFormRecord[] = [];
  if (odontoTemplate) {
    const responses = odontoTemplate.sections.flatMap((sec) =>
      sec.fields.map((field) => {
        let value: string | boolean | string[] | 'yes' | 'no' | 'unknown' | null = null;
        let details = '';
        if (field.key === 'od_queixa_principal') {
          value =
            'Sensibilidade localizada em região posterior direita ao ingerir bebidas frias (dado fictício).';
        } else if (field.key === 'od_doencas_preexistentes') {
          value = 'no';
        } else if (field.key === 'od_alergias') {
          value = 'yes';
          details = 'Alergia relatada a dipirona (registro demonstrativo).';
        } else if (field.key === 'od_medicamentos') {
          value = 'no';
        } else if (field.key === 'od_alteracoes_hemorragicas') {
          value = 'unknown';
        } else if (field.key === 'od_motivo_consulta') {
          value = 'Dor ou sensibilidade';
        } else if (field.key === 'od_sangramento_gengival') {
          value = 'no';
        } else if (field.key === 'od_habitos_parafuncionais') {
          value = ['Nenhum relatado'];
        } else if (field.key === 'od_higiene_oral') {
          value = 'Escovação 3x ao dia e uso eventual de fio dental.';
        } else if (field.key === 'od_uso_proteses') {
          value = 'no';
        } else if (field.key === 'od_conduta') {
          value = 'Registro demonstrativo finalizado com versionamento preservado.';
        }

        return {
          fieldId: field.id,
          fieldKey: field.key,
          fieldLabelSnapshot: field.label,
          fieldTypeSnapshot: field.type,
          sectionTitleSnapshot: sec.title,
          value,
          details,
        };
      })
    );

    clinicalFormRecords.push({
      id: generateUuid(),
      organizationId,
      clinicId,
      patientId: patients[0].id,
      professionalId: dentistId,
      appointmentId: appointments[0]?.id,
      attendedAt: `${today}T08:35`,
      templateId: odontoTemplate.id,
      templateNameSnapshot: odontoTemplate.name,
      templateCategorySnapshot: odontoTemplate.category,
      templateVersion: odontoTemplate.version,
      status: 'finalized',
      finalizedAt: nowIso,
      isRectification: false,
      responses,
      generalNotes: 'Formulário demonstrativo preenchido a partir do modelo Anamnese Odontológica.',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  if (bmfTemplate) {
    const responses = bmfTemplate.sections.flatMap((sec) =>
      sec.fields.map((field) => {
        let value: string | string[] | 'yes' | 'no' | 'unknown' | null = null;
        if (field.key === 'bmf_historia_atual') {
          value =
            'Avaliação pré-operatória para exodontia eletiva de terceiro molar inferior (dado fictício).';
        } else if (field.key === 'bmf_antecedentes_cirurgicos') {
          value = 'no';
        } else if (field.key === 'bmf_abertura_bucal') {
          value = '44 mm sem desvio mandibular';
        } else if (field.key === 'bmf_neurossensorial') {
          value = 'Preservada bilateralmente';
        } else if (field.key === 'bmf_exames_complementares') {
          value = ['Radiografia panorâmica'];
        } else if (field.key === 'bmf_planejamento_cirurgico') {
          value = 'Exodontia programada sob anestesia local (planejamento descritivo demo).';
        }
        return {
          fieldId: field.id,
          fieldKey: field.key,
          fieldLabelSnapshot: field.label,
          fieldTypeSnapshot: field.type,
          sectionTitleSnapshot: sec.title,
          value,
          details: '',
        };
      })
    );

    clinicalFormRecords.push({
      id: generateUuid(),
      organizationId,
      clinicId,
      patientId: patients[4].id,
      professionalId: dentistId,
      appointmentId: appointments[1]?.id,
      attendedAt: `${today}T09:15`,
      templateId: bmfTemplate.id,
      templateNameSnapshot: bmfTemplate.name,
      templateCategorySnapshot: bmfTemplate.category,
      templateVersion: bmfTemplate.version,
      status: 'finalized',
      finalizedAt: nowIso,
      isRectification: false,
      responses,
      generalNotes: 'Ficha de Cirurgia Bucomaxilofacial demonstrativa.',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  if (implantTemplate) {
    const responses = implantTemplate.sections.flatMap((sec) =>
      sec.fields.map((field) => {
        let value: string | string[] | 'yes' | 'no' | 'unknown' | null = null;
        if (field.key === 'imp_regiao_interesse') {
          value = 'Região posterior mandibular esquerda';
        } else if (field.key === 'imp_dentes_ausentes') {
          value = '36';
        } else if (field.key === 'imp_exames_imagem') {
          value = ['Tomografia computadorizada de feixe cônico'];
        } else if (field.key === 'imp_procedimentos_complementares') {
          value = 'no';
        }
        return {
          fieldId: field.id,
          fieldKey: field.key,
          fieldLabelSnapshot: field.label,
          fieldTypeSnapshot: field.type,
          sectionTitleSnapshot: sec.title,
          value,
          details: '',
        };
      })
    );

    clinicalFormRecords.push({
      id: generateUuid(),
      organizationId,
      clinicId,
      patientId: patients[5].id,
      professionalId: dentistId,
      attendedAt: `${today}T10:15`,
      templateId: implantTemplate.id,
      templateNameSnapshot: implantTemplate.name,
      templateCategorySnapshot: implantTemplate.category,
      templateVersion: implantTemplate.version,
      status: 'draft',
      isRectification: false,
      responses,
      generalNotes: 'Rascunho demonstrativo de Implantodontia.',
      implantTraceabilityPrep: {
        plannedImplantSystem: 'Sistema demonstrativo cônico (preparo estrutural)',
        componentSlotNote: 'Previsão de pilar protético reto — sem controle de estoque nesta versão.',
        futureLotTraceabilityReady: true,
      },
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  if (pedTemplate) {
    const responses = pedTemplate.sections.flatMap((sec) =>
      sec.fields.map((field) => {
        let value: string | number | boolean | string[] | 'yes' | 'no' | 'unknown' | null = null;
        if (field.key === 'ped_informante') value = 'Responsável Demo 002 (Genitora)';
        if (field.key === 'ped_queixa_motivo') {
          value = 'Consulta de acompanhamento pediátrico sem queixas agudas (rascunho demo).';
        }
        if (field.key === 'ped_idade_gestacional') value = 39;
        if (field.key === 'ped_peso_nascer') value = 3280;
        if (field.key === 'ped_vacinal') value = 'Em dia conforme relato do responsável';

        return {
          fieldId: field.id,
          fieldKey: field.key,
          fieldLabelSnapshot: field.label,
          fieldTypeSnapshot: field.type,
          sectionTitleSnapshot: sec.title,
          value,
          details: '',
        };
      })
    );

    clinicalFormRecords.push({
      id: generateUuid(),
      organizationId,
      clinicId,
      patientId: patients[1].id,
      professionalId: pediatricianId,
      appointmentId: appointments[2]?.id,
      attendedAt: `${today}T09:05`,
      templateId: pedTemplate.id,
      templateNameSnapshot: pedTemplate.name,
      templateCategorySnapshot: pedTemplate.category,
      templateVersion: pedTemplate.version,
      status: 'draft',
      isRectification: false,
      responses,
      generalNotes: 'Rascunho demonstrativo em preenchimento.',
      pediatricInformantSnapshot: {
        informantName: 'Responsável Demo 002 (Genitora)',
        legalGuardiansSnapshot: ['Responsável Demo 002 (Responsável legal (demo))'],
      },
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  if (medTemplate) {
    const responses = medTemplate.sections.flatMap((sec) =>
      sec.fields.map((field) => {
        let value: string | string[] | 'yes' | 'no' | 'unknown' | null = null;
        if (field.key === 'med_queixa_principal') {
          value = 'Avaliação clínica periódica de rotina (dado fictício).';
        } else if (field.key === 'med_hda') {
          value = 'Sem queixas agudas recentes; procura acompanhamento ambulatorial preventivo.';
        } else if (field.key === 'med_antecedentes_pessoais') {
          value = 'no';
        } else if (field.key === 'med_antecedentes_familiares') {
          value = 'unknown';
        } else if (field.key === 'med_cirurgias_internacoes') {
          value = 'no';
        } else if (field.key === 'med_alergias') {
          value = 'no';
        } else if (field.key === 'med_medicamentos') {
          value = 'no';
        } else if (field.key === 'med_conduta_plano') {
          value = 'Acompanhamento ambulatorial de rotina e orientações gerais.';
        }
        return {
          fieldId: field.id,
          fieldKey: field.key,
          fieldLabelSnapshot: field.label,
          fieldTypeSnapshot: field.type,
          sectionTitleSnapshot: sec.title,
          value,
          details: '',
        };
      })
    );

    clinicalFormRecords.push({
      id: generateUuid(),
      organizationId,
      clinicId,
      patientId: patients[2].id,
      professionalId: pediatricianId,
      attendedAt: `${today}T11:25`,
      templateId: medTemplate.id,
      templateNameSnapshot: medTemplate.name,
      templateCategorySnapshot: medTemplate.category,
      templateVersion: medTemplate.version,
      status: 'finalized',
      finalizedAt: nowIso,
      isRectification: false,
      responses,
      generalNotes: 'Ficha médica demonstrativa finalizada.',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  const patientClinicalAlerts: PatientClinicalAlertsRecord[] = [
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      patientId: patients[0].id,
      updatedByProfessionalId: dentistId,
      entries: [
        {
          category: 'allergies',
          status: 'present',
          details: 'Alergia relatada a dipirona (dado fictício para demonstração).',
        },
        { category: 'medications', status: 'denied', details: '' },
        { category: 'systemic_conditions', status: 'denied', details: '' },
        { category: 'anticoagulants', status: 'unknown', details: '' },
        { category: 'special_needs', status: 'denied', details: '' },
        { category: 'other', status: 'unfilled', details: '' },
      ],
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      patientId: patients[4].id,
      updatedByProfessionalId: dentistId,
      entries: [
        { category: 'allergies', status: 'denied', details: '' },
        {
          category: 'medications',
          status: 'present',
          details: 'Uso eventual de suplemento vitamínico (dado fictício).',
        },
        { category: 'systemic_conditions', status: 'unknown', details: '' },
        { category: 'anticoagulants', status: 'denied', details: '' },
        { category: 'special_needs', status: 'unfilled', details: '' },
        { category: 'other', status: 'unfilled', details: '' },
      ],
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const clinicalDocuments: ClinicalDocumentRecord[] = [
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      patientId: patients[0].id,
      professionalId: dentistId,
      appointmentId: appointments[0]?.id,
      title: 'Declaração de Comparecimento Demonstrativa',
      documentType: 'declaracao_demo',
      content:
        'Registro textual demonstrativo de comparecimento do paciente fictício Paciente Demo 001 no período matutino. Sem validade legal.',
      status: 'finalized',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      patientId: patients[1].id,
      professionalId: dentistId,
      appointmentId: appointments.find((a) => a.patientId === patients[1].id)?.id,
      title: 'Termo Informativo de Procedimento Restaurador (Rascunho Demo)',
      documentType: 'termo_demo',
      content:
        'Rascunho demonstrativo de orientações pré-procedimento para Paciente Demo 002. Pendente de revisão e finalização demonstrativa pelo profissional responsável.',
      status: 'draft',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      patientId: patients[2].id,
      professionalId: pediatricianId,
      appointmentId: appointments.find((a) => a.patientId === patients[2].id)?.id,
      title: 'Relatório de Acompanhamento Pediátrico Demonstrativo',
      documentType: 'relatorio_demo',
      content:
        'Relatório clínico demonstrativo resumindo evolução pondero-estatural e orientações gerais do paciente fictício Paciente Demo 003. Sem validade legal ou assinatura digital.',
      status: 'finalized',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      patientId: patients[3].id,
      professionalId: pediatricianId,
      appointmentId: appointments.find((a) => a.patientId === patients[3].id)?.id,
      title: 'Atestado de Acompanhamento Escolar (Rascunho Demo)',
      documentType: 'atestado_demo',
      content:
        'Rascunho demonstrativo de atestado para Paciente Demo 004. Ajustar período demonstrativo antes de finalizar. Registro exclusivamente fictício.',
      status: 'draft',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const seedAttBeforeId = generateUuid();
  const seedAttAfterId = generateUuid();
  const seedAttRxId = generateUuid();
  const seedAttDicomId = generateUuid();
  const seedAttImplantLabelId = generateUuid();
  const seedAttLabPdfId = generateUuid();

  const clinicalAttachments: ClinicalAttachmentRecord[] = [
    {
      id: seedAttRxId,
      organizationId,
      clinicId,
      patientId: patients[4].id,
      professionalId: dentistId,
      appointmentId: appointments[1]?.id,
      title: 'Radiografia Panorâmica Sintética (Demo)',
      category: 'imagem',
      fileCategory: 'radiografia',
      fileNameDemo: 'radiografia_panoramica_demo_pac0005.png',
      originalFileName: 'radiografia_panoramica_demo_pac0005.png',
      storageKey: `org/${organizationId}/seed-att/${seedAttRxId}`,
      storageKind: 'indexeddb_demo',
      mimeType: 'image/png',
      sizeBytes: 3180,
      uploadedAt: nowIso,
      uploadedByName: professionals[0].name,
      examDate: today,
      description: 'Imagem radiográfica sintética demonstrativa para avaliação inicial (sem valor diagnóstico).',
      anatomicalRegion: 'Arcada superior e inferior',
      comparisonPhase: 'antes',
      versionNumber: 1,
      status: 'ativo',
      binaryAvailable: true,
      malwareScanStatus: 'nao_executado_demo',
      recordedAt: today,
      notes: 'Registro demonstrativo com binário sintético local em IndexedDB.',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: seedAttBeforeId,
      organizationId,
      clinicId,
      patientId: patients[0].id,
      professionalId: dentistId,
      appointmentId: appointments[0]?.id,
      treatmentPlanId: plan1Id,
      title: 'Fotografia Intraoral Inicial — Antes (Demo)',
      category: 'imagem',
      fileCategory: 'fotografia_intraoral',
      fileNameDemo: 'intraoral_antes_pac0001.png',
      originalFileName: 'intraoral_antes_pac0001.png',
      storageKey: `org/${organizationId}/seed-att/${seedAttBeforeId}`,
      storageKind: 'indexeddb_demo',
      mimeType: 'image/png',
      sizeBytes: 3180,
      uploadedAt: nowIso,
      uploadedByName: professionals[0].name,
      examDate: addDaysToIsoDate(today, -14),
      description: 'Registro fotográfico intraoral sintético pré-procedimento restaurador.',
      anatomicalRegion: 'Quadrante superior direito (elementos 14-16)',
      comparisonPhase: 'antes',
      versionNumber: 1,
      status: 'ativo',
      binaryAvailable: true,
      malwareScanStatus: 'nao_executado_demo',
      recordedAt: addDaysToIsoDate(today, -14),
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: seedAttAfterId,
      organizationId,
      clinicId,
      patientId: patients[0].id,
      professionalId: dentistId,
      appointmentId: appointments[0]?.id,
      treatmentPlanId: plan1Id,
      title: 'Fotografia Intraoral Controle — Depois (Demo)',
      category: 'imagem',
      fileCategory: 'fotografia_intraoral',
      fileNameDemo: 'intraoral_depois_pac0001.png',
      originalFileName: 'intraoral_depois_pac0001.png',
      storageKey: `org/${organizationId}/seed-att/${seedAttAfterId}`,
      storageKind: 'indexeddb_demo',
      mimeType: 'image/png',
      sizeBytes: 3180,
      uploadedAt: nowIso,
      uploadedByName: professionals[0].name,
      examDate: today,
      description: 'Registro fotográfico intraoral sintético pós-procedimento para comparação visual.',
      anatomicalRegion: 'Quadrante superior direito (elementos 14-16)',
      comparisonPhase: 'depois',
      versionNumber: 1,
      status: 'ativo',
      binaryAvailable: true,
      malwareScanStatus: 'nao_executado_demo',
      recordedAt: today,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: seedAttDicomId,
      organizationId,
      clinicId,
      patientId: patients[4].id,
      professionalId: dentistId,
      title: 'Referência de Tomografia Cone Beam — Mandíbula (Metadados DICOM)',
      category: 'imagem',
      fileCategory: 'referencia_tomografia',
      fileNameDemo: 'cbct_mandibula_demo_pac0005.dcm',
      originalFileName: 'cbct_mandibula_demo_pac0005.dcm',
      storageKey: `metadata-ref/${organizationId}/${seedAttDicomId}`,
      storageKind: 'metadata_only',
      mimeType: 'application/dicom',
      sizeBytes: 0,
      uploadedAt: nowIso,
      uploadedByName: professionals[0].name,
      examDate: addDaysToIsoDate(today, -3),
      description: 'Referência estruturada de estudo CBCT (apenas metadados; sem visualizador diagnóstico PACS nesta versão).',
      anatomicalRegion: 'Mandíbula posterior direita (região 46-48)',
      comparisonPhase: 'antes',
      dicomMetadata: {
        modality: 'CBCT',
        studyInstanceUidDemo: '1.2.826.0.1.3680043.8.498.DEMO.20260001',
        seriesDescription: 'CBCT Mandibula FOV 8x8 Sintetico',
        acquisitionDate: addDaysToIsoDate(today, -3),
        anatomicalRegion: 'Mandíbula posterior direita',
        slicesCount: 320,
        externalArchiveReference: 'CENTRO-IMAGEM-DEMO-PROT-00981',
        diagnosticViewerAvailable: false,
      },
      versionNumber: 1,
      status: 'ativo',
      binaryAvailable: false,
      malwareScanStatus: 'nao_executado_demo',
      recordedAt: addDaysToIsoDate(today, -3),
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: seedAttImplantLabelId,
      organizationId,
      clinicId,
      patientId: patients[4].id,
      professionalId: dentistId,
      title: 'Etiqueta de Implante Sintética — Rastreabilidade (Demo)',
      category: 'outro',
      fileCategory: 'etiqueta_implante',
      fileNameDemo: 'etiqueta_implante_lote_demo.png',
      originalFileName: 'etiqueta_implante_lote_demo.png',
      storageKey: `org/${organizationId}/seed-att/${seedAttImplantLabelId}`,
      storageKind: 'indexeddb_demo',
      mimeType: 'image/png',
      sizeBytes: 3180,
      uploadedAt: nowIso,
      uploadedByName: professionals[0].name,
      examDate: today,
      description: 'Imagem sintética de etiqueta de rastreabilidade de lote/implante demonstrativo.',
      anatomicalRegion: 'Elemento 46 (simulado)',
      versionNumber: 1,
      status: 'ativo',
      binaryAvailable: true,
      malwareScanStatus: 'nao_executado_demo',
      recordedAt: today,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: seedAttLabPdfId,
      organizationId,
      clinicId,
      patientId: patients[2].id,
      professionalId: pediatricianId,
      title: 'Resultado Laboratorial Sintético — Hemograma (PDF Demo)',
      category: 'exame_laboratorial',
      fileCategory: 'exame_laboratorial',
      fileNameDemo: 'hemograma_demo_pac0003.pdf',
      originalFileName: 'hemograma_demo_pac0003.pdf',
      storageKey: `org/${organizationId}/seed-att/${seedAttLabPdfId}`,
      storageKind: 'indexeddb_demo',
      mimeType: 'application/pdf',
      sizeBytes: 420,
      uploadedAt: nowIso,
      uploadedByName: professionals[1].name,
      examDate: addDaysToIsoDate(today, -2),
      description: 'Documento PDF sintético demonstrativo de exame laboratorial.',
      versionNumber: 1,
      status: 'ativo',
      binaryAvailable: true,
      malwareScanStatus: 'nao_executado_demo',
      recordedAt: addDaysToIsoDate(today, -2),
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const odontogramRecords: OdontogramRecord[] = [
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      patientId: patients[0].id,
      dentitionMode: 'permanent',
      teeth: ['16'],
      surfaces: ['O', 'M'],
      kind: 'restauracao',
      category: 'condicao',
      description: 'Restauração prévia em face ocluso-mesial íntegra ao exame inicial (dado sintético).',
      professionalId: dentistId,
      recordedAt: `${today}T08:40`,
      status: 'finalized',
      finalizedAt: nowIso,
      isRectification: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      patientId: patients[0].id,
      dentitionMode: 'permanent',
      teeth: ['16'],
      surfaces: ['D'],
      kind: 'carie',
      category: 'condicao',
      description: 'Lesão cariosa incipiente em face distal coexistindo no mesmo elemento (demo).',
      professionalId: dentistId,
      recordedAt: `${today}T08:42`,
      status: 'finalized',
      finalizedAt: nowIso,
      isRectification: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      patientId: patients[0].id,
      dentitionMode: 'permanent',
      teeth: ['16'],
      surfaces: ['D'],
      kind: 'procedimento_planejado',
      category: 'procedimento_planejado',
      description: 'Planejamento de restauração em resina composta vinculado ao plano preventivo.',
      professionalId: dentistId,
      recordedAt: `${today}T08:44`,
      status: 'draft',
      treatmentPlanId: plan1Id,
      treatmentStageId: treatmentPlans[0]?.stages[2]?.id,
      procedureId: procRest?.id,
      procedureNameSnapshot: procRest?.name ?? 'Restauração em Resina Composta',
      isRectification: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      patientId: patients[4].id,
      dentitionMode: 'permanent',
      teeth: ['48'],
      surfaces: ['whole'],
      kind: 'procedimento_planejado',
      category: 'procedimento_planejado',
      description: 'Exodontia programada de terceiro molar inferior direito (dado sintético).',
      professionalId: dentistId,
      recordedAt: `${today}T09:15`,
      status: 'finalized',
      finalizedAt: nowIso,
      treatmentPlanId: plan2Id,
      treatmentStageId: plan2Stage1Id,
      procedureId: procSiso?.id,
      procedureNameSnapshot: procSiso?.name ?? 'Exodontia de Terceiro Molar',
      isRectification: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      patientId: patients[5].id,
      dentitionMode: 'permanent',
      teeth: ['36'],
      surfaces: ['whole'],
      kind: 'ausencia',
      category: 'condicao',
      description: 'Ausência dentária prévia em região posterior mandibular esquerda (demo).',
      professionalId: dentistId,
      recordedAt: `${today}T10:10`,
      status: 'finalized',
      finalizedAt: nowIso,
      isRectification: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const vitalSignsRecords: VitalSignsRecord[] = [
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      patientId: patients[0].id,
      professionalId: dentistId,
      appointmentId: appointments[0]?.id,
      measuredAt: `${today}T08:30`,
      systolicMmHg: 120,
      diastolicMmHg: 78,
      heartRateBpm: 74,
      respiratoryRateIrpm: 16,
      temperatureC: 36.6,
      oxygenSaturationPct: 98,
      weightKg: 64.5,
      heightCm: 166,
      bmiKgM2: 23.4,
      notes: 'Aferição inicial de rotina pré-atendimento odontológico (dado fictício).',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      patientId: patients[1].id,
      professionalId: pediatricianId,
      appointmentId: appointments[2]?.id,
      measuredAt: `${today}T09:05`,
      heartRateBpm: 96,
      respiratoryRateIrpm: 22,
      temperatureC: 36.7,
      oxygenSaturationPct: 99,
      weightKg: 23.4,
      heightCm: 121,
      bmiKgM2: 16.0,
      notes: 'Aferição antropométrica pediátrica de rotina (dado fictício).',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      patientId: patients[20].id,
      professionalId: pediatricianId,
      measuredAt: `${today}T10:20`,
      heartRateBpm: 132,
      respiratoryRateIrpm: 38,
      temperatureC: 36.8,
      oxygenSaturationPct: 98,
      weightKg: 3.6,
      heightCm: 51.5,
      headCircumferenceCm: 36.5,
      bmiKgM2: 13.6,
      notes: 'Aferição neonatal demonstrativa com perímetro cefálico (dado fictício).',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const financialFoundation = createFinancialFoundationSeed(organizationId, clinicId, nowIso, today);
  const receivablesSeed = createReceivablesSeed({
    organizationId,
    clinicId,
    todayIso: today,
    nowIso,
    accounts: financialFoundation.financialAccounts,
    categories: financialFoundation.financialCategories,
    costCenters: financialFoundation.costCenters,
    paymentMethods: financialFoundation.paymentMethods,
    patients,
    professionals,
    procedures,
  });
  const payablesSeed = createPayablesSeed({
    organizationId,
    clinicId,
    todayIso: today,
    nowIso,
    accounts: financialFoundation.financialAccounts,
    categories: financialFoundation.financialCategories,
    costCenters: financialFoundation.costCenters,
    paymentMethods: financialFoundation.paymentMethods,
  });
  const cashFlowSeed = createCashFlowSeed({
    organizationId,
    clinicId,
    todayIso: today,
    nowIso,
    accounts: financialFoundation.financialAccounts,
  });
  const budgetsSeed = createBudgetsSeed({
    organizationId,
    clinicId,
    todayIso: today,
    nowIso,
    patients,
    professionals,
    procedures,
    treatmentPlans,
    categories: financialFoundation.financialCategories,
    costCenters: financialFoundation.costCenters,
    paymentMethods: financialFoundation.paymentMethods,
  });
  const commissionsSeed = createCommissionsSeed({
    organizationId,
    clinicId,
    todayIso: today,
    nowIso,
    professionals,
    procedures,
    patients,
    accounts: financialFoundation.financialAccounts,
    paymentMethods: financialFoundation.paymentMethods,
    categories: financialFoundation.financialCategories,
  });

  const pricingSeed = createPricingSeedData({
    organizationId,
    clinicId,
    clinicName: clinics[0].tradeName,
    todayIso: today,
    nowIso,
    professionals,
    procedures,
    costCenters: financialFoundation.costCenters,
    paymentMethods: financialFoundation.paymentMethods,
  });

  const surgerySeed = createSurgerySeedData({
    organizationId,
    clinicId,
    clinicName: clinics[0].tradeName,
    todayIso: today,
    nowIso,
    patients,
    professionals,
    procedures,
    appointments,
    treatmentPlans,
    budgets: budgetsSeed.budgets,
    careStructureProfiles: pricingSeed.careStructureProfiles,
    clinicalDocuments,
    clinicalAttachments,
    payableTitles: payablesSeed.payableTitles,
  });

  const inventorySeed = createInventorySeedData({
    organizationId,
    clinicId,
    clinicName: clinics[0].tradeName,
    todayIso: today,
    nowIso,
    professionals,
    patients,
    suppliers: payablesSeed.suppliers,
    financialCategories: financialFoundation.financialCategories,
    careStructureProfiles: pricingSeed.careStructureProfiles,
    pricingMaterials: pricingSeed.pricingMaterials,
    procedures,
    surgicalCases: surgerySeed.surgicalCases,
    surgicalMaterialItems: surgerySeed.surgicalMaterialItems,
  });

  const mergedSuppliers = [
    ...payablesSeed.suppliers.map((s) => ({
      ...s,
      ...(inventorySeed.enrichedSupplierPatches[s.id] ?? {}),
    })),
    ...inventorySeed.additionalSuppliers,
  ];

  const mergedPayableTitles = [
    ...payablesSeed.payableTitles,
    ...inventorySeed.additionalPayableTitles,
  ];

  const crmSeed = createCrmSeedData({
    organizationId,
    clinicId,
    todayIso: today,
    nowIso,
    professionals,
    patients,
    appointments,
    budgets: budgetsSeed.budgets,
    procedures,
    careStructureProfiles: pricingSeed.careStructureProfiles,
    payableTitles: mergedPayableTitles,
  });

  const analyticsSeed = createAnalyticsSeedData({
    organizationId,
    clinicId,
    todayIso: today,
    nowIso,
    professionals,
    careStructureProfiles: pricingSeed.careStructureProfiles,
  });

  const organizationSeed = createOrganizationSeedData({
    organizationId,
    clinicId,
    clinicName: clinics[0].tradeName,
    todayIso: today,
    nowIso,
    professionals,
    users,
    appointments,
    procedures,
    costCenters: financialFoundation.costCenters,
    careStructureProfiles: pricingSeed.careStructureProfiles,
  });

  const insuranceSeed = createInsuranceSeedData({
    organizationId,
    clinicId,
    todayIso: today,
    nowIso,
    professionals,
    patients,
    procedures,
    appointments,
    serviceLocations: organizationSeed.serviceLocations,
  });

  // Attach primary unit/room & insurance references to initial demo appointments
  if (appointments[0] && organizationSeed.serviceLocations[0]) {
    appointments[0].serviceLocationId = organizationSeed.serviceLocations[0].id;
    appointments[0].roomId = organizationSeed.careRooms[0]?.id;
    appointments[0].billingType = 'convenio';
    appointments[0].patientInsuranceId = insuranceSeed.patientInsurances[0]?.id;
    appointments[0].authorizationRequestId = insuranceSeed.authorizationRequests[0]?.id;
  }
  if (appointments[1] && organizationSeed.serviceLocations[0]) {
    appointments[1].serviceLocationId = organizationSeed.serviceLocations[0].id;
    appointments[1].roomId = organizationSeed.careRooms[1]?.id;
    appointments[1].billingType = 'particular';
  }
  if (appointments[2]) {
    appointments[2].billingType = 'misto';
    appointments[2].patientInsuranceId = insuranceSeed.patientInsurances[2]?.id;
  }

  return {
    schemaVersion: DATA_SCHEMA_VERSION,
    appVersion: APP_VERSION,
    selectedOrganizationId: organizationId,
    selectedClinicId: clinicId,
    organizations,
    clinics,
    users,
    professionals,
    patients,
    appointments,
    medicalHistories,
    clinicalNotes,
    professionalAvailabilities,
    scheduleBlocks,
    waitlistEntries,
    procedures,
    treatmentPlans,
    clinicalTemplates,
    clinicalFormRecords,
    patientClinicalAlerts,
    clinicalDocuments,
    clinicalAttachments,
    odontogramRecords,
    vitalSignsRecords,
    financialAccounts: financialFoundation.financialAccounts,
    financialCategories: financialFoundation.financialCategories,
    costCenters: financialFoundation.costCenters,
    paymentMethods: financialFoundation.paymentMethods,
    receivableTitles: [
      ...receivablesSeed.receivableTitles,
      ...budgetsSeed.linkedReceivableTitles,
    ],
    receivableInstallments: [
      ...receivablesSeed.receivableInstallments,
      ...budgetsSeed.linkedReceivableInstallments,
    ],
    receiptRecords: receivablesSeed.receiptRecords,
    cardSettlements: receivablesSeed.cardSettlements,
    suppliers: mergedSuppliers,
    payableTitles: mergedPayableTitles,
    paymentRecords: payablesSeed.paymentRecords,
    recurringExpenseTemplates: payablesSeed.recurringExpenseTemplates,
    financialMovements: [
      ...receivablesSeed.financialMovements,
      ...payablesSeed.financialMovements,
      ...cashFlowSeed.financialMovements,
      ...commissionsSeed.financialMovements,
    ],
    accountTransfers: cashFlowSeed.accountTransfers,
    financialReversals: [],
    budgets: budgetsSeed.budgets,
    commissionRules: commissionsSeed.commissionRules,
    commissionEntries: commissionsSeed.commissionEntries,
    professionalPayouts: commissionsSeed.professionalPayouts,
    careStructureProfiles: pricingSeed.careStructureProfiles,
    pricingCostItems: pricingSeed.pricingCostItems,
    productiveCapacityConfigs: pricingSeed.productiveCapacityConfigs,
    pricingMaterials: pricingSeed.pricingMaterials,
    procedureTechnicalSheets: pricingSeed.procedureTechnicalSheets,
    pricingSnapshots: pricingSeed.pricingSnapshots,
    pricingSimulationScenarios: pricingSeed.pricingSimulationScenarios,
    pricingSettings: pricingSeed.pricingSettings,
    surgicalCases: surgerySeed.surgicalCases,
    surgicalOperativeRecords: surgerySeed.surgicalOperativeRecords,
    surgicalMaterialItems: surgerySeed.surgicalMaterialItems,
    postOpFollowUpPlans: surgerySeed.postOpFollowUpPlans,
    postOpEvolutions: surgerySeed.postOpEvolutions,
    postOpComplications: surgerySeed.postOpComplications,
    postOpContacts: surgerySeed.postOpContacts,
    surgicalProtocolTemplates: surgerySeed.surgicalProtocolTemplates,
    inventoryProducts: inventorySeed.inventoryProducts,
    inventoryProductVariants: inventorySeed.inventoryProductVariants,
    productSupplierLinks: inventorySeed.productSupplierLinks,
    inventoryLocations: inventorySeed.inventoryLocations,
    inventoryLots: inventorySeed.inventoryLots,
    inventorySerialItems: inventorySeed.inventorySerialItems,
    inventoryMovements: inventorySeed.inventoryMovements,
    inventoryReservations: inventorySeed.inventoryReservations,
    inventoryConsumptionPendings: inventorySeed.inventoryConsumptionPendings,
    purchaseRequisitions: inventorySeed.purchaseRequisitions,
    purchaseQuotes: inventorySeed.purchaseQuotes,
    purchaseOrders: inventorySeed.purchaseOrders,
    purchaseReceipts: inventorySeed.purchaseReceipts,
    inventoryCounts: inventorySeed.inventoryCounts,
    inventorySettings: inventorySeed.inventorySettings,
    crmAcquisitionChannels: crmSeed.crmAcquisitionChannels,
    crmLeads: crmSeed.crmLeads,
    crmPipelineStages: crmSeed.crmPipelineStages,
    crmOpportunities: crmSeed.crmOpportunities,
    crmContactLogs: crmSeed.crmContactLogs,
    crmTasks: crmSeed.crmTasks,
    crmMessageTemplates: crmSeed.crmMessageTemplates,
    crmCampaigns: crmSeed.crmCampaigns,
    crmCampaignInvestments: crmSeed.crmCampaignInvestments,
    crmPatientContactPreferences: crmSeed.crmPatientContactPreferences,
    crmSettings: crmSeed.crmSettings,
    executiveDashboardPrefs: analyticsSeed.executiveDashboardPrefs,
    managerialGoals: analyticsSeed.managerialGoals,
    alertStates: analyticsSeed.alertStates,
    favoriteReportIds: analyticsSeed.favoriteReportIds,
    organizationProfiles: organizationSeed.organizationProfiles,
    departments: organizationSeed.departments,
    serviceLocations: organizationSeed.serviceLocations,
    careRooms: organizationSeed.careRooms,
    sharedResources: organizationSeed.sharedResources,
    resourceReservations: organizationSeed.resourceReservations,
    travelBufferRules: organizationSeed.travelBufferRules,
    professionalScheduleVersions: organizationSeed.professionalScheduleVersions,
    absenceRecords: organizationSeed.absenceRecords,
    professionalExtendedProfiles: organizationSeed.professionalExtendedProfiles,
    professionalOrgLinks: organizationSeed.professionalOrgLinks,
    employeeProfiles: organizationSeed.employeeProfiles,
    organizationTeams: organizationSeed.organizationTeams,
    accessInvitations: organizationSeed.accessInvitations,
    remunerationConditions: organizationSeed.remunerationConditions,
    locationRentalAgreements: organizationSeed.locationRentalAgreements,
    feeCalculationRecords: organizationSeed.feeCalculationRecords,
    internalTasks: organizationSeed.internalTasks,
    recurringTaskTemplates: organizationSeed.recurringTaskTemplates,
    internalAnnouncements: organizationSeed.internalAnnouncements,
    userWorkspacePreferences: organizationSeed.userWorkspacePreferences,
    insuranceOperators: insuranceSeed.insuranceOperators,
    insurancePlans: insuranceSeed.insurancePlans,
    insuranceProviderContracts: insuranceSeed.insuranceProviderContracts,
    terminologyEntries: insuranceSeed.terminologyEntries,
    procedureTerminologyMappings: insuranceSeed.procedureTerminologyMappings,
    contractualPriceEntries: insuranceSeed.contractualPriceEntries,
    patientInsurances: insuranceSeed.patientInsurances,
    eligibilityVerifications: insuranceSeed.eligibilityVerifications,
    authorizationRequests: insuranceSeed.authorizationRequests,
    insuranceGuides: insuranceSeed.insuranceGuides,
    billingBatches: insuranceSeed.billingBatches,
    glosaRecords: insuranceSeed.glosaRecords,
    glosaAppeals: insuranceSeed.glosaAppeals,
    insuranceReconciliations: insuranceSeed.insuranceReconciliations,
    insuranceSettings: insuranceSeed.insuranceSettings,
    documentTemplates: createDocumentTemplatesSeed({
      organizationId,
      clinicId,
      createdAt: nowIso,
    }),
    documentRevocations: [],
    signatureRequests: clinicalDocuments[0]
      ? ([
          {
            id: generateUuid(),
            organizationId,
            clinicId,
            documentId: clinicalDocuments[0].id,
            documentTitleSnapshot: clinicalDocuments[0].title,
            documentCategorySnapshot: clinicalDocuments[0].category ?? 'clinical_document',
            documentVersionNumber: clinicalDocuments[0].versionNumber ?? 1,
            patientId: clinicalDocuments[0].patientId,
            contentHashSha256:
              'demo-seed-sha256-000000000000000000000000000000000000000000000001',
            mechanismCategory: 'eletronica_simples_demo',
            verificationLevel: 'demonstrativa_simulada',
            signingOrderMode: 'sequencial',
            signatories: [
              {
                id: generateUuid(),
                role: 'profissional',
                name: professionals[1].name,
                contactDemo: professionals[1].email,
                required: true,
                signingOrder: 1,
                status: 'concluida_demo',
                verificationLevel: 'demonstrativa_simulada',
                actedAt: nowIso,
                demonstrativeNote: 'Registro demonstrativo inicial (sem validade jurídica).',
              },
              {
                id: generateUuid(),
                role: 'responsavel_legal',
                name: patients[2].guardianName || 'Responsável Legal Demo 003',
                contactDemo: patients[2].guardianContact || 'responsavel003@example.com',
                required: true,
                signingOrder: 2,
                status: 'pendente',
                verificationLevel: 'demonstrativa_simulada',
              },
            ],
            expiresAt: addDaysToIsoDate(today, 14),
            status: 'pendente',
            requestedByName: professionals[1].name,
            requestedAt: nowIso,
            demoDisclaimer: DEMO_SIGNATURE_DISCLAIMER,
            createdAt: nowIso,
            updatedAt: nowIso,
          },
        ] as SignatureRequestRecord[])
      : [],
    documentShareRecords: clinicalDocuments[0]
      ? ([
          {
            id: generateUuid(),
            organizationId,
            clinicId,
            patientId: clinicalDocuments[0].patientId,
            documentId: clinicalDocuments[0].id,
            documentVersionNumber: clinicalDocuments[0].versionNumber ?? 1,
            resourceTitleSnapshot: clinicalDocuments[0].title,
            recipientKind: 'responsavel_legal_autorizado',
            recipientName: patients[2].guardianName || 'Responsável Legal Demo 003',
            recipientReferenceDemo: 'responsavel003@example.com',
            purpose: 'Entrega demonstrativa de relatório pediátrico específico ao responsável legal.',
            authorizedScope: 'visualizacao_documento_especifico',
            hasPublicPermanentUrl: false,
            availableForFuturePatientPortal: false,
            expiresAt: addDaysToIsoDate(today, 30),
            status: 'ativo',
            createdByName: professionals[1].name,
            revocationHistory: [],
            createdAt: nowIso,
            updatedAt: nowIso,
          },
        ] as DocumentShareRecord[])
      : [],
    documentAuditEvents: [
      {
        id: generateUuid(),
        organizationId,
        clinicId,
        occurredAt: nowIso,
        actorName: professionals[0].name,
        actorRole: 'health_professional',
        action: 'anexo_enviado',
        resourceType: 'clinical_attachment',
        resourceId: seedAttBeforeId,
        patientId: patients[0].id,
        outcome: 'allowed',
        technicalSummary:
          'Anexo fotográfico sintético inicial registrado na base demonstrativa (sem dados clínicos sensíveis no log).',
      },
      {
        id: generateUuid(),
        organizationId,
        clinicId,
        occurredAt: nowIso,
        actorName: professionals[1].name,
        actorRole: 'health_professional',
        action: 'assinatura_solicitada',
        resourceType: 'signature_request',
        resourceId: clinicalDocuments[0]?.id ?? organizationId,
        patientId: clinicalDocuments[0]?.patientId,
        outcome: 'allowed',
        technicalSummary:
          'Solicitação demonstrativa inicial de assinatura criada (sem validade jurídica).',
      },
    ] as DocumentAuditEvent[],
    documentControlSettings: createDefaultDocumentControlSettings(nowIso),
  };
}
