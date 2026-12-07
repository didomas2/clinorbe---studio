import type { BasisPoints, MoneyCents } from './financial';
import type { EntityId, Timestamps } from './models';

// ============================================================================
// INCREMENTO 010-A — ESTRUTURAS DE ATENDIMENTO
// ============================================================================

export type CareStructureModelType =
  | 'clinica_propria'
  | 'consultorio_proprio'
  | 'consultorio_alugado_hora'
  | 'consultorio_alugado_turno'
  | 'clinica_parceira'
  | 'hospital'
  | 'atendimento_domiciliar'
  | 'outro';

export type RemunerationContractMode =
  | 'receita_integral_propria'
  | 'aluguel_fixo_periodo'
  | 'aluguel_por_hora'
  | 'repasse_percentual_clinica'
  | 'honorario_fixo_recebido'
  | 'honorario_por_procedimento'
  | 'combinacao_fixo_variavel';

export type ExpenseResponsibilityParty =
  | 'profissional'
  | 'clinica'
  | 'hospital'
  | 'terceiros'
  | 'compartilhada';

export type ProportionalDeductionBase =
  | 'gross_revenue'
  | 'net_after_discount'
  | 'net_after_card_fees'
  | 'net_after_clinic_share';

export interface CareStructureExpenseResponsibilities {
  structureRent: ExpenseResponsibilityParty;
  utilitiesAndOps: ExpenseResponsibilityParty;
  adminTeam: ExpenseResponsibilityParty;
  clinicalMaterials: ExpenseResponsibilityParty;
  surgicalMaterials: ExpenseResponsibilityParty;
  labServices: ExpenseResponsibilityParty;
  hospitalFees: ExpenseResponsibilityParty;
  cardFees: ExpenseResponsibilityParty;
  taxes: ExpenseResponsibilityParty;
  equipmentDepreciation: ExpenseResponsibilityParty;
}

export interface CareStructureRemunerationConfig {
  mode: RemunerationContractMode;
  /**
   * Indica se a receita bruta cobrada do paciente pertence ao profissional/entidade
   * analisada neste perfil. Quando false (ex.: honorário recebido em clínica parceira
   * ou hospital onde terceiros faturam o paciente), a receita própria do profissional
   * é o honorário contratado, não o valor total cobrado pelo estabelecimento.
   */
  isOwnRevenue: boolean;
  rentalFixedMonthlyCents?: MoneyCents;
  rentalHourlyCents?: MoneyCents;
  rentalShiftCents?: MoneyCents;
  shiftDurationHours?: number;
  clinicShareRateBp?: BasisPoints;
  clinicShareBase?: ProportionalDeductionBase;
  fixedHonorariumMonthlyCents?: MoneyCents;
  perProcedureHonorariumCents?: MoneyCents;
  notes?: string;
}

export interface CareStructureDefaultDeductions {
  taxRateBp: BasisPoints;
  taxBase: ProportionalDeductionBase;
  cardFeeRateBp: BasisPoints;
  cardFeeBase: ProportionalDeductionBase;
  commissionRateBp: BasisPoints;
  commissionBase: ProportionalDeductionBase;
  clinicRepasseRateBp: BasisPoints;
  clinicRepasseBase: ProportionalDeductionBase;
  otherProportionalRateBp: BasisPoints;
  otherProportionalBase: ProportionalDeductionBase;
  /** Risco de inadimplência gerencial opcional em basis points (0..9500). */
  defaultRiskRateBp?: BasisPoints;
  defaultRiskBase?: ProportionalDeductionBase;
  targetMarginBp: BasisPoints;
}

export interface CareStructureProfile extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  /** Vínculo opcional à clínica/unidade cadastrada quando o atendimento ocorre nela. */
  clinicId?: EntityId;
  /** Estabelecimento físico onde o atendimento ocorre (diferenciado da organização detentora dos dados). */
  locationName: string;
  /** Profissional vinculado quando o perfil representa atuação individual ou específica. */
  professionalId?: EntityId;
  name: string;
  modelType: CareStructureModelType;
  description?: string;
  currency: 'BRL';
  active: boolean;
  remuneration: CareStructureRemunerationConfig;
  responsibilities: CareStructureExpenseResponsibilities;
  defaultDeductions: CareStructureDefaultDeductions;
  notes?: string;
}

// ============================================================================
// INCREMENTO 010-B — GESTÃO DE CUSTOS E RATEIOS
// ============================================================================

export type PricingCostNature =
  | 'custo_fixo'
  | 'custo_variavel'
  | 'custo_direto'
  | 'custo_indireto'
  | 'custo_compartilhado'
  | 'despesa_proporcional_receita'
  | 'investimento'
  | 'depreciacao_economica';

