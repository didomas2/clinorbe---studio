import { addDaysToIsoDate } from '@/src/lib/date';
import { generateUuid } from '@/src/lib/uuid';
import type {
  Appointment,
  AuthorizationRequest,
  BillingBatch,
  ContractualPriceEntry,
  EligibilityVerification,
  EntityId,
  GlosaAppeal,
  GlosaRecord,
  InsuranceGuide,
  InsuranceModuleSettings,
  InsuranceOperator,
  InsurancePlan,
  InsuranceProviderContract,
  InsuranceReconciliationRecord,
  Patient,
  PatientInsurance,
  ProcedureCatalogItem,
  ProcedureTerminologyMapping,
  Professional,
  ServiceLocation,
  TerminologyEntry,
} from '@/src/types/models';

export const OFFICIAL_ANS_TISS_URL =
  'https://www.gov.br/ans/pt-br/assuntos/prestadores/padrao-para-troca-de-informacao-de-saude-suplementar-2013-tiss/';

export function createDefaultInsuranceSettings(
  organizationId: EntityId,
  nowIso: string
): InsuranceModuleSettings {
  return {
    organizationId,
    tissReferenceUrl: OFFICIAL_ANS_TISS_URL,
    tissOfficialComplianceClaimed: false,
    xmlOfficialTransmissionEnabled: false,
    defaultEligibilityAlertDays: 7,
    defaultAuthorizationAlertDays: 5,
    defaultAppealAlertDays: 10,
    tissComponentVersions: [
      {
        component: 'organizacional',
        label: 'Componente Organizacional',
        versionLabel: 'Preparação estrutural (não homologado)',
        referenceSource: OFFICIAL_ANS_TISS_URL,
        officialVerified: false,
        notes: 'Referência regulatória para futuras diretrizes operacionais TISS.',
      },
      {
        component: 'conteudo_estrutura',
        label: 'Componente de Conteúdo e Estrutura',
        versionLabel: 'Preparação estrutural (sem XSD embarcado)',
        referenceSource: OFFICIAL_ANS_TISS_URL,
        officialVerified: false,
        notes: 'Mapeamentos internos de guias preparados; exige XSD oficial da ANS para validação formal.',
      },
      {
        component: 'representacao_conceitos',
        label: 'Representação de Conceitos em Saúde (TUSS)',
        versionLabel: 'Catálogo demonstrativo sintético v0.1',
        referenceSource: OFFICIAL_ANS_TISS_URL,
        officialVerified: false,
        notes: 'Exemplos sintéticos claramente identificados; não substitui tabelas oficiais TUSS.',
      },
      {
        component: 'seguranca_privacidade',
        label: 'Componente de Segurança e Privacidade',
        versionLabel: 'Ambiente demonstrativo local (não produção)',
        referenceSource: OFFICIAL_ANS_TISS_URL,
        officialVerified: false,
        notes: 'Sem assinatura digital ICP-Brasil, criptografia regulatória ou homologação LGPD/SBIS.',
      },
      {
        component: 'comunicacao',
        label: 'Componente de Comunicação',
        versionLabel: 'Transmissão oficial desabilitada',
        referenceSource: OFFICIAL_ANS_TISS_URL,
        officialVerified: false,
        notes: 'Envios e retornos são registrados manualmente; sem integração webservice com operadoras.',
      },
    ],
    updatedAt: nowIso,
  };
}

export interface InsuranceSeedBundle {
  insuranceOperators: InsuranceOperator[];
  insurancePlans: InsurancePlan[];
  insuranceProviderContracts: InsuranceProviderContract[];
  terminologyEntries: TerminologyEntry[];
  procedureTerminologyMappings: ProcedureTerminologyMapping[];
  contractualPriceEntries: ContractualPriceEntry[];
  patientInsurances: PatientInsurance[];
  eligibilityVerifications: EligibilityVerification[];
  authorizationRequests: AuthorizationRequest[];
  insuranceGuides: InsuranceGuide[];
  billingBatches: BillingBatch[];
  glosaRecords: GlosaRecord[];
  glosaAppeals: GlosaAppeal[];
  insuranceReconciliations: InsuranceReconciliationRecord[];
  insuranceSettings: InsuranceModuleSettings;
}

