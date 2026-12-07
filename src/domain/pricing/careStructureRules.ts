import { isSafeMoneyCents } from '@/src/domain/financialMath';
import {
  CareStructureDefaultDeductions,
  CareStructureExpenseResponsibilities,
  CareStructureModelType,
  CareStructureProfile,
  CareStructureRemunerationConfig,
  ExpenseResponsibilityParty,
  MoneyCents,
  ProportionalDeductionBase,
  ProportionalDeductionKind,
  RemunerationContractMode,
} from '@/src/types/models';

export const CARE_STRUCTURE_MODEL_LABELS: Record<CareStructureModelType, string> = {
  clinica_propria: 'Clínica própria',
  consultorio_proprio: 'Consultório próprio',
  consultorio_alugado_hora: 'Consultório alugado por hora',
  consultorio_alugado_turno: 'Consultório alugado por turno',
  clinica_parceira: 'Clínica parceira',
  hospital: 'Hospital',
  atendimento_domiciliar: 'Atendimento domiciliar',
  outro: 'Outro',
};

export const REMUNERATION_MODE_LABELS: Record<RemunerationContractMode, string> = {
  receita_integral_propria: 'Receita integral própria',
  aluguel_fixo_periodo: 'Aluguel fixo por período',
  aluguel_por_hora: 'Aluguel por hora',
  repasse_percentual_clinica: 'Repasse percentual à clínica',
  honorario_fixo_recebido: 'Honorário fixo recebido',
  honorario_por_procedimento: 'Honorário por procedimento',
  combinacao_fixo_variavel: 'Combinação de custos fixos e variáveis',
};

export const EXPENSE_RESPONSIBILITY_LABELS: Record<ExpenseResponsibilityParty, string> = {
  profissional: 'Profissional',
  clinica: 'Clínica',
  hospital: 'Hospital',
  terceiros: 'Terceiros',
  compartilhada: 'Compartilhada',
};

export const PROPORTIONAL_BASE_LABELS: Record<ProportionalDeductionBase, string> = {
  gross_revenue: 'Receita bruta (valor cobrado)',
  net_after_discount: 'Receita líquida após desconto',
  net_after_card_fees: 'Receita líquida após taxas de cartão',
  net_after_clinic_share: 'Receita líquida após repasse à clínica',
};

export const VALID_PROPORTIONAL_DEDUCTION_BASES: readonly ProportionalDeductionBase[] = [
  'gross_revenue',
  'net_after_discount',
  'net_after_card_fees',
  'net_after_clinic_share',
];

export const PROPORTIONAL_DEDUCTION_KIND_LABELS: Record<ProportionalDeductionKind, string> = {
  tributo: 'Tributos proporcionais',
  taxa_cartao: 'Taxa de cartão / pagamento',
  antecipacao: 'Antecipação de recebíveis',
  comissao: 'Comissão / remuneração variável',
  repasse_clinica: 'Repasse contratual à clínica',
  inadimplencia: 'Risco de inadimplência',
  outro: 'Outra dedução proporcional',
};

export function createDefaultExpenseResponsibilities(
  modelType: CareStructureModelType
): CareStructureExpenseResponsibilities {
  if (modelType === 'hospital') {
    return {
      structureRent: 'hospital',
      utilitiesAndOps: 'hospital',
      adminTeam: 'hospital',
      clinicalMaterials: 'hospital',
      surgicalMaterials: 'terceiros',
      labServices: 'terceiros',
      hospitalFees: 'hospital',
      cardFees: 'hospital',
      taxes: 'profissional',
      equipmentDepreciation: 'hospital',
    };
  }
  if (modelType === 'clinica_parceira') {
    return {
      structureRent: 'clinica',
      utilitiesAndOps: 'clinica',
      adminTeam: 'clinica',
      clinicalMaterials: 'compartilhada',
      surgicalMaterials: 'profissional',
      labServices: 'profissional',
      hospitalFees: 'terceiros',
      cardFees: 'clinica',
      taxes: 'profissional',
      equipmentDepreciation: 'clinica',
    };
  }
  if (modelType === 'consultorio_alugado_hora' || modelType === 'consultorio_alugado_turno') {
    return {
      structureRent: 'profissional',
      utilitiesAndOps: 'clinica',
      adminTeam: 'clinica',
      clinicalMaterials: 'profissional',
      surgicalMaterials: 'profissional',
      labServices: 'profissional',
      hospitalFees: 'terceiros',
      cardFees: 'profissional',
      taxes: 'profissional',
      equipmentDepreciation: 'clinica',
    };
  }
  return {
    structureRent: 'clinica',
    utilitiesAndOps: 'clinica',
    adminTeam: 'clinica',
    clinicalMaterials: 'clinica',
    surgicalMaterials: 'clinica',
    labServices: 'clinica',
    hospitalFees: 'terceiros',
    cardFees: 'clinica',
    taxes: 'clinica',
    equipmentDepreciation: 'clinica',
  };
}