export type FixedCostCategory =
  | 'aluguel'
  | 'condominio'
  | 'energia'
  | 'agua'
  | 'internet'
  | 'telefonia'
  | 'equipe_administrativa'
  | 'equipe_auxiliar'
  | 'servicos_contabeis'
  | 'marketing_recorrente'
  | 'softwares'
  | 'manutencao'
  | 'limpeza'
  | 'seguros'
  | 'depreciacao_estimada'
  | 'remuneracao_fixa_profissional'
  | 'outros';

export type CostPeriodicity = 'mensal' | 'trimestral' | 'semestral' | 'anual';

export type CostRecordOrigin = 'manual' | 'financeiro_importado';

export type SharedCostAllocationMethod =
  | 'manual_percentual'
  | 'horas_produtivas'
  | 'divisao_igualitaria'
  | 'criterio_personalizado';

export type AllocationTargetType =
  | 'profile'
  | 'professional'
  | 'specialty'
  | 'unit'
  | 'cost_center';

export type ProfessionalRemunerationKind =
  | 'nenhuma'
  | 'pro_labore_fixo'
  | 'honorario_hora'
  | 'honorario_procedimento'
  | 'comissao_receita'
  | 'repasse_contratual';

export interface SharedCostAllocationSlice {
  id: EntityId;
  targetType: AllocationTargetType;
  targetId: EntityId;
  targetLabel: string;
  /** Percentual em basis points (0..10000 = 0%..100%). */
  percentageBp: BasisPoints;
}

export interface PricingCostItem extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId?: EntityId;
  /** Quando definido e sem rateio compartilhado, aloca 100% para este perfil econômico. */
  profileId?: EntityId;
  costCenterId?: EntityId;
  category: FixedCostCategory;
  nature: PricingCostNature;
  description: string;
  /** Valor na periodicidade informada, em centavos inteiros. */
  amountCents: MoneyCents;
  periodicity: CostPeriodicity;
  /** Equivalência mensal para planejamento econômico (não representa desembolso de caixa). */
  monthlyEquivalentCents: MoneyCents;
  /** Data civil de vigência (YYYY-MM-DD). */
  effectiveDate: string;
  origin: CostRecordOrigin;
  /** Rastreamento quando importado seletivamente do financeiro. */
  importedCategoryId?: EntityId;
  importedPeriodStart?: string;
  importedPeriodEnd?: string;
  importedPayableIds?: EntityId[];
  responsibility: ExpenseResponsibilityParty;
  /**
   * Controle explícito se o item entra no custo operacional mensal de precificação.
   * Investimentos, retiradas pessoais ou despesas de terceiros não entram automaticamente.
   */
  includeInOperationalCost: boolean;
  remunerationKind: ProfessionalRemunerationKind;
  professionalId?: EntityId;
  isSharedCost: boolean;
  allocationMethod?: SharedCostAllocationMethod;
  allocationCriterionNote?: string;
  allocations?: SharedCostAllocationSlice[];
  active: boolean;
  notes?: string;
}

// ============================================================================
// INCREMENTO 010-C — CAPACIDADE PRODUTIVA E HORA CLÍNICA
// ============================================================================

export type OccupancyScenarioKind =
  | 'conservador'
  | 'esperado'
  | 'otimista'
  | 'personalizado';

export interface ProductiveCapacityConfig extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  profileId: EntityId;
  monthlyWorkingDays: number;
  dailyAvailableHours: number;
  /**
   * Quando true, dailyAvailableHours * monthlyWorkingDays já exclui intervalos
   * não produtivos e tempo administrativo (não descontar duas vezes).
   */
  hoursAlreadyNetOfBreaks: boolean;
  monthlyNonProductiveHours: number;
  monthlyAdminHours: number;
  conservativeOccupancyBp: BasisPoints;
  expectedOccupancyBp: BasisPoints;
  optimisticOccupancyBp: BasisPoints;
  customOccupancyBp: BasisPoints;
  activeScenario: OccupancyScenarioKind;
  useScheduleReference: boolean;
  notes?: string;
}

// ============================================================================
// INCREMENTO 010-D — MATERIAIS E FICHAS TÉCNICAS DE PROCEDIMENTOS
// ============================================================================

export type PricingMaterialCategory =
  | 'material_clinico'
  | 'insumo'
  | 'implante'
  | 'componente_protetico'
  | 'biomaterial'
  | 'membrana'
  | 'descartavel'
  | 'instrumental'
  | 'esterilizacao'
  | 'outro';

