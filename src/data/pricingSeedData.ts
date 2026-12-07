import {
  createDefaultDeductionsForModel,
  createDefaultExpenseResponsibilities,
} from '@/src/domain/pricing/careStructureRules';
import { evaluateCapacityConfig } from '@/src/domain/pricing/capacityRules';
import {
  computeMonthlyEquivalentCents,
  computeProfileAllocatedFixedCosts,
} from '@/src/domain/pricing/costManagementRules';
import {
  buildDeductionRulesFromDefaults,
  calculateProcedurePricing,
} from '@/src/domain/pricing/pricingEngine';
import { simulateNegotiation } from '@/src/domain/pricing/negotiationSimulatorRules';
import {
  computeMaterialUsageCostCents,
  summarizeTechnicalSheetCosts,
} from '@/src/domain/pricing/technicalSheetRules';
import { addDaysToIsoDate } from '@/src/lib/date';
import { generateUuid } from '@/src/lib/uuid';
import {
  CareStructureProfile,
  CostCenter,
  EntityId,
  PaymentMethodConfig,
  PricingCalculationSnapshot,
  PricingCostItem,
  PricingMaterialItem,
  PricingModuleSettings,
  PricingSimulationScenario,
  ProcedureCatalogItem,
  ProcedureTechnicalSheet,
  ProductiveCapacityConfig,
  Professional,
} from '@/src/types/models';

export interface PricingSeedBundle {
  careStructureProfiles: CareStructureProfile[];
  pricingCostItems: PricingCostItem[];
  productiveCapacityConfigs: ProductiveCapacityConfig[];
  pricingMaterials: PricingMaterialItem[];
  procedureTechnicalSheets: ProcedureTechnicalSheet[];
  pricingSnapshots: PricingCalculationSnapshot[];
  pricingSimulationScenarios: PricingSimulationScenario[];
  pricingSettings: PricingModuleSettings;
}

export function createDefaultPricingSettings(nowIso: string): PricingModuleSettings {
  return {
    defaultTaxRateBp: 600,
    defaultTargetMarginBp: 2000,
    defaultLossBp: 500,
    defaultOccupancyBp: 7500,
    lowMarginAlertThresholdBp: 1000,
    roundingPolicy: 'ceil_cent',
    updatedAt: nowIso,
  };
}