export function createDefaultDeductionsForModel(
  modelType: CareStructureModelType
): CareStructureDefaultDeductions {
  if (modelType === 'clinica_parceira') {
    return {
      taxRateBp: 600,
      taxBase: 'net_after_clinic_share',
      cardFeeRateBp: 0,
      cardFeeBase: 'gross_revenue',
      commissionRateBp: 0,
      commissionBase: 'gross_revenue',
      clinicRepasseRateBp: 3000,
      clinicRepasseBase: 'gross_revenue',
      otherProportionalRateBp: 0,
      otherProportionalBase: 'gross_revenue',
      targetMarginBp: 2500,
    };
  }
  if (modelType === 'hospital') {
    return {
      taxRateBp: 600,
      taxBase: 'gross_revenue',
      cardFeeRateBp: 0,
      cardFeeBase: 'gross_revenue',
      commissionRateBp: 0,
      commissionBase: 'gross_revenue',
      clinicRepasseRateBp: 0,
      clinicRepasseBase: 'gross_revenue',
      otherProportionalRateBp: 0,
      otherProportionalBase: 'gross_revenue',
      targetMarginBp: 3000,
    };
  }
  return {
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
  };
}

/**
 * Determina se uma despesa com dada responsabilidade entra no custo próprio
 * analisado pelo perfil econômico.
 * Regra explícita (Pacote 010): despesas suportadas integralmente por terceiros
 * (ou por hospital/clínica parceira quando o perfil representa atuação autônoma
 * por honorário) não são incluídas automaticamente como custo próprio.
 */
export function isExpenseBorneByProfile(
  profile: Pick<CareStructureProfile, 'modelType' | 'remuneration'>,
  party: ExpenseResponsibilityParty
): boolean {
  if (party === 'terceiros') return false;
  if (party === 'compartilhada') return true;
  if (party === 'hospital') return false;

  const isClinicEntityProfile =
    profile.modelType === 'clinica_propria' ||
    profile.modelType === 'consultorio_proprio';

  if (isClinicEntityProfile) {
    return party === 'clinica' || party === 'profissional';
  }

  // Perfil de atuação individual em consultório alugado, clínica parceira, hospital ou domicílio:
  // somente despesas de responsabilidade do profissional ou compartilhadas entram no custo próprio.
  return party === 'profissional';
}

/**
 * Calcula a receita própria reconhecida pelo perfil econômico frente ao valor total
 * cobrado do paciente pelo estabelecimento (Teste 14).
 *
 * Exemplo (Teste 14): procedimento em clínica parceira com valor total cobrado de
 * R$ 2.000,00 pela clínica e honorário contratado de R$ 500,00 para o profissional:
 * a receita própria do profissional é R$ 500,00, e NÃO R$ 2.000,00.
 */
export interface ProfileRecognizedRevenueResult {
  grossChargedToPatientCents: MoneyCents;
  profileOwnRevenueCents: MoneyCents;
  thirdPartyRetainedCents: MoneyCents;
  isOwnRevenueModel: boolean;
  explanation: string;
}

export function resolveProfileOwnRevenue(
  profile: Pick<CareStructureProfile, 'name' | 'modelType' | 'remuneration'>,
  grossChargedToPatientCents: MoneyCents,
  overrideProcedureHonorariumCents?: MoneyCents
): ProfileRecognizedRevenueResult {
  const safeGross = Math.max(0, Math.round(grossChargedToPatientCents));
  const { mode, isOwnRevenue, perProcedureHonorariumCents } = profile.remuneration;

  if (!isOwnRevenue || mode === 'honorario_por_procedimento' || mode === 'honorario_fixo_recebido') {
    const honorarium =
      overrideProcedureHonorariumCents !== undefined
        ? Math.max(0, Math.round(overrideProcedureHonorariumCents))
        : mode === 'honorario_por_procedimento'
          ? Math.max(0, Math.round(perProcedureHonorariumCents ?? 0))
          : 0;

    return {
      grossChargedToPatientCents: safeGross,
      profileOwnRevenueCents: honorarium,
      thirdPartyRetainedCents: Math.max(0, safeGross - honorarium),
      isOwnRevenueModel: false,
      explanation:
        mode === 'honorario_fixo_recebido'
          ? `Perfil "${profile.name}" opera por honorário fixo recebido: o faturamento bruto da instituição (${safeGross} centavos) não é reconhecido automaticamente como receita própria.`
          : `Perfil "${profile.name}" opera por honorário por procedimento: reconhece apenas o honorário próprio contratado e não o valor integral cobrado pelo estabelecimento.`,
    };
  }

  return {
    grossChargedToPatientCents: safeGross,
    profileOwnRevenueCents: safeGross,
    thirdPartyRetainedCents: 0,
    isOwnRevenueModel: true,
    explanation: `Perfil "${profile.name}" reconhece a receita própria bruta do atendimento (sujeita às deduções proporcionais configuradas).`,
  };
}