export interface PricingMaterialItem extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  name: string;
  category: PricingMaterialCategory;
  purchaseUnit: string;
  /** Quantidade adquirida na unidade de compra (aceita frações positivas). */
  purchaseQuantity: number;
  purchaseTotalCents: MoneyCents;
  usageUnit: string;
  /**
   * Quantas unidades de utilização existem em 1 unidade de compra.
   * Ex.: compra em "caixa" (purchaseQuantity = 1), uso em "unidade", conversionFactor = 100
   * OU compra em "unidade" (purchaseQuantity = 100), uso em "unidade", conversionFactor = 1.
   */
  conversionFactor: number;
  /** Perda estimada padrão em basis points (ex.: 500 = 5%). */
  defaultLossBp: BasisPoints;
  /** Preparação estrutural para futura integração com estoque sem criar estoque paralelo. */
  futureStockItemCode?: string;
  /** Vínculo direto ao catálogo central de produtos do módulo de Estoque (Pacote 012-G). */
  inventoryProductId?: EntityId;
  active: boolean;
  notes?: string;
}

export type TechnicalSheetItemKind =
  | 'material'
  | 'equipamento'
  | 'servico_terceirizado'
  | 'equipe_auxiliar'
  | 'taxa_sala'
  | 'taxa_hospitalar'
  | 'laboratorio'
  | 'aluguel_direto'
  | 'outro_direto';

export interface TechnicalSheetLineItem {
  id: EntityId;
  kind: TechnicalSheetItemKind;
  materialId?: EntityId;
  /** Produto centralizado do catálogo de estoque (Pacote 012-G). */
  inventoryProductId?: EntityId;
  /** Variante específica do catálogo de estoque, quando aplicável. */
  inventoryVariantId?: EntityId;
  description: string;
  quantity: number;
  unitLabel: string;
  /** Custo unitário de referência em centavos (para itens manuais) ou derivado do material. */
  unitCostCents: MoneyCents;
  lossBp: BasisPoints;
  /** Custo total calculado para este item na ficha, em centavos inteiros. */
  computedCostCents: MoneyCents;
  /**
   * Quando true, o paciente paga o item diretamente a terceiros (hospital, laboratório, fornecedor).
   * Não é contabilizado como receita ou despesa própria do profissional, mas entra no custo total ao paciente.
   */
  paidDirectlyByPatientToThirdParty: boolean;
  responsibility: ExpenseResponsibilityParty;
  isVariableCost: boolean;
  notes?: string;
}

export interface ProcedureTechnicalSheet extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  procedureId: EntityId;
  profileId: EntityId;
  professionalId?: EntityId;
  techniqueLabel: string;
  versionNumber: number;
  previousVersionId?: EntityId;
  isCurrentVersion: boolean;
  estimatedDurationMinutes: number;
  /** Aluguel por hora/turno diretamente atribuível quando NÃO incluído no custo fixo da hora clínica. */
  directStructureRentalCents: MoneyCents;
  /** Remuneração profissional fixa adicional por procedimento (somente se não contabilizada no custo fixo ou comissão). */
  additionalProfessionalRemunerationCents: MoneyCents;
  items: TechnicalSheetLineItem[];
  notes?: string;
  active: boolean;
}

// ============================================================================
// INCREMENTO 010-E & 010-F — MOTOR DE PRECIFICAÇÃO E SIMULAÇÕES
// ============================================================================

export type ProportionalDeductionKind =
  | 'tributo'
  | 'taxa_cartao'
  | 'antecipacao'
  | 'comissao'
  | 'repasse_clinica'
  | 'inadimplencia'
  | 'outro';

export interface ProportionalDeductionRule {
  id: EntityId;
  label: string;
  kind: ProportionalDeductionKind;
  rateBp: BasisPoints;
  base: ProportionalDeductionBase;
  active: boolean;
}

export type PricingSnapshotStatus = 'rascunho' | 'aprovada' | 'arquivada';