export function createPricingSeedData(params: {
  organizationId: EntityId;
  clinicId: EntityId;
  clinicName: string;
  todayIso: string;
  nowIso: string;
  professionals: Professional[];
  procedures: ProcedureCatalogItem[];
  costCenters: CostCenter[];
  paymentMethods: PaymentMethodConfig[];
}): PricingSeedBundle {
  const {
    organizationId,
    clinicId,
    clinicName,
    todayIso,
    nowIso,
    professionals,
    procedures,
    costCenters,
    paymentMethods,
  } = params;

  const dentist = professionals[0];
  const pediatrician = professionals[1] ?? professionals[0];
  const primaryCc = costCenters[0];
  const effectiveStart = addDaysToIsoDate(todayIso, -30);

  // 1) Estruturas de atendimento (4 modelos reais distintos)
  const ownClinicProfile: CareStructureProfile = {
    id: generateUuid(),
    organizationId,
    clinicId,
    locationName: clinicName,
    name: 'Clínica Própria — Sede Demo',
    modelType: 'clinica_propria',
    description: 'Estrutura própria completa com equipe administrativa, sala clínica e custos fixos diretos.',
    currency: 'BRL',
    active: true,
    remuneration: {
      mode: 'receita_integral_propria',
      isOwnRevenue: true,
      notes: 'Receita integral pertencente à clínica própria.',
    },
    responsibilities: createDefaultExpenseResponsibilities('clinica_propria'),
    defaultDeductions: {
      taxRateBp: 600,
      taxBase: 'gross_revenue',
      cardFeeRateBp: 350,
      cardFeeBase: 'gross_revenue',
      commissionRateBp: 0,
      commissionBase: 'net_after_card_fees',
      clinicRepasseRateBp: 0,
      clinicRepasseBase: 'gross_revenue',
      otherProportionalRateBp: 0,
      otherProportionalBase: 'gross_revenue',
      targetMarginBp: 2000,
    },
    notes: 'Perfil principal para simulação de custos fixos e hora clínica da unidade demonstrativa.',
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const rentedOfficeProfile: CareStructureProfile = {
    id: generateUuid(),
    organizationId,
    locationName: 'Espaço Saúde Coworking Demo — Centro',
    professionalId: dentist?.id,
    name: 'Consultório Alugado por Hora — Unidade Centro',
    modelType: 'consultorio_alugado_hora',
    description: 'Atuação autônoma em consultório alugado por hora produtiva, sem folha fixa própria.',
    currency: 'BRL',
    active: true,
    remuneration: {
      mode: 'aluguel_por_hora',
      isOwnRevenue: true,
      rentalHourlyCents: 9500, // R$ 95,00/hora
      notes: 'Aluguel cobrado por hora efetivamente reservada; materiais por conta do profissional.',
    },
    responsibilities: createDefaultExpenseResponsibilities('consultorio_alugado_hora'),
    defaultDeductions: {
      taxRateBp: 600,
      taxBase: 'gross_revenue',
      cardFeeRateBp: 350,
      cardFeeBase: 'gross_revenue',
      commissionRateBp: 0,
      commissionBase: 'gross_revenue',
      clinicRepasseRateBp: 0,
      clinicRepasseBase: 'gross_revenue',
      otherProportionalRateBp: 0,
      otherProportionalBase: 'gross_revenue',
      targetMarginBp: 2500,
    },
    notes: 'Ideal para comparar viabilidade frente à clínica própria.',
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const partnerClinicProfile: CareStructureProfile = {
    id: generateUuid(),
    organizationId,
    locationName: 'Clínica Parceira OdontoMed Demo',
    professionalId: dentist?.id,
    name: 'Clínica Parceira — Repasse 30%',
    modelType: 'clinica_parceira',
    description: 'Atendimento em clínica de terceiros mediante repasse de 30% sobre receita líquida após taxas de cartão.',
    currency: 'BRL',
    active: true,
    remuneration: {
      mode: 'repasse_percentual_clinica',
      isOwnRevenue: true,
      clinicShareRateBp: 3000,
      clinicShareBase: 'net_after_card_fees',
      notes: 'Clínica fornece estrutura e recepção; profissional arca com materiais cirúrgicos e tributos próprios.',
    },
    responsibilities: createDefaultExpenseResponsibilities('clinica_parceira'),
    defaultDeductions: {
      taxRateBp: 600,
      taxBase: 'net_after_clinic_share',
      cardFeeRateBp: 350,
      cardFeeBase: 'gross_revenue',
      commissionRateBp: 0,
      commissionBase: 'gross_revenue',
      clinicRepasseRateBp: 3000,
      clinicRepasseBase: 'net_after_card_fees',
      otherProportionalRateBp: 0,
      otherProportionalBase: 'gross_revenue',
      targetMarginBp: 2200,
    },
    notes: 'Exemplo com bases de cálculo distintas (cartão sobre bruta, repasse sobre líquida após cartão e tributo sobre líquida após repasse).',
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const hospitalProfile: CareStructureProfile = {
    id: generateUuid(),
    organizationId,
    locationName: 'Hospital Santa Clara Demo — Centro Cirúrgico',
    professionalId: dentist?.id,
    name: 'Hospital Demo — Honorário Cirúrgico',
    modelType: 'hospital',
    description: 'Procedimentos hospitalares em que o hospital fatura taxas de sala/internação diretamente ao paciente e o profissional recebe honorário próprio.',
    currency: 'BRL',
    active: true,
    remuneration: {
      mode: 'honorario_por_procedimento',
      isOwnRevenue: false,
      perProcedureHonorariumCents: 180000, // R$ 1.800,00 honorário cirúrgico demo
      notes: 'Receita própria corresponde apenas ao honorário do profissional, não ao faturamento hospitalar total.',
    },
    responsibilities: createDefaultExpenseResponsibilities('hospital'),
    defaultDeductions: createDefaultDeductionsForModel('hospital'),
    notes: 'Taxas hospitalares e OPME pagas diretamente pelo paciente não entram como receita ou despesa própria.',
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const careStructureProfiles = [
    ownClinicProfile,
    rentedOfficeProfile,
    partnerClinicProfile,
    hospitalProfile,
  ];

  // 2) Custos Fixos, Compartilhados e Classificação Explícita
  const pricingCostItems: PricingCostItem[] = [
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      profileId: ownClinicProfile.id,
      costCenterId: primaryCc?.id,
      category: 'aluguel',
      nature: 'custo_fixo',
      description: 'Aluguel comercial da sede demonstrativa',
      amountCents: 420000,
      periodicity: 'mensal',
      monthlyEquivalentCents: 420000,
      effectiveDate: effectiveStart,
      origin: 'manual',
      responsibility: 'clinica',
      includeInOperationalCost: true,
      remunerationKind: 'nenhuma',
      isSharedCost: false,
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      profileId: ownClinicProfile.id,
      costCenterId: primaryCc?.id,
      category: 'condominio',
      nature: 'custo_fixo',
      description: 'Condomínio e taxa predial',
      amountCents: 65000,
      periodicity: 'mensal',
      monthlyEquivalentCents: 65000,
      effectiveDate: effectiveStart,
      origin: 'manual',
      responsibility: 'clinica',
      includeInOperationalCost: true,
      remunerationKind: 'nenhuma',
      isSharedCost: false,
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      profileId: ownClinicProfile.id,
      costCenterId: primaryCc?.id,
      category: 'equipe_administrativa',
      nature: 'custo_fixo',
      description: 'Recepção e apoio administrativo (encargos estimados)',
      amountCents: 380000,
      periodicity: 'mensal',
      monthlyEquivalentCents: 380000,
      effectiveDate: effectiveStart,
      origin: 'manual',
      responsibility: 'clinica',
      includeInOperationalCost: true,
      remunerationKind: 'nenhuma',
      isSharedCost: false,
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      profileId: ownClinicProfile.id,
      category: 'energia',
      nature: 'custo_fixo',
      description: 'Energia elétrica, água e internet da clínica',
      amountCents: 85000,
      periodicity: 'mensal',
      monthlyEquivalentCents: 85000,
      effectiveDate: effectiveStart,
      origin: 'manual',
      responsibility: 'clinica',
      includeInOperationalCost: true,
      remunerationKind: 'nenhuma',
      isSharedCost: false,
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      profileId: ownClinicProfile.id,
      category: 'servicos_contabeis',
      nature: 'custo_fixo',
      description: 'Assessoria contábil mensal',
      amountCents: 90000,
      periodicity: 'mensal',
      monthlyEquivalentCents: 90000,
      effectiveDate: effectiveStart,
      origin: 'manual',
      responsibility: 'clinica',
      includeInOperationalCost: true,
      remunerationKind: 'nenhuma',
      isSharedCost: false,
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      profileId: ownClinicProfile.id,
      category: 'seguros',
      nature: 'custo_fixo',
      description: 'Seguro patrimonial e responsabilidade civil (anual)',
      amountCents: 360000, // R$ 3.600,00/ano => R$ 300,00/mês
      periodicity: 'anual',
      monthlyEquivalentCents: computeMonthlyEquivalentCents(360000, 'anual'),
      effectiveDate: effectiveStart,
      origin: 'manual',
      responsibility: 'clinica',
      includeInOperationalCost: true,
      remunerationKind: 'nenhuma',
      isSharedCost: false,
      active: true,
      notes: 'Equivalência mensal para planejamento (÷ 12). Não representa pagamento mensal no caixa.',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      profileId: ownClinicProfile.id,
      category: 'depreciacao_estimada',
      nature: 'depreciacao_economica',
      description: 'Depreciação econômica estimada de cadeiras, autoclave e raio-X',
      amountCents: 70000,
      periodicity: 'mensal',
      monthlyEquivalentCents: 70000,
      effectiveDate: effectiveStart,
      origin: 'manual',
      responsibility: 'clinica',
      includeInOperationalCost: true,
      remunerationKind: 'nenhuma',
      isSharedCost: false,
      active: true,
      notes: 'Custo econômico sem saída de caixa no mês.',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    // Custo compartilhado (rateio 60% Clínica Própria / 40% Consultório Alugado — sem duplicidade!)
    {
      id: generateUuid(),
      organizationId,
      category: 'softwares',
      nature: 'custo_compartilhado',
      description: 'Softwares de gestão, prontuário e telefonia em nuvem (compartilhado)',
      amountCents: 100000, // R$ 1.000,00/mês -> R$ 600 clínica / R$ 400 consultório alugado
      periodicity: 'mensal',
      monthlyEquivalentCents: 100000,
      effectiveDate: effectiveStart,
      origin: 'manual',
      responsibility: 'compartilhada',
      includeInOperationalCost: true,
      remunerationKind: 'nenhuma',
      isSharedCost: true,
      allocationMethod: 'manual_percentual',
      allocations: [
        {
          id: generateUuid(),
          targetType: 'profile',
          targetId: ownClinicProfile.id,
          targetLabel: ownClinicProfile.name,
          percentageBp: 6000,
        },
        {
          id: generateUuid(),
          targetType: 'profile',
          targetId: rentedOfficeProfile.id,
          targetLabel: rentedOfficeProfile.name,
          percentageBp: 4000,
        },
      ],
      active: true,
      notes: 'Distribuído 60% / 40% entre estruturas sem somar o valor integral novamente.',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    // Custo fixo mínimo do consultório alugado (marketing / conselho / anuidade)
    {
      id: generateUuid(),
      organizationId,
      profileId: rentedOfficeProfile.id,
      category: 'marketing_recorrente',
      nature: 'custo_fixo',
      description: 'Captação digital e agenda própria (consultório alugado)',
      amountCents: 80000,
      periodicity: 'mensal',
      monthlyEquivalentCents: 80000,
      effectiveDate: effectiveStart,
      origin: 'manual',
      responsibility: 'profissional',
      includeInOperationalCost: true,
      remunerationKind: 'nenhuma',
      isSharedCost: false,
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    // Custo fixo pequeno no perfil de clínica parceira (conselho/seguro/contador individual)
    {
      id: generateUuid(),
      organizationId,
      profileId: partnerClinicProfile.id,
      category: 'servicos_contabeis',
      nature: 'custo_fixo',
      description: 'Contabilidade PJ, conselho e seguro profissional individual',
      amountCents: 60000,
      periodicity: 'mensal',
      monthlyEquivalentCents: 60000,
      effectiveDate: effectiveStart,
      origin: 'manual',
      responsibility: 'profissional',
      includeInOperationalCost: true,
      remunerationKind: 'nenhuma',
      isSharedCost: false,
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    // Custo fixo pequeno no perfil hospitalar (seguro + anuidade + manutenção instrumental)
    {
      id: generateUuid(),
      organizationId,
      profileId: hospitalProfile.id,
      category: 'manutencao',
      nature: 'custo_fixo',
      description: 'Manutenção de caixa cirúrgica própria e seguro profissional hospitalar',
      amountCents: 45000,
      periodicity: 'mensal',
      monthlyEquivalentCents: 45000,
      effectiveDate: effectiveStart,
      origin: 'manual',
      responsibility: 'profissional',
      includeInOperationalCost: true,
      remunerationKind: 'nenhuma',
      isSharedCost: false,
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    // Investimento explicitamente classificado como NÃO operacional mensal
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      profileId: ownClinicProfile.id,
      category: 'outros',
      nature: 'investimento',
      description: 'Aquisição de motor cirúrgico de implante (ativo permanente — excluído do custo fixo mensal)',
      amountCents: 1450000,
      periodicity: 'anual',
      monthlyEquivalentCents: computeMonthlyEquivalentCents(1450000, 'anual'),
      effectiveDate: effectiveStart,
      origin: 'manual',
      responsibility: 'clinica',
      includeInOperationalCost: false,
      remunerationKind: 'nenhuma',
      isSharedCost: false,
      active: true,
      notes: 'Investimento em ativo permanente não entra no custo mensal operacional (sua depreciação está em item separado).',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];
  // Total monthly allocated to ownClinicProfile = 4200 + 650 + 3800 + 850 + 900 + 300 + 700 + 600 (60% of 1000) = R$ 12.000,00!

  // 3) Capacidade Produtiva por perfil (Clínica própria: 20 dias x 8h = 160h líquidas, 75% = 120h -> R$ 100,00/h!)
  const productiveCapacityConfigs: ProductiveCapacityConfig[] = [
    {
      id: generateUuid(),
      organizationId,
      profileId: ownClinicProfile.id,
      monthlyWorkingDays: 20,
      dailyAvailableHours: 8,
      hoursAlreadyNetOfBreaks: true,
      monthlyNonProductiveHours: 0,
      monthlyAdminHours: 0,
      conservativeOccupancyBp: 5500,
      expectedOccupancyBp: 7500,
      optimisticOccupancyBp: 8800,
      customOccupancyBp: 7000,
      activeScenario: 'esperado',
      useScheduleReference: true,
      notes: '20 dias úteis x 8h líquidas = 160h disponíveis; ocupação esperada de 75% = 120h produtivas (R$ 100,00/h clínica).',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      profileId: rentedOfficeProfile.id,
      monthlyWorkingDays: 12,
      dailyAvailableHours: 5,
      hoursAlreadyNetOfBreaks: false,
      monthlyNonProductiveHours: 4,
      monthlyAdminHours: 6,
      conservativeOccupancyBp: 6000,
      expectedOccupancyBp: 8000,
      optimisticOccupancyBp: 9200,
      customOccupancyBp: 7500,
      activeScenario: 'esperado',
      useScheduleReference: false,
      notes: 'Atuação parcial (3 dias/semana x 5h) com aluguel direto por hora reservada.',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      profileId: partnerClinicProfile.id,
      monthlyWorkingDays: 8,
      dailyAvailableHours: 6,
      hoursAlreadyNetOfBreaks: true,
      monthlyNonProductiveHours: 0,
      monthlyAdminHours: 0,
      conservativeOccupancyBp: 6000,
      expectedOccupancyBp: 7500,
      optimisticOccupancyBp: 9000,
      customOccupancyBp: 8000,
      activeScenario: 'esperado',
      useScheduleReference: false,
      notes: '2 dias/semana em clínica parceira.',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      profileId: hospitalProfile.id,
      monthlyWorkingDays: 4,
      dailyAvailableHours: 6,
      hoursAlreadyNetOfBreaks: true,
      monthlyNonProductiveHours: 0,
      monthlyAdminHours: 0,
      conservativeOccupancyBp: 5000,
      expectedOccupancyBp: 7500,
      optimisticOccupancyBp: 9000,
      customOccupancyBp: 6500,
      activeScenario: 'esperado',
      useScheduleReference: false,
      notes: 'Turnos cirúrgicos programados em ambiente hospitalar.',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  // 4) Catálogo de Materiais e Insumos para Fichas Técnicas
  const matLuva: PricingMaterialItem = {
    id: generateUuid(),
    organizationId,
    name: 'Luva de Procedimento Nitrílica (Demo)',
    category: 'descartavel',
    purchaseUnit: 'caixa',
    purchaseQuantity: 1,
    purchaseTotalCents: 8000, // R$ 80,00 por caixa de 100 un -> R$ 0,80/un
    usageUnit: 'unidade',
    conversionFactor: 100,
    defaultLossBp: 0,
    futureStockItemCode: 'MAT-LUVA-001',
    active: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const matAnestesico: PricingMaterialItem = {
    id: generateUuid(),
    organizationId,
    name: 'Anestésico Local Tubete 1,8ml (Demo)',
    category: 'insumo',
    purchaseUnit: 'caixa',
    purchaseQuantity: 1,
    purchaseTotalCents: 18000, // R$ 180,00 / 50 tubetes = R$ 3,60/tubete
    usageUnit: 'tubete',
    conversionFactor: 50,
    defaultLossBp: 500,
    futureStockItemCode: 'MAT-ANES-002',
    active: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const matKitEsteril: PricingMaterialItem = {
    id: generateUuid(),
    organizationId,
    name: 'Kit Cirúrgico Estéril Descartável (Demo)',
    category: 'esterilizacao',
    purchaseUnit: 'kit',
    purchaseQuantity: 10,
    purchaseTotalCents: 55000, // R$ 55,00 por kit
    usageUnit: 'kit',
    conversionFactor: 1,
    defaultLossBp: 0,
    futureStockItemCode: 'MAT-KIT-003',
    active: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const matImplante: PricingMaterialItem = {
    id: generateUuid(),
    organizationId,
    name: 'Implante Osseointegrável Titânio (Demo)',
    category: 'implante',
    purchaseUnit: 'unidade',
    purchaseQuantity: 1,
    purchaseTotalCents: 38000, // R$ 380,00
    usageUnit: 'unidade',
    conversionFactor: 1,
    defaultLossBp: 0,
    futureStockItemCode: 'MAT-IMP-004',
    active: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const matComponente: PricingMaterialItem = {
    id: generateUuid(),
    organizationId,
    name: 'Componente Protético Pilar / Cicatrizador (Demo)',
    category: 'componente_protetico',
    purchaseUnit: 'unidade',
    purchaseQuantity: 1,
    purchaseTotalCents: 16500, // R$ 165,00
    usageUnit: 'unidade',
    conversionFactor: 1,
    defaultLossBp: 0,
    futureStockItemCode: 'MAT-PROT-005',
    active: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const matBiomaterial: PricingMaterialItem = {
    id: generateUuid(),
    organizationId,
    name: 'Biomaterial Enxerto Ósseo 0,5g (Demo)',
    category: 'biomaterial',
    purchaseUnit: 'frasco',
    purchaseQuantity: 1,
    purchaseTotalCents: 29000,
    usageUnit: 'dose',
    conversionFactor: 1,
    defaultLossBp: 0,
    futureStockItemCode: 'MAT-BIO-006',
    active: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const matMembrana: PricingMaterialItem = {
    id: generateUuid(),
    organizationId,
    name: 'Membrana de Colágeno Reabsorvível (Demo)',
    category: 'membrana',
    purchaseUnit: 'unidade',
    purchaseQuantity: 1,
    purchaseTotalCents: 24000,
    usageUnit: 'unidade',
    conversionFactor: 1,
    defaultLossBp: 0,
    futureStockItemCode: 'MAT-MEM-007',
    active: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const matResina: PricingMaterialItem = {
    id: generateUuid(),
    organizationId,
    name: 'Resina Composta Nanohíbrida Seringa 4g (Demo)',
    category: 'material_clinico',
    purchaseUnit: 'seringa',
    purchaseQuantity: 1,
    purchaseTotalCents: 16000, // 4g => R$ 40,00/g; 0,5g = R$ 20,00
    usageUnit: 'g',
    conversionFactor: 4,
    defaultLossBp: 500,
    futureStockItemCode: 'MAT-RES-008',
    active: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const matSutura: PricingMaterialItem = {
    id: generateUuid(),
    organizationId,
    name: 'Fio de Sutura Nylon 4-0 (Demo)',
    category: 'descartavel',
    purchaseUnit: 'caixa',
    purchaseQuantity: 1,
    purchaseTotalCents: 12000, // 24 envelopes -> R$ 5,00/un
    usageUnit: 'envelope',
    conversionFactor: 24,
    defaultLossBp: 0,
    futureStockItemCode: 'MAT-SUT-009',
    active: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const pricingMaterials = [
    matLuva,
    matAnestesico,
    matKitEsteril,
    matImplante,
    matComponente,
    matBiomaterial,
    matMembrana,
    matResina,
    matSutura,
  ];

  // Locate procedures from catalog
  const procImplant =
    procedures.find((p) => p.code === 'OD-007') ?? procedures[0];
  const procThirdMolar =
    procedures.find((p) => p.code === 'OD-006') ?? procedures[1] ?? procedures[0];
  const procRestauration =
    procedures.find((p) => p.code === 'OD-003') ?? procedures[2] ?? procedures[0];
  const procPediatric =
    procedures.find((p) => p.specialty.toLowerCase().includes('pediat')) ??
    procedures[procedures.length - 1] ??
    procedures[0];

  const makeMatLine = (
    mat: PricingMaterialItem,
    qty: number,
    lossBp = mat.defaultLossBp,
    responsibility: 'clinica' | 'profissional' = 'clinica',
    paidDirectlyByPatientToThirdParty = false
  ) => {
    const res = computeMaterialUsageCostCents({
      material: mat,
      consumedQuantity: qty,
      lossBp,
    });
    return {
      id: generateUuid(),
      kind: 'material' as const,
      materialId: mat.id,
      description: mat.name,
      quantity: qty,
      unitLabel: mat.usageUnit,
      unitCostCents: Math.round(res.unitCostExactCents),
      lossBp,
      computedCostCents: res.costCents,
      paidDirectlyByPatientToThirdParty,
      responsibility,
      isVariableCost: true,
    };
  };

  // 5) Fichas Técnicas (incluindo comparação entre estruturas e caso hospitalar com terceiros)
  const sheetImplantOwn: ProcedureTechnicalSheet = {
    id: generateUuid(),
    organizationId,
    procedureId: procImplant.id,
    profileId: ownClinicProfile.id,
    professionalId: dentist?.id,
    techniqueLabel: 'Protocolo Convencional — Unidade Própria',
    versionNumber: 1,
    isCurrentVersion: true,
    estimatedDurationMinutes: 90,
    directStructureRentalCents: 0,
    additionalProfessionalRemunerationCents: 20000, // R$ 200,00 honorário cirúrgico demo
    items: [
      makeMatLine(matImplante, 1, 0, 'clinica'),
      makeMatLine(matComponente, 1, 0, 'clinica'),
      makeMatLine(matKitEsteril, 1, 0, 'clinica'),
      makeMatLine(matAnestesico, 3, 500, 'clinica'),
      makeMatLine(matLuva, 6, 0, 'clinica'),
      makeMatLine(matSutura, 2, 0, 'clinica'),
      {
        id: generateUuid(),
        kind: 'equipe_auxiliar',
        description: 'Instrumentação cirúrgica auxiliar (demo)',
        quantity: 1,
        unitLabel: 'ato',
        unitCostCents: 12000,
        lossBp: 0,
        computedCostCents: 12000,
        paidDirectlyByPatientToThirdParty: false,
        responsibility: 'clinica',
        isVariableCost: true,
      },
    ],
    notes: 'Ficha econômica demonstrativa para instalação de implante unitário na sede própria.',
    active: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const sheetImplantHospital: ProcedureTechnicalSheet = {
    id: generateUuid(),
    organizationId,
    procedureId: procImplant.id,
    profileId: hospitalProfile.id,
    professionalId: dentist?.id,
    techniqueLabel: 'Cirurgia Hospitalar com Enxerto (OPME direto ao paciente)',
    versionNumber: 1,
    isCurrentVersion: true,
    estimatedDurationMinutes: 120,
    directStructureRentalCents: 0,
    additionalProfessionalRemunerationCents: 0,
    items: [
      makeMatLine(matImplante, 1, 0, 'profissional', true),
      makeMatLine(matBiomaterial, 1, 0, 'profissional', true),
      makeMatLine(matMembrana, 1, 0, 'profissional', true),
      {
        id: generateUuid(),
        kind: 'taxa_hospitalar',
        description: 'Taxa de centro cirúrgico e recuperação (faturada pelo hospital ao paciente)',
        quantity: 1,
        unitLabel: 'ato',
        unitCostCents: 185000,
        lossBp: 0,
        computedCostCents: 185000,
        paidDirectlyByPatientToThirdParty: true,
        responsibility: 'hospital',
        isVariableCost: true,
        notes: 'Pago diretamente pelo paciente ao hospital — não entra como receita/despesa própria.',
      },
      {
        id: generateUuid(),
        kind: 'equipe_auxiliar',
        description: 'Auxiliar cirúrgico próprio (demo)',
        quantity: 1,
        unitLabel: 'ato',
        unitCostCents: 35000,
        lossBp: 0,
        computedCostCents: 35000,
        paidDirectlyByPatientToThirdParty: false,
        responsibility: 'profissional',
        isVariableCost: true,
      },
    ],
    notes: 'Demonstra separação entre custos próprios do cirurgião e custos pagos pelo paciente diretamente ao hospital/fornecedor.',
    active: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const sheetThirdMolarOwn: ProcedureTechnicalSheet = {
    id: generateUuid(),
    organizationId,
    procedureId: procThirdMolar.id,
    profileId: ownClinicProfile.id,
    professionalId: dentist?.id,
    techniqueLabel: 'Exodontia Cirúrgica Padrão',
    versionNumber: 1,
    isCurrentVersion: true,
    estimatedDurationMinutes: 60,
    directStructureRentalCents: 0,
    additionalProfessionalRemunerationCents: 0,
    items: [
      makeMatLine(matKitEsteril, 1, 0, 'clinica'),
      makeMatLine(matAnestesico, 3, 500, 'clinica'),
      makeMatLine(matLuva, 4, 0, 'clinica'),
      makeMatLine(matSutura, 2, 0, 'clinica'),
    ],
    notes: 'Ficha técnica demonstrativa para cirurgia de terceiro molar.',
    active: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const sheetThirdMolarRented: ProcedureTechnicalSheet = {
    id: generateUuid(),
    organizationId,
    procedureId: procThirdMolar.id,
    profileId: rentedOfficeProfile.id,
    professionalId: dentist?.id,
    techniqueLabel: 'Exodontia em Consultório Alugado por Hora',
    versionNumber: 1,
    isCurrentVersion: true,
    estimatedDurationMinutes: 60,
    directStructureRentalCents: 9500, // 1h x R$ 95,00/h aluguel direto atribuível
    additionalProfessionalRemunerationCents: 0,
    items: [
      makeMatLine(matKitEsteril, 1, 0, 'profissional'),
      makeMatLine(matAnestesico, 3, 500, 'profissional'),
      makeMatLine(matLuva, 4, 0, 'profissional'),
      makeMatLine(matSutura, 2, 0, 'profissional'),
    ],
    notes: 'Inclui R$ 95,00 de aluguel direto por hora reservada no coworking.',
    active: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const sheetRestaurationOwn: ProcedureTechnicalSheet = {
    id: generateUuid(),
    organizationId,
    procedureId: procRestauration.id,
    profileId: ownClinicProfile.id,
    professionalId: dentist?.id,
    techniqueLabel: 'Restauração Direta Resina Composta',
    versionNumber: 1,
    isCurrentVersion: true,
    estimatedDurationMinutes: 60,
    directStructureRentalCents: 0,
    additionalProfessionalRemunerationCents: 0,
    items: [
      makeMatLine(matResina, 0.5, 500, 'clinica'),
      makeMatLine(matAnestesico, 1, 0, 'clinica'),
      makeMatLine(matLuva, 4, 0, 'clinica'),
    ],
    active: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const sheetPediatricOwn: ProcedureTechnicalSheet = {
    id: generateUuid(),
    organizationId,
    procedureId: procPediatric.id,
    profileId: ownClinicProfile.id,
    professionalId: pediatrician?.id,
    techniqueLabel: 'Consulta Pediátrica Completa',
    versionNumber: 1,
    isCurrentVersion: true,
    estimatedDurationMinutes: 45,
    directStructureRentalCents: 0,
    additionalProfessionalRemunerationCents: 0,
    items: [
      makeMatLine(matLuva, 2, 0, 'clinica'),
      {
        id: generateUuid(),
        kind: 'material',
        description: 'Insumos de exame físico (abaixador de língua, lençol descartável)',
        quantity: 1,
        unitLabel: 'atendimento',
        unitCostCents: 650,
        lossBp: 0,
        computedCostCents: 650,
        paidDirectlyByPatientToThirdParty: false,
        responsibility: 'clinica',
        isVariableCost: true,
      },
    ],
    active: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const procedureTechnicalSheets = [
    sheetImplantOwn,
    sheetImplantHospital,
    sheetThirdMolarOwn,
    sheetThirdMolarRented,
    sheetRestaurationOwn,
    sheetPediatricOwn,
  ];

  // 6) Snapshots de precificação aprovados (fotografia imutável de custos)
  const pricingSnapshots: PricingCalculationSnapshot[] = [];

  const createInitialSnapshot = (
    sheet: ProcedureTechnicalSheet,
    profile: CareStructureProfile,
    proc: ProcedureCatalogItem
  ) => {
    const fixedPool = computeProfileAllocatedFixedCosts(profile, pricingCostItems);
    const capCfg = productiveCapacityConfigs.find((c) => c.profileId === profile.id);
    const capEval = evaluateCapacityConfig(capCfg, fixedPool.totalAllocatedFixedMonthlyCents);
    const sheetSum = summarizeTechnicalSheetCosts(sheet, profile);
    const rules = buildDeductionRulesFromDefaults(profile.defaultDeductions);
    const calc = calculateProcedurePricing({
      hourlyFixedCostCents: capEval.hourlyFixedCostCents,
      durationMinutes: sheet.estimatedDurationMinutes,
      directVariableCostCents: sheetSum.profileDirectVariableCostCents,
      directStructureRentalCents: sheetSum.directStructureRentalCents,
      additionalProfessionalRemunerationCents:
        sheetSum.additionalProfessionalRemunerationCents,
      remunerationAlreadyInFixedPool: fixedPool.professionalFixedRemunerationMonthlyCents > 0,
      thirdPartyPatientCostCents: sheetSum.paidDirectlyByPatientToThirdPartyCents,
      deductionRules: rules,
      targetMarginBp: profile.defaultDeductions.targetMarginBp,
      capacityValid: capEval.valid,
    });
    if (calc.ok && calc.memory) {
      pricingSnapshots.push({
        id: generateUuid(),
        organizationId,
        procedureId: proc.id,
        procedureCodeSnapshot: proc.code ?? '',
        procedureNameSnapshot: proc.name,
        profileId: profile.id,
        profileNameSnapshot: profile.name,
        technicalSheetId: sheet.id,
        technicalSheetVersionSnapshot: sheet.versionNumber,
        professionalId: sheet.professionalId,
        status: 'aprovada',
        approvedAt: nowIso,
        approvedPriceCents: calc.memory.targetPriceCents,
        currentReferencePriceCents: proc.financialPrep?.referenceFeeCents,
        occupancyScenario: capCfg?.activeScenario ?? 'esperado',
        occupancyBpSnapshot: capEval.occupancyBp,
        deductionsSnapshot: rules,
        memory: calc.memory,
        notes: 'Precificação demonstrativa aprovada para referência em orçamentos futuros.',
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }
  };

  createInitialSnapshot(sheetImplantOwn, ownClinicProfile, procImplant);
  createInitialSnapshot(sheetThirdMolarOwn, ownClinicProfile, procThirdMolar);
  createInitialSnapshot(sheetRestaurationOwn, ownClinicProfile, procRestauration);
  createInitialSnapshot(sheetPediatricOwn, ownClinicProfile, procPediatric);

  // 7) Cenários comparativos de negociação salvos (PIX à vista vs Cartão 6x com antecipação)
  const pricingSimulationScenarios: PricingSimulationScenario[] = [];
  const implantSnap = pricingSnapshots[0];
  const pixMethod = paymentMethods.find((m) => m.kind === 'pix');
  const creditInstMethod = paymentMethods.find((m) => m.kind === 'credito_parcelado');

  if (implantSnap) {
    const pixSim = simulateNegotiation({
      hourlyFixedCostCents: implantSnap.memory.hourlyFixedCostCents,
      durationMinutes: implantSnap.memory.durationMinutes,
      directVariableCostCents: implantSnap.memory.directVariableCostCents,
      directStructureRentalCents: implantSnap.memory.directStructureRentalCents,
      additionalProfessionalRemunerationCents: implantSnap.memory.additionalRemunerationCents,
      listPriceCents: implantSnap.approvedPriceCents,
      discountMode: 'percent',
      discountValueCents: 0,
      discountBp: 500, // 5% desconto no PIX
      taxRateBp: 600,
      processingFeeBp: 0,
      anticipationFeeBp: 0,
      clinicShareBp: 0,
      commissionBp: 0,
      targetMarginBp: 2000,
      installmentsCount: 1,
    });

    if (pixSim.ok) {
      pricingSimulationScenarios.push({
        id: generateUuid(),
        organizationId,
        name: 'Implante — PIX à vista (5% desc.)',
        procedureId: procImplant.id,
        profileId: ownClinicProfile.id,
        technicalSheetId: sheetImplantOwn.id,
        durationMinutes: implantSnap.memory.durationMinutes,
        occupancyBp: implantSnap.occupancyBpSnapshot,
        directVariableCostCents: implantSnap.memory.directVariableCostCents,
        directStructureRentalCents: implantSnap.memory.directStructureRentalCents,
        additionalRemunerationCents: implantSnap.memory.additionalRemunerationCents,
        listPriceCents: pixSim.listPriceCents,
        discountMode: 'percent',
        discountValueCents: pixSim.appliedDiscountCents,
        discountBp: pixSim.appliedDiscountBp,
        negotiatedPriceCents: pixSim.negotiatedPriceCents,
        paymentMethodId: pixMethod?.id,
        paymentMethodLabel: pixMethod?.name ?? 'PIX',
        installmentsCount: 1,
        processingFeeBp: 0,
        anticipationFeeBp: 0,
        taxRateBp: 600,
        clinicShareBp: 0,
        commissionBp: 0,
        targetMarginBp: 2000,
        coveragePriceCents: pixSim.coveragePriceCents,
        targetPriceCents: pixSim.targetPriceCents,
        contributionMarginCents: pixSim.contributionMarginCents,
        contributionMarginBp: pixSim.contributionMarginBp,
        operatingResultCents: pixSim.operatingResultCents,
        operatingMarginBp: pixSim.operatingMarginBp,
        marginZone: pixSim.marginZone,
        notes: 'Comparativo demonstrativo de pagamento à vista sem taxa de maquininha.',
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }

    const cardSim = simulateNegotiation({
      hourlyFixedCostCents: implantSnap.memory.hourlyFixedCostCents,
      durationMinutes: implantSnap.memory.durationMinutes,
      directVariableCostCents: implantSnap.memory.directVariableCostCents,
      directStructureRentalCents: implantSnap.memory.directStructureRentalCents,
      additionalProfessionalRemunerationCents: implantSnap.memory.additionalRemunerationCents,
      listPriceCents: implantSnap.approvedPriceCents,
      discountMode: 'percent',
      discountValueCents: 0,
      discountBp: 0,
      taxRateBp: 600,
      processingFeeBp: 420,
      anticipationFeeBp: 380,
      clinicShareBp: 0,
      commissionBp: 0,
      targetMarginBp: 2000,
      installmentsCount: 6,
    });

    if (cardSim.ok) {
      pricingSimulationScenarios.push({
        id: generateUuid(),
        organizationId,
        name: 'Implante — Crédito 6x + Antecipação',
        procedureId: procImplant.id,
        profileId: ownClinicProfile.id,
        technicalSheetId: sheetImplantOwn.id,
        durationMinutes: implantSnap.memory.durationMinutes,
        occupancyBp: implantSnap.occupancyBpSnapshot,
        directVariableCostCents: implantSnap.memory.directVariableCostCents,
        directStructureRentalCents: implantSnap.memory.directStructureRentalCents,
        additionalRemunerationCents: implantSnap.memory.additionalRemunerationCents,
        listPriceCents: cardSim.listPriceCents,
        discountMode: 'percent',
        discountValueCents: cardSim.appliedDiscountCents,
        discountBp: cardSim.appliedDiscountBp,
        negotiatedPriceCents: cardSim.negotiatedPriceCents,
        paymentMethodId: creditInstMethod?.id,
        paymentMethodLabel: creditInstMethod?.name ?? 'Cartão de Crédito Parcelado',
        installmentsCount: 6,
        processingFeeBp: 420,
        anticipationFeeBp: 380,
        taxRateBp: 600,
        clinicShareBp: 0,
        commissionBp: 0,
        targetMarginBp: 2000,
        coveragePriceCents: cardSim.coveragePriceCents,
        targetPriceCents: cardSim.targetPriceCents,
        contributionMarginCents: cardSim.contributionMarginCents,
        contributionMarginBp: cardSim.contributionMarginBp,
        operatingResultCents: cardSim.operatingResultCents,
        operatingMarginBp: cardSim.operatingMarginBp,
        marginZone: cardSim.marginZone,
        notes: 'Processamento (4,20%) separado da taxa de antecipação (3,80%).',
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }
  }

  return {
    careStructureProfiles,
    pricingCostItems,
    productiveCapacityConfigs,
    pricingMaterials,
    procedureTechnicalSheets,
    pricingSnapshots,
    pricingSimulationScenarios,
    pricingSettings: createDefaultPricingSettings(nowIso),
  };
}