export interface CareStructureValidationInput {
  name: string;
  locationName: string;
  modelType: CareStructureModelType;
  remuneration: CareStructureRemunerationConfig;
  defaultDeductions: CareStructureDefaultDeductions;
}

export function validateCareStructureInput(
  input: CareStructureValidationInput
): Record<string, string> {
  const errors: Record<string, string> = {};

  if (!input.name.trim()) {
    errors.name = 'Informe o nome do perfil econômico.';
  }
  if (!input.locationName.trim()) {
    errors.locationName = 'Informe o estabelecimento/local físico de atendimento.';
  }

  const checkMoney = (val: number | undefined, key: string, label: string) => {
    if (val === undefined) return;
    if (!isSafeMoneyCents(val) || val < 0) {
      errors[key] = `${label} deve ser um valor monetário válido não negativo.`;
    }
  };

  checkMoney(input.remuneration.rentalFixedMonthlyCents, 'rentalFixedMonthlyCents', 'Aluguel fixo mensal');
  checkMoney(input.remuneration.rentalHourlyCents, 'rentalHourlyCents', 'Aluguel por hora');
  checkMoney(input.remuneration.rentalShiftCents, 'rentalShiftCents', 'Aluguel por turno');
  checkMoney(input.remuneration.fixedHonorariumMonthlyCents, 'fixedHonorariumMonthlyCents', 'Honorário fixo mensal');
  checkMoney(input.remuneration.perProcedureHonorariumCents, 'perProcedureHonorariumCents', 'Honorário por procedimento');

  if (
    input.remuneration.shiftDurationHours !== undefined &&
    (!Number.isFinite(input.remuneration.shiftDurationHours) ||
      input.remuneration.shiftDurationHours <= 0 ||
      input.remuneration.shiftDurationHours > 24)
  ) {
    errors.shiftDurationHours = 'A duração do turno deve estar entre 0,5 e 24 horas.';
  }

  const checkBp = (bp: number | undefined, key: string, label: string, maxBp = 9999) => {
    if (bp === undefined) return;
    if (!Number.isFinite(bp) || bp < 0 || bp > maxBp) {
      errors[key] = `${label} deve estar entre 0% e ${(maxBp / 100).toFixed(2)}%.`;
    }
  };

  checkBp(input.remuneration.clinicShareRateBp, 'clinicShareRateBp', 'Repasse percentual à clínica');
  checkBp(input.defaultDeductions.taxRateBp, 'taxRateBp', 'Tributos proporcionais');
  checkBp(input.defaultDeductions.cardFeeRateBp, 'cardFeeRateBp', 'Taxa de cartão padrão');
  checkBp(input.defaultDeductions.commissionRateBp, 'commissionRateBp', 'Comissão padrão');
  checkBp(input.defaultDeductions.clinicRepasseRateBp, 'clinicRepasseRateBp', 'Repasse à clínica');
  checkBp(input.defaultDeductions.otherProportionalRateBp, 'otherProportionalRateBp', 'Outras despesas proporcionais');
  checkBp(input.defaultDeductions.defaultRiskRateBp, 'defaultRiskRateBp', 'Risco de inadimplência', 9500);
  checkBp(input.defaultDeductions.targetMarginBp, 'targetMarginBp', 'Margem-alvo padrão', 9500);

  const checkBase = (base: ProportionalDeductionBase | undefined, key: string, label: string) => {
    if (base === undefined) return;
    if (!VALID_PROPORTIONAL_DEDUCTION_BASES.includes(base)) {
      errors[key] = `Base de cálculo inválida para ${label}.`;
    }
  };
  checkBase(input.defaultDeductions.taxBase, 'taxBase', 'tributos');
  checkBase(input.defaultDeductions.cardFeeBase, 'cardFeeBase', 'taxa de cartão');
  checkBase(input.defaultDeductions.commissionBase, 'commissionBase', 'comissão');
  checkBase(input.defaultDeductions.clinicRepasseBase, 'clinicRepasseBase', 'repasse à clínica');
  checkBase(input.defaultDeductions.otherProportionalBase, 'otherProportionalBase', 'outras despesas');
  checkBase(input.defaultDeductions.defaultRiskBase, 'defaultRiskBase', 'risco de inadimplência');

  return errors;
}