export interface PricingCalculationMemory {
  hourlyFixedCostCents: MoneyCents;
  durationMinutes: number;
  allocatedFixedCostCents: MoneyCents;
  directVariableCostCents: MoneyCents;
  directStructureRentalCents: MoneyCents;
  additionalRemunerationCents: MoneyCents;
  totalEstimatedCostCents: MoneyCents;
  thirdPartyPatientCostCents: MoneyCents;
  effectiveDeductionRateBp: BasisPoints;
  targetMarginBp: BasisPoints;
  coveragePriceCents: MoneyCents;
  targetPriceCents: MoneyCents;
  deductionsAtTargetCents: Array<{
    id: string;
    label: string;
    kind: ProportionalDeductionKind;
    base: ProportionalDeductionBase;
    rateBp: BasisPoints;
    baseAmountCents: MoneyCents;
    amountCents: MoneyCents;
  }>;
  totalDeductionsAtTargetCents: MoneyCents;
  contributionMarginAtTargetCents: MoneyCents;
  contributionMarginOnGrossBp: BasisPoints;
  operatingResultAtTargetCents: MoneyCents;
  operatingMarginOnGrossBp: BasisPoints;
  markupMultiplier: number;
  costMarkupPercentBp: BasisPoints;
  /** Separação explícita de componentes econômicos (I008): fixos, variáveis, renda profissional e lucro do negócio. */
  fixedCostComponentCents?: MoneyCents;
  variableCostComponentCents?: MoneyCents;
  professionalIncomeAtTargetCents?: MoneyCents;
  businessProfitAtTargetCents?: MoneyCents;
  defaultRiskAtTargetCents?: MoneyCents;
  /** Avaliação explícita de preço de trabalho (working price) comparado ao equilíbrio e ao preço-alvo. */
  workingPriceCents?: MoneyCents;
  workingPriceDeductionsCents?: MoneyCents;
  workingPriceContributionMarginCents?: MoneyCents;
  workingPriceContributionMarginBp?: BasisPoints;
  workingPriceOperatingResultCents?: MoneyCents;
  workingPriceOperatingMarginBp?: BasisPoints;
  professionalIncomeAtWorkingCents?: MoneyCents;
  businessProfitAtWorkingCents?: MoneyCents;
  defaultRiskAtWorkingCents?: MoneyCents;
  warnings: string[];
  assumptions: string[];
}

export interface PricingCalculationSnapshot extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  procedureId: EntityId;
  procedureCodeSnapshot: string;
  procedureNameSnapshot: string;
  profileId: EntityId;
  profileNameSnapshot: string;
  technicalSheetId: EntityId;
  technicalSheetVersionSnapshot: number;
  professionalId?: EntityId;
  status: PricingSnapshotStatus;
  approvedAt?: string;
  approvedPriceCents: MoneyCents;
  currentReferencePriceCents?: MoneyCents;
  occupancyScenario: OccupancyScenarioKind;
  occupancyBpSnapshot: BasisPoints;
  deductionsSnapshot: ProportionalDeductionRule[];
  memory: PricingCalculationMemory;
  notes?: string;
}

export type NegotiationDiscountMode = 'value' | 'percent';

export type NegotiationMarginZone =
  | 'acima_alvo'
  | 'abaixo_alvo'
  | 'abaixo_cobertura'
  | 'abaixo_variavel';

export interface PricingSimulationScenario extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  name: string;
  procedureId: EntityId;
  profileId: EntityId;
  technicalSheetId?: EntityId;
  durationMinutes: number;
  occupancyBp: BasisPoints;
  directVariableCostCents: MoneyCents;
  directStructureRentalCents: MoneyCents;
  additionalRemunerationCents: MoneyCents;
  listPriceCents: MoneyCents;
  discountMode: NegotiationDiscountMode;
  discountValueCents: MoneyCents;
  discountBp: BasisPoints;
  negotiatedPriceCents: MoneyCents;
  paymentMethodId?: EntityId;
  paymentMethodLabel: string;
  installmentsCount: number;
  processingFeeBp: BasisPoints;
  anticipationFeeBp: BasisPoints;
  taxRateBp: BasisPoints;
  clinicShareBp: BasisPoints;
  commissionBp: BasisPoints;
  targetMarginBp: BasisPoints;
  coveragePriceCents: MoneyCents;
  targetPriceCents: MoneyCents;
  contributionMarginCents: MoneyCents;
  contributionMarginBp: BasisPoints;
  operatingResultCents: MoneyCents;
  operatingMarginBp: BasisPoints;
  marginZone: NegotiationMarginZone;
  notes?: string;
}

// ============================================================================
// CONFIGURAÇÕES GERAIS DE PRECIFICAÇÃO
// ============================================================================

export interface PricingModuleSettings {
  defaultTaxRateBp: BasisPoints;
  defaultTargetMarginBp: BasisPoints;
  defaultLossBp: BasisPoints;
  defaultOccupancyBp: BasisPoints;
  /** Limiar abaixo do qual procedimentos são sinalizados com margem insuficiente (em basis points). */
  lowMarginAlertThresholdBp: BasisPoints;
  roundingPolicy: 'ceil_cent';
  updatedAt: string;
}