export function createInsuranceSeedData(params: {
  organizationId: EntityId;
  clinicId: EntityId;
  todayIso: string;
  nowIso: string;
  professionals: readonly Professional[];
  patients: readonly Patient[];
  procedures: readonly ProcedureCatalogItem[];
  appointments: readonly Appointment[];
  serviceLocations?: readonly ServiceLocation[];
}): InsuranceSeedBundle {
  const { organizationId, clinicId, todayIso, nowIso, professionals, patients, procedures, appointments } =
    params;

  const dentist = professionals[0];
  const pediatrician = professionals[1] ?? professionals[0];
  const primaryLocation = params.serviceLocations?.[0];

  const p0 = patients[0];
  const p1 = patients[1] ?? patients[0];
  const p2 = patients[2] ?? patients[0];

  const procConsult = procedures[0];
  const procDental = procedures[1] ?? procedures[0];
  const procSurgery = procedures[2] ?? procedures[0];

  const opMistaId = generateUuid();
  const opOdontoId = generateUuid();
  const opMedicaId = generateUuid();

  const insuranceOperators: InsuranceOperator[] = [
    {
      id: opMistaId,
      organizationId,
      tradeName: 'Operadora Demo Saúde Integral',
      legalName: 'Operadora Demo Saúde Integral S.A. (Fictícia)',
      ansRegistrationNumber: '000001-DEMO',
      ansRegistrationVerified: false,
      cnpj: '00.000.001/0001-00',
      category: 'mista',
      administrativeContact: 'credenciamento@operadora-demo-integral.example.com',
      billingContact: 'faturamento@operadora-demo-integral.example.com · (82) 0000-1101',
      portalUrl: 'https://portal-demo-integral.example.com',
      commercialConditions: 'Faturamento mensal até o dia 05; pagamento previsto em 30 dias após protocolo.',
      paymentTermDays: 30,
      billingCycleDescription: 'Mensal (fechamento dia 28, apresentação até dia 05)',
      submissionDeadlineDays: 60,
      contractReferences: 'CTR-DEMO-2026-001 (fictício)',
      status: 'ativa',
      notes: 'Operadora fictícia para demonstração de fluxos médicos e odontológicos.',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: opOdontoId,
      organizationId,
      tradeName: 'OdontoDemo Planos',
      legalName: 'OdontoDemo Planos Odontológicos Ltda. (Fictícia)',
      ansRegistrationNumber: '000002-DEMO',
      ansRegistrationVerified: false,
      cnpj: '00.000.002/0001-00',
      category: 'odontologica',
      administrativeContact: 'rede@odontodemo.example.com',
      billingContact: 'contas@odontodemo.example.com · (82) 0000-1102',
      portalUrl: 'https://portal-odontodemo.example.com',
      commercialConditions: 'Autorização prévia obrigatória para procedimentos cirúrgicos e próteses.',
      paymentTermDays: 25,
      billingCycleDescription: 'Quinzenal (dias 10 e 25)',
      submissionDeadlineDays: 45,
      contractReferences: 'CTR-ODONTO-DEMO-2026 (fictício)',
      status: 'ativa',
      notes: 'Operadora odontológica sintética para validação de guias odontológicas e FDI.',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: opMedicaId,
      organizationId,
      tradeName: 'MedDemo Assistência',
      legalName: 'MedDemo Assistência Médica S.A. (Fictícia)',
      ansRegistrationNumber: '000003-DEMO',
      ansRegistrationVerified: false,
      cnpj: '00.000.003/0001-00',
      category: 'medica',
      administrativeContact: 'relacionamento@meddemo.example.com',
      billingContact: 'faturamento@meddemo.example.com · (82) 0000-1103',
      portalUrl: 'https://portal-meddemo.example.com',
      commercialConditions: 'Consultas ambulatoriais com coparticipação fixa contratual.',
      paymentTermDays: 45,
      billingCycleDescription: 'Mensal (envio até dia 10)',
      submissionDeadlineDays: 90,
      contractReferences: 'CTR-MED-DEMO-2026 (fictício)',
      status: 'ativa',
      notes: 'Operadora médica sintética para consultas pediátricas e ambulatoriais.',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const planIntegralExecId = generateUuid();
  const planIntegralCopartId = generateUuid();
  const planOdontoPlusId = generateUuid();
  const planMedPediatriaId = generateUuid();

  const insurancePlans: InsurancePlan[] = [
    {
      id: planIntegralExecId,
      organizationId,
      operatorId: opMistaId,
      name: 'Plano Demo Integral Executivo',
      category: 'mista',
      reportedCoverage: 'Ambulatorial, odontológico básico e cirúrgico conforme contrato informado.',
      contractualConditions: 'Autorização prévia exigida para procedimentos cirúrgicos.',
      requiresAuthorization: true,
      hasCopayment: false,
      priceTableName: 'Tabela Contratual Demo Integral 2026',
      effectiveFrom: '2026-01-01',
      status: 'ativo',
      notes: 'Cobertura registrada manualmente; sempre confirmar elegibilidade e autorização.',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: planIntegralCopartId,
      organizationId,
      operatorId: opMistaId,
      name: 'Plano Demo Integral Coparticipativo',
      category: 'mista',
      reportedCoverage: 'Ambulatorial com coparticipação de 20% informada pelo beneficiário.',
      contractualConditions: 'Coparticipação cobrada separadamente com fundamento contratual registrado.',
      requiresAuthorization: true,
      hasCopayment: true,
      defaultCopaymentPercentBp: 2000,
      priceTableName: 'Tabela Contratual Demo Integral 2026',
      effectiveFrom: '2026-01-01',
      status: 'ativo',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: planOdontoPlusId,
      organizationId,
      operatorId: opOdontoId,
      name: 'Plano OdontoDemo Plus',
      category: 'odontologica',
      reportedCoverage: 'Preventivo, restaurador e cirurgias ambulatoriais selecionadas (informado).',
      contractualConditions: 'Exige identificação de dente/região FDI e senha prévia para cirurgias.',
      requiresAuthorization: true,
      hasCopayment: false,
      priceTableName: 'Tabela OdontoDemo 2026',
      effectiveFrom: '2026-01-01',
      status: 'ativo',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: planMedPediatriaId,
      organizationId,
      operatorId: opMedicaId,
      name: 'Plano MedDemo Família',
      category: 'medica',
      reportedCoverage: 'Consultas ambulatoriais e acompanhamento pediátrico conforme contrato.',
      contractualConditions: 'Consultas sem senha prévia; coparticipação fixa demonstrativa de R$ 50,00.',
      requiresAuthorization: false,
      hasCopayment: true,
      defaultCopaymentFixedCents: 5000,
      priceTableName: 'Tabela MedDemo 2026',
      effectiveFrom: '2026-01-01',
      status: 'ativo',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const contractClinicMistaId = generateUuid();
  const contractOdontoProfId = generateUuid();
  const contractMedClinicId = generateUuid();

  const insuranceProviderContracts: InsuranceProviderContract[] = [
    {
      id: contractClinicMistaId,
      organizationId,
      operatorId: opMistaId,
      holderKind: 'clinica',
      clinicId,
      serviceLocationId: primaryLocation?.id,
      providerCodeAtOperator: 'PREST-DEMO-00101',
      commercialRules: 'Reajuste anual negociado; retenção contratual demonstrativa conforme NF.',
      effectiveFrom: '2026-01-01',
      status: 'vigente',
      versionNumber: 1,
      history: [
        {
          versionNumber: 1,
          changedAt: nowIso,
          changedByName: 'Admin Demo',
          summary: 'Cadastro inicial de credenciamento demonstrativo.',
          effectiveFrom: '2026-01-01',
          commercialRulesSummary: 'Tabela Demo Integral 2026 — prazo 30 dias.',
        },
      ],
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: contractOdontoProfId,
      organizationId,
      operatorId: opOdontoId,
      holderKind: 'profissional_autonomo',
      professionalId: dentist?.id,
      providerCodeAtOperator: 'PREST-ODONTO-9001',
      commercialRules: 'Credenciamento direto do cirurgião-dentista com envio quinzenal.',
      effectiveFrom: '2026-01-01',
      status: 'vigente',
      versionNumber: 1,
      history: [
        {
          versionNumber: 1,
          changedAt: nowIso,
          changedByName: 'Admin Demo',
          summary: 'Credenciamento demonstrativo pessoa física/profissional.',
          effectiveFrom: '2026-01-01',
          commercialRulesSummary: 'Tabela OdontoDemo 2026 — prazo 25 dias.',
        },
      ],
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: contractMedClinicId,
      organizationId,
      operatorId: opMedicaId,
      holderKind: 'organizacao',
      clinicId,
      providerCodeAtOperator: 'PREST-MED-4002',
      commercialRules: 'Consultas médicas ambulatoriais; ciclo mensal até dia 10.',
      effectiveFrom: '2026-01-01',
      status: 'vigente',
      versionNumber: 1,
      history: [
        {
          versionNumber: 1,
          changedAt: nowIso,
          changedByName: 'Admin Demo',
          summary: 'Contrato organizacional demonstrativo inicial.',
          effectiveFrom: '2026-01-01',
          commercialRulesSummary: 'Tabela MedDemo 2026 — prazo 45 dias.',
        },
      ],
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  // Terminologias sintéticas claramente identificadas (não inventar códigos oficiais como verificados)
  const termConsultId = generateUuid();
  const termOdontoId = generateUuid();
  const termSurgeryId = generateUuid();
  const termMatId = generateUuid();

  const terminologyEntries: TerminologyEntry[] = [
    {
      id: termConsultId,
      organizationId,
      code: 'DEMO-TUSS-0001',
      description: 'Consulta em consultório (exemplo sintético não oficial)',
      sourceTable: 'TABELA_PROPRIA_DEMO',
      tableVersion: 'DEMO-2026.1',
      effectiveFrom: '2026-01-01',
      sourceReference: 'Exemplo sintético local — substituir por código oficial TUSS/ANS verificado',
      verificationStatus: 'exemplo_sintetico_nao_oficial',
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: termOdontoId,
      organizationId,
      code: 'DEMO-TUSS-0002',
      description: 'Procedimento odontológico restaurador/avaliação (exemplo sintético não oficial)',
      sourceTable: 'TABELA_PROPRIA_DEMO',
      tableVersion: 'DEMO-2026.1',
      effectiveFrom: '2026-01-01',
      sourceReference: 'Exemplo sintético local — substituir por código oficial TUSS/ANS verificado',
      verificationStatus: 'exemplo_sintetico_nao_oficial',
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: termSurgeryId,
      organizationId,
      code: 'DEMO-TUSS-0003',
      description: 'Procedimento cirúrgico ambulatorial (exemplo sintético não oficial)',
      sourceTable: 'TABELA_PROPRIA_DEMO',
      tableVersion: 'DEMO-2026.1',
      effectiveFrom: '2026-01-01',
      sourceReference: 'Exemplo sintético local — substituir por código oficial TUSS/ANS verificado',
      verificationStatus: 'exemplo_sintetico_nao_oficial',
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: termMatId,
      organizationId,
      code: 'DEMO-MAT-0001',
      description: 'Material/biomaterial cirúrgico demonstrativo (exemplo sintético não oficial)',
      sourceTable: 'TUSS_19_MATERIAIS',
      tableVersion: 'DEMO-2026.1',
      effectiveFrom: '2026-01-01',
      sourceReference: 'Exemplo sintético local — sem vínculo oficial ANS',
      verificationStatus: 'exemplo_sintetico_nao_oficial',
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const procedureTerminologyMappings: ProcedureTerminologyMapping[] = [];
  if (procConsult) {
    procedureTerminologyMappings.push({
      id: generateUuid(),
      organizationId,
      procedureId: procConsult.id,
      terminologyEntryId: termConsultId,
      codeSnapshot: 'DEMO-TUSS-0001',
      descriptionSnapshot: terminologyEntries[0].description,
      sourceTableSnapshot: 'TABELA_PROPRIA_DEMO',
      tableVersionSnapshot: 'DEMO-2026.1',
      verificationStatusSnapshot: 'exemplo_sintetico_nao_oficial',
      effectiveFrom: '2026-01-01',
      active: true,
      notes: 'Mapeamento demonstrativo inicial.',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }
  if (procDental && procDental.id !== procConsult?.id) {
    procedureTerminologyMappings.push({
      id: generateUuid(),
      organizationId,
      procedureId: procDental.id,
      terminologyEntryId: termOdontoId,
      codeSnapshot: 'DEMO-TUSS-0002',
      descriptionSnapshot: terminologyEntries[1].description,
      sourceTableSnapshot: 'TABELA_PROPRIA_DEMO',
      tableVersionSnapshot: 'DEMO-2026.1',
      verificationStatusSnapshot: 'exemplo_sintetico_nao_oficial',
      effectiveFrom: '2026-01-01',
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }
  if (procSurgery && procSurgery.id !== procDental?.id && procSurgery.id !== procConsult?.id) {
    procedureTerminologyMappings.push({
      id: generateUuid(),
      organizationId,
      procedureId: procSurgery.id,
      terminologyEntryId: termSurgeryId,
      codeSnapshot: 'DEMO-TUSS-0003',
      descriptionSnapshot: terminologyEntries[2].description,
      sourceTableSnapshot: 'TABELA_PROPRIA_DEMO',
      tableVersionSnapshot: 'DEMO-2026.1',
      verificationStatusSnapshot: 'exemplo_sintetico_nao_oficial',
      effectiveFrom: '2026-01-01',
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  const priceConsultMistaId = generateUuid();
  const priceOdontoId = generateUuid();
  const priceSurgeryMistaId = generateUuid();
  const priceMedPedId = generateUuid();

  const contractualPriceEntries: ContractualPriceEntry[] = [];
  if (procConsult) {
    contractualPriceEntries.push(
      {
        id: priceConsultMistaId,
        organizationId,
        operatorId: opMistaId,
        planId: planIntegralCopartId,
        procedureId: procConsult.id,
        terminologyEntryId: termConsultId,
        unitValueCents: 50000,
        operatorShareCents: 40000,
        patientCopaymentCents: 10000,
        maxQuantityPerGuide: 1,
        requiresAuthorization: false,
        effectiveFrom: '2026-01-01',
        versionNumber: 1,
        active: true,
        notes: 'Valor negociado demonstrativo com coparticipação de R$ 100,00.',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: priceMedPedId,
        organizationId,
        operatorId: opMedicaId,
        planId: planMedPediatriaId,
        procedureId: procConsult.id,
        terminologyEntryId: termConsultId,
        professionalId: pediatrician?.id,
        unitValueCents: 25000,
        operatorShareCents: 20000,
        patientCopaymentCents: 5000,
        maxQuantityPerGuide: 1,
        requiresAuthorization: false,
        effectiveFrom: '2026-01-01',
        versionNumber: 1,
        active: true,
        notes: 'Consulta pediátrica contratual MedDemo.',
        createdAt: nowIso,
        updatedAt: nowIso,
      }
    );
  }
  if (procDental) {
    contractualPriceEntries.push({
      id: priceOdontoId,
      organizationId,
      operatorId: opOdontoId,
      planId: planOdontoPlusId,
      procedureId: procDental.id,
      terminologyEntryId: termOdontoId,
      professionalId: dentist?.id,
      unitValueCents: 30000,
      operatorShareCents: 30000,
      patientCopaymentCents: 0,
      maxQuantityPerGuide: 4,
      requiresAuthorization: true,
      effectiveFrom: '2026-01-01',
      versionNumber: 1,
      active: true,
      notes: 'Procedimento odontológico por elemento dentário.',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }
  if (procSurgery) {
    contractualPriceEntries.push({
      id: priceSurgeryMistaId,
      organizationId,
      operatorId: opMistaId,
      planId: planIntegralExecId,
      procedureId: procSurgery.id,
      terminologyEntryId: termSurgeryId,
      unitValueCents: 100000,
      operatorShareCents: 100000,
      patientCopaymentCents: 0,
      maxQuantityPerGuide: 1,
      requiresAuthorization: true,
      effectiveFrom: '2026-01-01',
      versionNumber: 1,
      active: true,
      notes: 'Procedimento cirúrgico ambulatorial com exigência de senha prévia.',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  // Beneficiários (inclui múltiplos convênios para Paciente 001 + paciente pediátrico)
  const patIns1PrimaryId = generateUuid();
  const patIns1SecondaryId = generateUuid();
  const patIns2PedId = generateUuid();
  const patIns3Id = generateUuid();

  const patientInsurances: PatientInsurance[] = [];
  if (p0) {
    patientInsurances.push(
      {
        id: patIns1PrimaryId,
        organizationId,
        patientId: p0.id,
        operatorId: opMistaId,
        planId: planIntegralExecId,
        beneficiaryNumber: 'BEN-DEMO-000101',
        cardNumber: '0001 9900 0001 0101',
        cardExpirationDate: addDaysToIsoDate(todayIso, 365),
        holderName: p0.fullName,
        holderRelationship: 'titular',
        effectiveFrom: '2025-06-01',
        isPrimary: true,
        status: 'ativo',
        notes: 'Convênio principal demonstrativo.',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: patIns1SecondaryId,
        organizationId,
        patientId: p0.id,
        operatorId: opOdontoId,
        planId: planOdontoPlusId,
        beneficiaryNumber: 'BEN-ODONTO-000102',
        cardNumber: '0002 8800 0001 0202',
        cardExpirationDate: addDaysToIsoDate(todayIso, 180),
        holderName: p0.fullName,
        holderRelationship: 'titular',
        effectiveFrom: '2025-09-01',
        isPrimary: false,
        status: 'ativo',
        notes: 'Segundo convênio odontológico do mesmo paciente.',
        createdAt: nowIso,
        updatedAt: nowIso,
      }
    );
  }
  if (p1 && p1.id !== p0?.id) {
    patientInsurances.push({
      id: patIns2PedId,
      organizationId,
      patientId: p1.id,
      operatorId: opMedicaId,
      planId: planMedPediatriaId,
      beneficiaryNumber: 'BEN-MED-000201',
      cardNumber: '0003 7700 0002 0101',
      cardExpirationDate: addDaysToIsoDate(todayIso, 240),
      holderName: p1.guardianName || 'Responsável Demo 002',
      holderRelationship: 'dependente',
      legalGuardianName: p1.guardianName || 'Responsável Demo 002',
      legalGuardianContact: p1.guardianContact || '(82) 90000-0202',
      effectiveFrom: '2025-01-15',
      isPrimary: true,
      status: 'ativo',
      notes: 'Paciente pediátrico dependente do responsável legal.',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }
  if (p2 && p2.id !== p0?.id && p2.id !== p1?.id) {
    patientInsurances.push({
      id: patIns3Id,
      organizationId,
      patientId: p2.id,
      operatorId: opMistaId,
      planId: planIntegralCopartId,
      beneficiaryNumber: 'BEN-DEMO-000301',
      cardNumber: '0001 9900 0003 0101',
      cardExpirationDate: addDaysToIsoDate(todayIso, 120),
      holderName: p2.fullName,
      holderRelationship: 'titular',
      effectiveFrom: '2025-03-01',
      isPrimary: true,
      status: 'ativo',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  const eligibilityVerifications: EligibilityVerification[] = [];
  if (p0) {
    eligibilityVerifications.push(
      {
        id: generateUuid(),
        organizationId,
        patientId: p0.id,
        patientInsuranceId: patIns1PrimaryId,
        operatorId: opMistaId,
        planId: planIntegralExecId,
        verifiedAt: todayIso,
        source: 'portal_operadora',
        responsibleName: 'Recepção Demo',
        protocolNumber: 'ELIG-DEMO-2026-001',
        result: 'elegivel_conforme_resposta',
        validUntil: addDaysToIsoDate(todayIso, 15),
        notes: 'Verificação manual registrada no portal fictício. Não garante autorização ou pagamento.',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: generateUuid(),
        organizationId,
        patientId: p0.id,
        patientInsuranceId: patIns1SecondaryId,
        operatorId: opOdontoId,
        planId: planOdontoPlusId,
        verifiedAt: addDaysToIsoDate(todayIso, -40),
        source: 'telefone',
        responsibleName: 'Recepção Demo',
        protocolNumber: 'ELIG-ODONTO-EXPIRED',
        result: 'expirada',
        validUntil: addDaysToIsoDate(todayIso, -10),
        notes: 'Elegibilidade expirada; exige nova conferência manual antes do faturamento.',
        createdAt: nowIso,
        updatedAt: nowIso,
      }
    );
  }
  if (p1 && p1.id !== p0?.id) {
    eligibilityVerifications.push({
      id: generateUuid(),
      organizationId,
      patientId: p1.id,
      patientInsuranceId: patIns2PedId,
      operatorId: opMedicaId,
      planId: planMedPediatriaId,
      verifiedAt: todayIso,
      source: 'manual_recepcao',
      responsibleName: 'Recepção Demo',
      protocolNumber: 'ELIG-MED-2026-002',
      result: 'elegivel_conforme_resposta',
      validUntil: addDaysToIsoDate(todayIso, 30),
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  // Autorizações
  const authAuthorizedId = generateUuid();
  const authPartialId = generateUuid();
  const authItemSurgId = generateUuid();
  const authItemOdonto1Id = generateUuid();
  const authItemOdonto2Id = generateUuid();

  const authorizationRequests: AuthorizationRequest[] = [];
  if (p0 && dentist && procSurgery) {
    authorizationRequests.push({
      id: authAuthorizedId,
      organizationId,
      clinicId,
      patientId: p0.id,
      patientInsuranceId: patIns1PrimaryId,
      operatorId: opMistaId,
      planId: planIntegralExecId,
      professionalId: dentist.id,
      requestedAt: addDaysToIsoDate(todayIso, -12),
      appointmentId: appointments[0]?.id,
      relatedDocumentIds: [],
      requestProtocol: 'SOL-DEMO-2026-010',
      authorizationPassword: 'SENHA-DEMO-88412',
      responseProtocol: 'RESP-DEMO-2026-010',
      responseRecordedAt: addDaysToIsoDate(todayIso, -10),
      validUntil: addDaysToIsoDate(todayIso, 20),
      restrictions: 'Válida exclusivamente para execução ambulatorial na unidade credenciada.',
      reportedResponse: 'Autorizado integralmente conforme resposta registrada manualmente.',
      status: 'autorizada',
      items: [
        {
          id: authItemSurgId,
          procedureId: procSurgery.id,
          procedureNameSnapshot: procSurgery.name,
          terminologyCodeSnapshot: 'DEMO-TUSS-0003',
          requestedQuantity: 1,
          authorizedQuantity: 1,
          usedQuantity: 1,
          status: 'autorizado',
        },
      ],
      usageRecords: [],
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  if (p0 && dentist && procDental && procSurgery) {
    authorizationRequests.push({
      id: authPartialId,
      organizationId,
      clinicId,
      patientId: p0.id,
      patientInsuranceId: patIns1SecondaryId,
      operatorId: opOdontoId,
      planId: planOdontoPlusId,
      professionalId: dentist.id,
      requestedAt: addDaysToIsoDate(todayIso, -5),
      relatedDocumentIds: [],
      requestProtocol: 'SOL-ODONTO-2026-015',
      authorizationPassword: 'SENHA-ODONTO-5521',
      responseProtocol: 'RESP-ODONTO-2026-015',
      responseRecordedAt: addDaysToIsoDate(todayIso, -3),
      validUntil: addDaysToIsoDate(todayIso, 4),
      reportedResponse: 'Aprovado item restaurador (dente 16); negado segundo item por carência informada.',
      status: 'parcialmente_autorizada',
      items: [
        {
          id: authItemOdonto1Id,
          procedureId: procDental.id,
          procedureNameSnapshot: procDental.name,
          terminologyCodeSnapshot: 'DEMO-TUSS-0002',
          requestedQuantity: 2,
          authorizedQuantity: 1,
          usedQuantity: 0,
          status: 'parcialmente_autorizado',
          toothFdi: '16',
          dentalRegion: 'Superior Direito',
          dentalFaces: ['O', 'M'],
        },
        {
          id: authItemOdonto2Id,
          procedureId: procSurgery.id,
          procedureNameSnapshot: procSurgery.name,
          terminologyCodeSnapshot: 'DEMO-TUSS-0003',
          requestedQuantity: 1,
          authorizedQuantity: 0,
          usedQuantity: 0,
          status: 'negado',
          denialReason: 'Carência contratual informada pela operadora.',
        },
      ],
      usageRecords: [],
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  // Guias (1 já em lote com glosa parcial + recurso parcial, 1 pronta para faturamento, 1 odontológica pronta)
  const guideAnalyzedId = generateUuid();
  const guideAnalyzedItemId = generateUuid();
  const guideReadyOdontoId = generateUuid();
  const guideReadyMedId = generateUuid();
  const batchSubmittedId = generateUuid();

  const insuranceGuides: InsuranceGuide[] = [];
  const billingBatches: BillingBatch[] = [];
  const glosaRecords: GlosaRecord[] = [];
  const glosaAppeals: GlosaAppeal[] = [];
  const insuranceReconciliations: InsuranceReconciliationRecord[] = [];

  if (p0 && dentist && procSurgery) {
    const execDate = addDaysToIsoDate(todayIso, -9);
    insuranceGuides.push({
      id: guideAnalyzedId,
      organizationId,
      clinicId,
      guideNumber: 'GUIA-DEMO-2026-0001',
      flowType: 'procedimento_cirurgico',
      tissFutureMapping: 'TISS_SP_SADT',
      operatorId: opMistaId,
      planId: planIntegralExecId,
      patientId: p0.id,
      patientInsuranceId: patIns1PrimaryId,
      beneficiaryNumberSnapshot: 'BEN-DEMO-000101',
      providerContractId: contractClinicMistaId,
      providerCodeSnapshot: 'PREST-DEMO-00101',
      executingProfessionalId: dentist.id,
      serviceLocationId: primaryLocation?.id,
      authorizationRequestId: authAuthorizedId,
      authorizationPasswordSnapshot: 'SENHA-DEMO-88412',
      appointmentId: appointments[0]?.id,
      issueDate: execDate,
      executionDate: execDate,
      items: [
        {
          id: guideAnalyzedItemId,
          procedureId: procSurgery.id,
          procedureNameSnapshot: procSurgery.name,
          terminologyEntryId: termSurgeryId,
          terminologyCodeSnapshot: 'DEMO-TUSS-0003',
          terminologyTableSnapshot: 'TABELA_PROPRIA_DEMO',
          terminologyVerifiedSnapshot: false,
          authorizationRequestId: authAuthorizedId,
          authorizationItemId: authItemSurgId,
          appointmentId: appointments[0]?.id,
          executionDate: execDate,
          servicePerformed: true,
          quantity: 1,
          contractualPriceEntryId: priceSurgeryMistaId,
          unitContractualValueCents: 100000,
          adjustmentCents: 0,
          totalContractualValueCents: 100000,
          operatorShareCents: 100000,
          patientCopaymentCents: 0,
          approvedValueCents: 80000,
          glosaValueCents: 20000,
          billableItemKey: `seed:${p0.id}:${procSurgery.id}:${execDate}:1`,
        },
      ],
      totalContractualCents: 100000,
      totalAdjustmentCents: 0,
      totalOperatorShareCents: 100000,
      totalPatientCopaymentCents: 0,
      totalGuideCents: 100000,
      relatedDocumentIds: [],
      batchId: batchSubmittedId,
      administrativePendingReasons: [],
      status: 'parcialmente_glosada',
      versionNumber: 1,
      statusHistory: [
        {
          toStatus: 'pronta_para_faturamento',
          changedAt: nowIso,
          changedByName: 'Faturamento Demo',
          reason: 'Guia demonstrativa emitida após realização do procedimento.',
        },
        {
          fromStatus: 'pronta_para_faturamento',
          toStatus: 'incluida_em_lote',
          changedAt: nowIso,
          changedByName: 'Faturamento Demo',
        },
        {
          fromStatus: 'incluida_em_lote',
          toStatus: 'envio_informado',
          changedAt: nowIso,
          changedByName: 'Faturamento Demo',
        },
        {
          fromStatus: 'envio_informado',
          toStatus: 'parcialmente_glosada',
          changedAt: nowIso,
          changedByName: 'Faturamento Demo',
          reason: 'Retorno manual registrado: aprovado R$ 800,00 / glosa R$ 200,00.',
        },
      ],
      notes: 'Guia demonstrativa com retorno parcial e recurso em acompanhamento.',
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    // Vincula registro de utilização na autorização
    if (authorizationRequests[0]) {
      authorizationRequests[0].usageRecords.push({
        id: generateUuid(),
        authorizationItemId: authItemSurgId,
        guideId: guideAnalyzedId,
        appointmentId: appointments[0]?.id,
        quantityUsed: 1,
        usedAt: execDate,
        usageKey: `guide:${guideAnalyzedId}:item:${guideAnalyzedItemId}`,
      });
    }

    billingBatches.push({
      id: batchSubmittedId,
      organizationId,
      clinicId,
      batchCode: 'LOTE-DEMO-2026-001',
      operatorId: opMistaId,
      providerContractId: contractClinicMistaId,
      periodStart: addDaysToIsoDate(todayIso, -15),
      periodEnd: addDaysToIsoDate(todayIso, -5),
      guideIds: [guideAnalyzedId],
      totalPresentedCents: 100000,
      totalApprovedCents: 80000,
      totalGlosaCents: 20000,
      responsibleName: 'Faturamento Demo',
      createdDate: addDaysToIsoDate(todayIso, -7),
      status: 'retorno_parcial',
      submissionDate: addDaysToIsoDate(todayIso, -6),
      submissionProtocol: 'PROT-LOTE-DEMO-001',
      submissionChannel: 'Portal da operadora (registro manual)',
      operatorResponseDate: addDaysToIsoDate(todayIso, -2),
      operatorResponseSummary: 'Aprovado R$ 800,00; glosa administrativa de R$ 200,00 em item cirúrgico.',
      xmlPreparationVersion: 'TISS-PREP-DEMO-NO-XSD',
      notes: 'Lote demonstrativo — sem transmissão XML oficial.',
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    const glosaId = generateUuid();
    glosaRecords.push({
      id: glosaId,
      organizationId,
      clinicId,
      operatorId: opMistaId,
      batchId: batchSubmittedId,
      guideId: guideAnalyzedId,
      guideItemId: guideAnalyzedItemId,
      presentedValueCents: 100000,
      approvedValueCents: 80000,
      glosaValueCents: 20000,
      glosaQuantity: 1,
      reasonDescription: 'Divergência administrativa de documentação complementar (motivo fictício).',
      glosaCodeVerified: false,
      glosaDate: addDaysToIsoDate(todayIso, -2),
      operatorResponse: 'Solicitada complementação de relatório administrativo.',
      appealDeadlineDate: addDaysToIsoDate(todayIso, 18),
      responsibleName: 'Faturamento Demo',
      recoveredValueCents: 15000,
      definitiveGlosaCents: 5000,
      status: 'recuperada_parcialmente',
      transferredToPatient: false,
      notes: 'Glosa demonstrativa com recuperação parcial — nunca transferida ao paciente.',
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    glosaAppeals.push({
      id: generateUuid(),
      organizationId,
      clinicId,
      glosaId,
      guideId: guideAnalyzedId,
      operatorId: opMistaId,
      contestedValueCents: 20000,
      recoveredValueCents: 15000,
      documentationSummary: 'Encaminhado resumo administrativo da autorização e comprovação de execução.',
      relatedDocumentIds: [],
      submissionDate: addDaysToIsoDate(todayIso, -1),
      protocolNumber: 'REC-DEMO-2026-001',
      responseDate: todayIso,
      operatorDecisionNotes: 'Recurso aceito parcialmente: liberados R$ 150,00; mantida glosa de R$ 50,00.',
      status: 'aceito_parcialmente',
      history: [
        {
          status: 'rascunho',
          changedAt: nowIso,
          changedByName: 'Faturamento Demo',
        },
        {
          status: 'envio_informado',
          changedAt: nowIso,
          changedByName: 'Faturamento Demo',
          note: 'Protocolo REC-DEMO-2026-001 registrado manualmente.',
        },
        {
          status: 'aceito_parcialmente',
          changedAt: nowIso,
          changedByName: 'Faturamento Demo',
          note: 'Recuperado R$ 150,00 de R$ 200,00 contestados (75%).',
        },
      ],
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    insuranceReconciliations.push({
      id: generateUuid(),
      organizationId,
      clinicId,
      operatorId: opMistaId,
      targetKind: 'lote',
      batchId: batchSubmittedId,
      guideId: guideAnalyzedId,
      expectedValueCents: 100000,
      approvedValueCents: 80000,
      depositedValueCents: 72000,
      retentionCents: 8000,
      contractualDiscountCents: 0,
      glosaCents: 20000,
      surplusCents: 0,
      unidentifiedValueCents: 0,
      reversalCents: 0,
      outstandingBalanceCents: 0,
      divergenceType: 'retencao_tributaria',
      retentionJustification: 'Retenção contratual/tributária demonstrativa de 10% sobre R$ 800,00 aprovados (distinta de glosa).',
      reconciliationDate: todayIso,
      responsibleName: 'Financeiro Demo',
      notes: 'Exemplo demonstrativo diferenciando retenção documentada (R$ 80,00) de glosa (R$ 200,00).',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  // Guia odontológica pronta para faturamento (com dente/região/faces FDI)
  if (p0 && dentist && procDental) {
    const odontoDate = addDaysToIsoDate(todayIso, -2);
    insuranceGuides.push({
      id: guideReadyOdontoId,
      organizationId,
      clinicId,
      guideNumber: 'GUIA-ODONTO-2026-0002',
      flowType: 'tratamento_odontologico',
      tissFutureMapping: 'TISS_ODONTOLOGICO',
      operatorId: opOdontoId,
      planId: planOdontoPlusId,
      patientId: p0.id,
      patientInsuranceId: patIns1SecondaryId,
      beneficiaryNumberSnapshot: 'BEN-ODONTO-000102',
      providerContractId: contractOdontoProfId,
      providerCodeSnapshot: 'PREST-ODONTO-9001',
      executingProfessionalId: dentist.id,
      serviceLocationId: primaryLocation?.id,
      authorizationRequestId: authPartialId,
      authorizationPasswordSnapshot: 'SENHA-ODONTO-5521',
      issueDate: odontoDate,
      executionDate: odontoDate,
      items: [
        {
          id: generateUuid(),
          procedureId: procDental.id,
          procedureNameSnapshot: procDental.name,
          terminologyEntryId: termOdontoId,
          terminologyCodeSnapshot: 'DEMO-TUSS-0002',
          terminologyTableSnapshot: 'TABELA_PROPRIA_DEMO',
          terminologyVerifiedSnapshot: false,
          authorizationRequestId: authPartialId,
          authorizationItemId: authItemOdonto1Id,
          toothFdi: '16',
          dentalRegion: 'Superior Direito',
          dentalFaces: ['O', 'M'],
          executionDate: odontoDate,
          servicePerformed: true,
          quantity: 1,
          contractualPriceEntryId: priceOdontoId,
          unitContractualValueCents: 30000,
          adjustmentCents: 0,
          totalContractualValueCents: 30000,
          operatorShareCents: 30000,
          patientCopaymentCents: 0,
          billableItemKey: `seed:${p0.id}:${procDental.id}:16:${odontoDate}`,
        },
      ],
      totalContractualCents: 30000,
      totalAdjustmentCents: 0,
      totalOperatorShareCents: 30000,
      totalPatientCopaymentCents: 0,
      totalGuideCents: 30000,
      relatedDocumentIds: [],
      administrativePendingReasons: [],
      status: 'pronta_para_faturamento',
      versionNumber: 1,
      statusHistory: [
        {
          toStatus: 'pronta_para_faturamento',
          changedAt: nowIso,
          changedByName: 'Faturamento Demo',
          reason: 'Guia odontológica pronta para inclusão em lote.',
        },
      ],
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  // Guia médica com coparticipação (pronta para faturamento)
  if (p1 && p1.id !== p0?.id && pediatrician && procConsult) {
    const medDate = addDaysToIsoDate(todayIso, -1);
    insuranceGuides.push({
      id: guideReadyMedId,
      organizationId,
      clinicId,
      guideNumber: 'GUIA-MED-2026-0003',
      flowType: 'consulta_medica',
      tissFutureMapping: 'TISS_CONSULTA',
      operatorId: opMedicaId,
      planId: planMedPediatriaId,
      patientId: p1.id,
      patientInsuranceId: patIns2PedId,
      beneficiaryNumberSnapshot: 'BEN-MED-000201',
      providerContractId: contractMedClinicId,
      providerCodeSnapshot: 'PREST-MED-4002',
      executingProfessionalId: pediatrician.id,
      serviceLocationId: primaryLocation?.id,
      issueDate: medDate,
      executionDate: medDate,
      items: [
        {
          id: generateUuid(),
          procedureId: procConsult.id,
          procedureNameSnapshot: procConsult.name,
          terminologyEntryId: termConsultId,
          terminologyCodeSnapshot: 'DEMO-TUSS-0001',
          terminologyTableSnapshot: 'TABELA_PROPRIA_DEMO',
          terminologyVerifiedSnapshot: false,
          executionDate: medDate,
          servicePerformed: true,
          quantity: 1,
          contractualPriceEntryId: priceMedPedId,
          unitContractualValueCents: 25000,
          adjustmentCents: 0,
          totalContractualValueCents: 25000,
          operatorShareCents: 20000,
          patientCopaymentCents: 5000,
          billableItemKey: `seed:${p1.id}:${procConsult.id}:${medDate}`,
        },
      ],
      totalContractualCents: 25000,
      totalAdjustmentCents: 0,
      totalOperatorShareCents: 20000,
      totalPatientCopaymentCents: 5000,
      totalGuideCents: 25000,
      relatedDocumentIds: [],
      administrativePendingReasons: [],
      status: 'pronta_para_faturamento',
      versionNumber: 1,
      statusHistory: [
        {
          toStatus: 'pronta_para_faturamento',
          changedAt: nowIso,
          changedByName: 'Recepção Demo',
          reason: 'Consulta pediátrica realizada com separação operadora R$ 200,00 / coparticipação R$ 50,00.',
        },
      ],
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  return {
    insuranceOperators,
    insurancePlans,
    insuranceProviderContracts,
    terminologyEntries,
    procedureTerminologyMappings,
    contractualPriceEntries,
    patientInsurances,
    eligibilityVerifications,
    authorizationRequests,
    insuranceGuides,
    billingBatches,
    glosaRecords,
    glosaAppeals,
    insuranceReconciliations,
    insuranceSettings: createDefaultInsuranceSettings(organizationId, nowIso),
  };
}
