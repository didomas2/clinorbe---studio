import { isValidCivilDate } from '@/src/lib/date';
import { deriveInstallmentStatus } from '@/src/domain/receivablesRules';
import type {
  AuthorizationItem,
  AuthorizationRequest,
  AuthorizationStatus,
  BillingBatch,
  CommissionEntry,
  ContractualPriceEntry,
  EligibilityStatus,
  EligibilityVerification,
  EntityId,
  FeeCalculationRecord,
  GlosaAppeal,
  GlosaRecord,
  GuideFlowType,
  GuideItem,
  GuideStatus,
  InsuranceGuide,
  InsuranceModuleSettings,
  InsuranceOperator,
  InsurancePlan,
  InsuranceReconciliationRecord,
  MoneyCents,
  PatientInsurance,
  PricingCalculationSnapshot,
  ProcedureCatalogItem,
  ProcedureExecutionRecord,
  ReceiptRecord,
  ReceivableInstallment,
  ReceivableTitle,
  ReconciliationInstallmentAllocation,
  ServiceLocation,
  TissFutureGuideMapping,
} from '@/src/types/models';

// ============================================================================
// HEALTHTECH — REGRAS DE DOMÍNIO PURAS: CONVÊNIOS E FATURAMENTO (PACOTE 018)
// Cálculos determinísticos em centavos inteiros (MoneyCents), zero IA,
// sem transmissão real TISS e sem declaração indevida de conformidade ANS.
// ============================================================================

export const DEMO_GUIDE_PRINT_DISCLAIMER =
  'Documento demonstrativo — não homologado para envio TISS.';

export const TISS_XML_UNAVAILABLE_NOTICE =
  'Esquemas XSD oficiais da ANS não embarcados nesta versão demonstrativa. A visualização abaixo é um exemplo sintético estrutural e a transmissão oficial permanece desabilitada.';

export const MANUAL_INSURANCE_WORKFLOW_DISCLAIMER =
  'Fluxo manual/demonstrativo: verificação de elegibilidade, envio de lotes e retornos de operadora são registrados manualmente, sem conectividade externa nem homologação TISS/ANS.';

export function mapGuideFlowToTissFutureType(flowType: GuideFlowType): TissFutureGuideMapping {
  switch (flowType) {
    case 'consulta_medica':
      return 'TISS_CONSULTA';
    case 'tratamento_odontologico':
      return 'TISS_ODONTOLOGICO';
    case 'procedimento_ambulatorial':
    case 'exame':
      return 'TISS_SP_SADT';
    case 'procedimento_cirurgico':
      return 'TISS_RESUMO_INTERNACAO';
    case 'honorario_profissional':
      return 'TISS_HONORARIOS';
    case 'materiais_medicamentos':
      return 'TISS_OUTRAS_DESPESAS';
    default:
      return 'NAO_MAPEADO';
  }
}

/**
 * Resolve o preço contratual vigente para uma data de execução respeitando especificidade:
 * (operadora + plano + profissional + unidade) > (operadora + plano) > (operadora geral).
 * Alterar preços em vigência posterior NUNCA altera snapshots já congelados em guias anteriores.
 */
export function resolveActiveContractualPrice(input: {
  entries: readonly ContractualPriceEntry[];
  organizationId: EntityId;
  operatorId: EntityId;
  planId?: EntityId;
  procedureId: EntityId;
  professionalId?: EntityId;
  serviceLocationId?: EntityId;
  executionDate: string;
}): ContractualPriceEntry | null {
  const candidates = input.entries.filter((entry) => {
    if (!entry.active) return false;
    if (entry.organizationId !== input.organizationId) return false;
    if (entry.operatorId !== input.operatorId) return false;
    if (entry.procedureId !== input.procedureId) return false;
    if (entry.planId && input.planId && entry.planId !== input.planId) return false;
    if (entry.planId && !input.planId) return false;
    if (entry.professionalId && input.professionalId && entry.professionalId !== input.professionalId) {
      return false;
    }
    if (
      entry.serviceLocationId &&
      input.serviceLocationId &&
      entry.serviceLocationId !== input.serviceLocationId
    ) {
      return false;
    }
    if (input.executionDate < entry.effectiveFrom) return false;
    if (entry.effectiveTo && input.executionDate > entry.effectiveTo) return false;
    return true;
  });

  if (candidates.length === 0) return null;

  const score = (e: ContractualPriceEntry): number => {
    let s = 0;
    if (e.planId) s += 8;
    if (e.professionalId) s += 4;
    if (e.serviceLocationId) s += 2;
    return s;
  };

  return [...candidates].sort((a, b) => {
    const diffScore = score(b) - score(a);
    if (diffScore !== 0) return diffScore;
    if (a.effectiveFrom !== b.effectiveFrom) return b.effectiveFrom.localeCompare(a.effectiveFrom);
    return b.versionNumber - a.versionNumber;
  })[0];
}

/**
 * Calcula separação financeira estrita entre responsabilidade da operadora e coparticipação do paciente
 * sem duplicidade de valores: operadora + paciente = valor contratual total.
 */
export function computeFinancialResponsibilitySplit(input: {
  totalContractualCents: MoneyCents;
  explicitOperatorShareCents?: MoneyCents;
  explicitPatientCopaymentCents?: MoneyCents;
  plan?: Pick<InsurancePlan, 'hasCopayment' | 'defaultCopaymentPercentBp' | 'defaultCopaymentFixedCents'>;
}): {
  valid: boolean;
  error?: string;
  operatorShareCents: MoneyCents;
  patientCopaymentCents: MoneyCents;
  totalCents: MoneyCents;
} {
  const total = Math.max(0, Math.round(input.totalContractualCents));

  if (
    input.explicitOperatorShareCents !== undefined ||
    input.explicitPatientCopaymentCents !== undefined
  ) {
    const opShare =
      input.explicitOperatorShareCents !== undefined
        ? Math.round(input.explicitOperatorShareCents)
        : total - Math.round(input.explicitPatientCopaymentCents ?? 0);
    const patShare =
      input.explicitPatientCopaymentCents !== undefined
        ? Math.round(input.explicitPatientCopaymentCents)
        : total - opShare;

    if (opShare < 0 || patShare < 0) {
      return {
        valid: false,
        error: 'Responsabilidade da operadora e coparticipação do paciente não podem ser negativas.',
        operatorShareCents: 0,
        patientCopaymentCents: 0,
        totalCents: total,
      };
    }
    if (opShare + patShare !== total) {
      return {
        valid: false,
        error: `A soma da responsabilidade da operadora (${opShare}) e do paciente (${patShare}) deve ser exatamente igual ao valor contratual (${total}).`,
        operatorShareCents: opShare,
        patientCopaymentCents: patShare,
        totalCents: total,
      };
    }
    return {
      valid: true,
      operatorShareCents: opShare,
      patientCopaymentCents: patShare,
      totalCents: total,
    };
  }

  let copay = 0;
  if (input.plan?.hasCopayment) {
    if (input.plan.defaultCopaymentFixedCents && input.plan.defaultCopaymentFixedCents > 0) {
      copay = Math.min(total, Math.round(input.plan.defaultCopaymentFixedCents));
    } else if (input.plan.defaultCopaymentPercentBp && input.plan.defaultCopaymentPercentBp > 0) {
      copay = Math.min(total, Math.round((total * input.plan.defaultCopaymentPercentBp) / 10000));
    }
  }

  return {
    valid: true,
    operatorShareCents: total - copay,
    patientCopaymentCents: copay,
    totalCents: total,
  };
}

// ============================================================================
// 018-C: IMPORTAÇÃO CSV DE TABELA CONTRATUAL (PRÉVIA + VALIDAÇÃO)
// ============================================================================

export interface ContractualCsvPreviewRow {
  lineNumber: number;
  procedureCodeOrName: string;
  matchedProcedureId?: EntityId;
  matchedProcedureName?: string;
  unitValueCents: MoneyCents;
  operatorShareCents?: MoneyCents;
  patientCopaymentCents?: MoneyCents;
  requiresAuthorization: boolean;
  effectiveFrom: string;
  valid: boolean;
  errors: string[];
}

function parseBrMoneyToCents(raw: string): number {
  const cleaned = raw.trim().replace(/^R\$\s*/i, '').replace(/\s+/g, '');
  if (!cleaned) return Number.NaN;
  const normalized =
    cleaned.includes(',') && cleaned.includes('.')
      ? cleaned.replace(/\./g, '').replace(',', '.')
      : cleaned.includes(',')
        ? cleaned.replace(',', '.')
        : cleaned;
  const num = Number(normalized);
  if (!Number.isFinite(num) || num < 0) return Number.NaN;
  return Math.round(num * 100);
}

/**
 * Analisa CSV de tabela contratual (separador `;` ou `,`) sem gravar nada até confirmação explícita.
 * Colunas esperadas: procedimento;valor_unitario;coparticipacao;exige_autorizacao;vigencia_inicio
 */
export function parseContractualTableCsvPreview(
  csvText: string,
  procedures: readonly ProcedureCatalogItem[],
  defaultEffectiveFrom: string
): { rows: ContractualCsvPreviewRow[]; validCount: number; invalidCount: number } {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const rows: ContractualCsvPreviewRow[] = [];
  const startIndex =
    lines.length > 0 && /procedimento|codigo|valor/i.test(lines[0]) ? 1 : 0;

  for (let i = startIndex; i < lines.length; i++) {
    const rawLine = lines[i];
    const separator = rawLine.includes(';') ? ';' : ',';
    const cols = rawLine.split(separator).map((c) => c.trim().replace(/^"|"$/g, ''));
    const errors: string[] = [];

    const procKey = cols[0] ?? '';
    const unitCents = parseBrMoneyToCents(cols[1] ?? '');
    const copayRaw = cols[2] ?? '';
    const copayCents = copayRaw ? parseBrMoneyToCents(copayRaw) : 0;
    const reqAuthRaw = (cols[3] ?? '').toLowerCase();
    const requiresAuthorization = ['sim', 's', 'true', '1', 'yes'].includes(reqAuthRaw);
    const effectiveFrom = cols[4] || defaultEffectiveFrom;

    const matched = procedures.find(
      (p) =>
        p.id === procKey ||
        p.name.toLowerCase() === procKey.toLowerCase() ||
        (p.code && p.code.toLowerCase() === procKey.toLowerCase())
    );

    if (!procKey) errors.push('Procedimento não informado.');
    else if (!matched) errors.push(`Procedimento "${procKey}" não encontrado no catálogo interno.`);

    if (Number.isNaN(unitCents) || unitCents <= 0) {
      errors.push('Valor unitário inválido.');
    }
    if (Number.isNaN(copayCents) || copayCents < 0) {
      errors.push('Coparticipação inválida.');
    }
    if (!Number.isNaN(unitCents) && !Number.isNaN(copayCents) && copayCents > unitCents) {
      errors.push('Coparticipação excede o valor contratual.');
    }
    if (!isValidCivilDate(effectiveFrom)) {
      errors.push('Data de vigência inválida (use AAAA-MM-DD).');
    }

    rows.push({
      lineNumber: i + 1,
      procedureCodeOrName: procKey,
      matchedProcedureId: matched?.id,
      matchedProcedureName: matched?.name,
      unitValueCents: Number.isNaN(unitCents) ? 0 : unitCents,
      operatorShareCents:
        !Number.isNaN(unitCents) && !Number.isNaN(copayCents)
          ? Math.max(0, unitCents - copayCents)
          : undefined,
      patientCopaymentCents: Number.isNaN(copayCents) ? 0 : copayCents,
      requiresAuthorization,
      effectiveFrom,
      valid: errors.length === 0,
      errors,
    });
  }

  return {
    rows,
    validCount: rows.filter((r) => r.valid).length,
    invalidCount: rows.filter((r) => !r.valid).length,
  };
}

// ============================================================================
// 018-D: ELEGIBILIDADE MANUAL
// ============================================================================

export function resolveEffectiveEligibilityStatus(
  verification: EligibilityVerification | undefined | null,
  todayIso: string
): {
  status: EligibilityStatus;
  expired: boolean;
  notice: string;
} {
  if (!verification) {
    return {
      status: 'nao_verificada',
      expired: false,
      notice: 'Elegibilidade ainda não verificada manualmente. Elegibilidade não substitui autorização.',
    };
  }
  if (
    verification.validUntil &&
    isValidCivilDate(verification.validUntil) &&
    verification.validUntil < todayIso &&
    verification.result === 'elegivel_conforme_resposta'
  ) {
    return {
      status: 'expirada',
      expired: true,
      notice: `Elegibilidade expirada em ${verification.validUntil}. Realize nova conferência manual.`,
    };
  }
  if (verification.result === 'expirada') {
    return {
      status: 'expirada',
      expired: true,
      notice: 'Elegibilidade registrada como expirada.',
    };
  }
  if (verification.result === 'elegivel_conforme_resposta') {
    return {
      status: 'elegivel_conforme_resposta',
      expired: false,
      notice:
        'Elegível conforme resposta manual registrada. Não garante autorização prévia nem pagamento automático.',
    };
  }
  return {
    status: verification.result,
    expired: false,
    notice: 'Verificação manual registrada com pendência ou restrição administrativa.',
  };
}

// ============================================================================
// 018-E: AUTORIZAÇÕES E CONTROLE DE UTILIZAÇÃO
// ============================================================================

export function computeAuthorizationStatusFromItems(
  items: readonly AuthorizationItem[],
  explicitStatus?: AuthorizationStatus
): AuthorizationStatus {
  if (explicitStatus === 'cancelada' || explicitStatus === 'expirada' || explicitStatus === 'rascunho') {
    return explicitStatus;
  }
  if (items.length === 0) return explicitStatus ?? 'rascunho';

  const allApprovedFull = items.every(
    (i) => i.status === 'autorizado' && i.authorizedQuantity >= i.requestedQuantity && i.authorizedQuantity > 0
  );
  if (allApprovedFull) return 'autorizada';

  const anyAuthorized = items.some((i) => i.authorizedQuantity > 0);
  const anyDeniedOrReduced = items.some(
    (i) => i.status === 'negado' || i.authorizedQuantity < i.requestedQuantity
  );
  if (anyAuthorized && anyDeniedOrReduced) {
    return 'parcialmente_autorizada';
  }

  const allDenied = items.every((i) => i.status === 'negado' || i.authorizedQuantity === 0);
  if (allDenied && items.some((i) => i.status === 'negado')) {
    return 'negada';
  }

  return explicitStatus ?? 'pendente';
}

export interface AuthorizationConsumptionCheck {
  allowed: boolean;
  expired: boolean;
  duplicateUsage: boolean;
  insufficientQuantity: boolean;
  remainingQuantity: number;
  error?: string;
  administrativePendingReason?: string;
}

export function validateAuthorizationConsumption(input: {
  authorization: AuthorizationRequest;
  authorizationItemId: EntityId;
  requestedQuantity: number;
  usageKey: string;
  referenceDate: string;
  expectedOrganizationId?: EntityId;
  expectedPatientId?: EntityId;
  expectedPatientInsuranceId?: EntityId;
  expectedOperatorId?: EntityId;
  expectedPlanId?: EntityId;
  expectedProcedureId?: EntityId;
  servicePerformed?: boolean;
}): AuthorizationConsumptionCheck {
  const {
    authorization,
    authorizationItemId,
    requestedQuantity,
    usageKey,
    referenceDate,
    expectedOrganizationId,
    expectedPatientId,
    expectedPatientInsuranceId,
    expectedOperatorId,
    expectedPlanId,
    expectedProcedureId,
    servicePerformed,
  } = input;

  if (expectedOrganizationId && authorization.organizationId !== expectedOrganizationId) {
    return {
      allowed: false,
      expired: false,
      duplicateUsage: false,
      insufficientQuantity: false,
      remainingQuantity: 0,
      error: 'Autorização pertence a outra organização.',
    };
  }

  if (expectedPatientId && authorization.patientId !== expectedPatientId) {
    return {
      allowed: false,
      expired: false,
      duplicateUsage: false,
      insufficientQuantity: false,
      remainingQuantity: 0,
      error: 'Autorização pertence a outro paciente.',
    };
  }

  if (
    expectedPatientInsuranceId &&
    authorization.patientInsuranceId !== expectedPatientInsuranceId
  ) {
    return {
      allowed: false,
      expired: false,
      duplicateUsage: false,
      insufficientQuantity: false,
      remainingQuantity: 0,
      error: 'Autorização pertence a outro convênio/vínculo do paciente.',
    };
  }

  if (expectedOperatorId && authorization.operatorId !== expectedOperatorId) {
    return {
      allowed: false,
      expired: false,
      duplicateUsage: false,
      insufficientQuantity: false,
      remainingQuantity: 0,
      error: 'Autorização pertence a outra operadora de convênio.',
    };
  }

  if (expectedPlanId && authorization.planId !== expectedPlanId) {
    return {
      allowed: false,
      expired: false,
      duplicateUsage: false,
      insufficientQuantity: false,
      remainingQuantity: 0,
      error: 'Autorização pertence a outro plano de convênio.',
    };
  }

  if (servicePerformed === false) {
    return {
      allowed: false,
      expired: false,
      duplicateUsage: false,
      insufficientQuantity: false,
      remainingQuantity: 0,
      error:
        'Procedimento ainda não realizado efetivamente: o saldo da autorização só pode ser consumido após a realização do atendimento.',
      administrativePendingReason:
        'Procedimento ainda não realizado — saldo de autorização preservado.',
    };
  }

  if (requestedQuantity <= 0) {
    return {
      allowed: false,
      expired: false,
      duplicateUsage: false,
      insufficientQuantity: false,
      remainingQuantity: 0,
      error: 'Quantidade utilizada deve ser maior que zero.',
    };
  }

  if (authorization.usageRecords.some((u) => u.usageKey === usageKey)) {
    return {
      allowed: false,
      expired: false,
      duplicateUsage: true,
      insufficientQuantity: false,
      remainingQuantity: 0,
      error: 'Utilização administrativa duplicada bloqueada para esta autorização e referência.',
    };
  }

  if (
    authorization.status === 'cancelada' ||
    authorization.status === 'negada' ||
    authorization.status === 'rascunho' ||
    authorization.status === 'solicitada' ||
    authorization.status === 'pendente'
  ) {
    return {
      allowed: false,
      expired: false,
      duplicateUsage: false,
      insufficientQuantity: true,
      remainingQuantity: 0,
      error: `Autorização indisponível para utilização administrativa (situação: ${authorization.status}).`,
      administrativePendingReason: `Autorização em situação "${authorization.status}".`,
    };
  }

  if (
    authorization.status === 'expirada' ||
    (authorization.validUntil && referenceDate > authorization.validUntil)
  ) {
    return {
      allowed: false,
      expired: true,
      duplicateUsage: false,
      insufficientQuantity: false,
      remainingQuantity: 0,
      error: `Autorização vencida em ${authorization.validUntil ?? 'data anterior'}. O registro clínico permanece preservado, mas há pendência administrativa para faturamento.`,
      administrativePendingReason: `Autorização vencida em ${authorization.validUntil ?? 'data anterior'}.`,
    };
  }

  const item = authorization.items.find((i) => i.id === authorizationItemId);
  if (!item) {
    return {
      allowed: false,
      expired: false,
      duplicateUsage: false,
      insufficientQuantity: true,
      remainingQuantity: 0,
      error: 'Item de procedimento não encontrado nesta autorização.',
      administrativePendingReason: 'Procedimento não consta na autorização vinculada.',
    };
  }

  if (expectedProcedureId && item.procedureId !== expectedProcedureId) {
    return {
      allowed: false,
      expired: false,
      duplicateUsage: false,
      insufficientQuantity: false,
      remainingQuantity: 0,
      error: `Item autorizado ("${item.procedureNameSnapshot}") pertence a um procedimento diferente do informado na guia.`,
    };
  }

  if (item.status === 'negado' || item.authorizedQuantity <= 0) {
    return {
      allowed: false,
      expired: false,
      duplicateUsage: false,
      insufficientQuantity: true,
      remainingQuantity: 0,
      error: `Item "${item.procedureNameSnapshot}" foi negado ou possui quantidade autorizada igual a zero. Autorização parcial não libera itens negados.`,
      administrativePendingReason: `Item "${item.procedureNameSnapshot}" não autorizado pela operadora.`,
    };
  }

  const remaining = Math.max(0, item.authorizedQuantity - item.usedQuantity);
  if (requestedQuantity > remaining) {
    return {
      allowed: false,
      expired: false,
      duplicateUsage: false,
      insufficientQuantity: true,
      remainingQuantity: remaining,
      error: `Quantidade autorizada insuficiente para "${item.procedureNameSnapshot}": solicitado ${requestedQuantity}, disponível ${remaining} (autorizado ${item.authorizedQuantity}, utilizado ${item.usedQuantity}).`,
      administrativePendingReason: `Saldo autorizado insuficiente (${remaining} disponível).`,
    };
  }

  return {
    allowed: true,
    expired: false,
    duplicateUsage: false,
    insufficientQuantity: false,
    remainingQuantity: remaining - requestedQuantity,
  };
}

// ============================================================================
// HT-TEC-010: IDENTIDADE CANÔNICA DO EVENTO FATURÁVEL
// ============================================================================

export function buildCanonicalBillableEventIdentity(input: {
  patientId: EntityId;
  procedureId: EntityId;
  executionDate: string;
  appointmentId?: EntityId;
  treatmentPlanId?: EntityId;
  treatmentStageId?: EntityId;
  surgicalCaseId?: EntityId;
  clinicalNoteId?: EntityId;
  executionRecordId?: EntityId;
  toothFdi?: string;
  dentalRegion?: string;
  dentalFaces?: readonly string[];
}): string {
  const tooth = (input.toothFdi?.trim() || input.dentalRegion?.trim() || '-').toUpperCase();
  const faces =
    input.dentalFaces && input.dentalFaces.length > 0
      ? Array.from(new Set(input.dentalFaces.map((f) => f.trim().toUpperCase()).filter(Boolean)))
          .sort()
          .join(',')
      : '-';

  if (input.surgicalCaseId) {
    return `event:surgical:${input.surgicalCaseId}|proc:${input.procedureId}|tooth:${tooth}|faces:${faces}`;
  }
  if (input.treatmentStageId) {
    return `event:stage:${input.treatmentStageId}|proc:${input.procedureId}|tooth:${tooth}|faces:${faces}`;
  }
  if (input.clinicalNoteId) {
    return `event:note:${input.clinicalNoteId}|proc:${input.procedureId}|tooth:${tooth}|faces:${faces}`;
  }
  if (input.executionRecordId) {
    return `event:exec:${input.executionRecordId}|proc:${input.procedureId}|tooth:${tooth}|faces:${faces}`;
  }
  if (input.appointmentId) {
    return `event:appt:${input.appointmentId}|proc:${input.procedureId}|tooth:${tooth}|faces:${faces}`;
  }
  if (input.treatmentPlanId) {
    return `event:plan:${input.treatmentPlanId}|proc:${input.procedureId}|date:${input.executionDate}|tooth:${tooth}|faces:${faces}`;
  }
  return `event:manual:${input.patientId}|proc:${input.procedureId}|date:${input.executionDate}|tooth:${tooth}|faces:${faces}`;
}

export function resolveGuideItemCanonicalKey(guide: Pick<InsuranceGuide, 'patientId' | 'appointmentId' | 'treatmentPlanId' | 'surgicalCaseId'>, item: GuideItem): string {
  if (item.canonicalEventKey && item.canonicalEventKey.trim().length > 0) {
    return item.canonicalEventKey.trim();
  }
  return buildCanonicalBillableEventIdentity({
    patientId: guide.patientId,
    procedureId: item.procedureId,
    executionDate: item.executionDate,
    appointmentId: item.appointmentId ?? guide.appointmentId,
    treatmentPlanId: item.treatmentPlanId ?? guide.treatmentPlanId,
    treatmentStageId: item.treatmentStageId,
    surgicalCaseId: item.surgicalCaseId ?? guide.surgicalCaseId,
    clinicalNoteId: item.clinicalNoteId,
    executionRecordId: item.executionRecordId,
    toothFdi: item.toothFdi,
    dentalRegion: item.dentalRegion,
    dentalFaces: item.dentalFaces,
  });
}

// ============================================================================
// HT-BUG-011: MATRIZ EXPLÍCITA DE TRANSIÇÕES DE SITUAÇÃO DAS GUIAS
// ============================================================================

export const OPERATIONAL_OR_FINANCIAL_GUIDE_STATUSES: ReadonlySet<GuideStatus> = new Set<GuideStatus>([
  'incluida_em_lote',
  'envio_informado',
  'em_analise',
  'parcialmente_aprovada',
  'aprovada',
  'parcialmente_glosada',
  'glosada',
  'paga',
  'conciliada',
]);

export const ALLOWED_GUIDE_MANUAL_TRANSITIONS: Readonly<Record<GuideStatus, readonly GuideStatus[]>> = {
  rascunho: [
    'aguardando_documentacao',
    'aguardando_autorizacao',
    'pronta_para_faturamento',
    'cancelada',
  ],
  aguardando_documentacao: [
    'rascunho',
    'aguardando_autorizacao',
    'pronta_para_faturamento',
    'cancelada',
  ],
  aguardando_autorizacao: [
    'rascunho',
    'aguardando_documentacao',
    'pronta_para_faturamento',
    'cancelada',
  ],
  pronta_para_faturamento: [
    'rascunho',
    'aguardando_documentacao',
    'aguardando_autorizacao',
    'cancelada',
  ],
  incluida_em_lote: [],
  envio_informado: ['em_analise'],
  em_analise: [],
  parcialmente_aprovada: [],
  aprovada: [],
  parcialmente_glosada: [],
  glosada: [],
  paga: [],
  conciliada: [],
  cancelada: ['rascunho'],
};

export function validateGuideStatusTransition(input: {
  guide: InsuranceGuide;
  nextStatus: GuideStatus;
  reason?: string;
  hasActiveBatch: boolean;
  hasSubmittedBatch: boolean;
  hasActiveOperatorReceivable: boolean;
  hasActiveCopaymentReceivable: boolean;
  hasActiveParentBatchReceivable: boolean;
  hasReconciliations: boolean;
  hasConsumedAuthorizationUsage: boolean;
  hasDuplicateCanonicalKeyInActiveGuides: boolean;
  allGuides: readonly InsuranceGuide[];
}): { allowed: boolean; error?: string } {
  const { guide, nextStatus } = input;
  const current = guide.status;

  if (current === nextStatus) {
    return {
      allowed: false,
      error: `A guia ${guide.guideNumber} já se encontra na situação "${current}".`,
    };
  }

  if (OPERATIONAL_OR_FINANCIAL_GUIDE_STATUSES.has(nextStatus) && nextStatus !== 'em_analise') {
    return {
      allowed: false,
      error: `A situação "${nextStatus}" não pode ser atribuída manualmente. Ela deve resultar exclusivamente das operações de lote, envio informado, retorno da operadora, glosa ou conciliação financeira.`,
    };
  }

  const allowedTargets = ALLOWED_GUIDE_MANUAL_TRANSITIONS[current] ?? [];
  if (!allowedTargets.includes(nextStatus)) {
    return {
      allowed: false,
      error: `Transição inválida para a guia ${guide.guideNumber}: não é permitido alterar diretamente de "${current}" para "${nextStatus}".`,
    };
  }

  if (nextStatus === 'em_analise' && !input.hasSubmittedBatch) {
    return {
      allowed: false,
      error: `A guia ${guide.guideNumber} só pode entrar em análise após registro formal de envio do lote correspondente.`,
    };
  }

  if (nextStatus === 'pronta_para_faturamento') {
    const elig = validateGuideForBillingEligibility(guide, input.allGuides);
    if (!elig.eligible) {
      return {
        allowed: false,
        error: `Guia não elegível para faturamento: ${elig.reasons.join(' ')}`,
      };
    }
  }

  if (nextStatus === 'cancelada') {
    if (input.hasActiveBatch) {
      return {
        allowed: false,
        error: `Não é permitido cancelar a guia ${guide.guideNumber} enquanto estiver vinculada a um lote de faturamento ativo.`,
      };
    }
    if (
      input.hasActiveOperatorReceivable ||
      input.hasActiveCopaymentReceivable ||
      input.hasActiveParentBatchReceivable
    ) {
      return {
        allowed: false,
        error: `Não é permitido cancelar a guia ${guide.guideNumber} enquanto existirem títulos financeiros ativos vinculados (operadora, lote ou coparticipação).`,
      };
    }
    if (input.hasReconciliations) {
      return {
        allowed: false,
        error: `Não é permitido cancelar a guia ${guide.guideNumber} após registros de conciliação financeira.`,
      };
    }
    if (input.hasConsumedAuthorizationUsage) {
      return {
        allowed: false,
        error: `Não é permitido cancelar a guia ${guide.guideNumber} enquanto houver consumo de saldo de autorização ativo sem estorno/regularização.`,
      };
    }
  }

  if (current === 'cancelada' && nextStatus === 'rascunho') {
    if (!input.reason?.trim() || input.reason.trim().length < 5) {
      return {
        allowed: false,
        error: 'Informe uma justificativa clara (mínimo de 5 caracteres) para reativar uma guia cancelada.',
      };
    }
    if (input.hasActiveBatch || input.hasActiveOperatorReceivable || input.hasReconciliations) {
      return {
        allowed: false,
        error: 'Não é possível reativar a guia devido a vínculos inconsistentes com lotes ou registros financeiros.',
      };
    }
    if (input.hasDuplicateCanonicalKeyInActiveGuides) {
      return {
        allowed: false,
        error:
          'Não é permitido reativar esta guia porque um ou mais eventos faturáveis já foram incluídos em outra guia ativa.',
      };
    }
  }

  return { allowed: true };
}

// ============================================================================
// HT-BUG-013: POLÍTICA DE RECONHECIMENTO FINANCEIRO (CONTAS A RECEBER)
// ============================================================================

const RECEIVABLE_ELIGIBLE_GUIDE_STATUSES: ReadonlySet<GuideStatus> = new Set<GuideStatus>([
  'pronta_para_faturamento',
  'incluida_em_lote',
  'envio_informado',
  'em_analise',
  'parcialmente_aprovada',
  'aprovada',
  'parcialmente_glosada',
  'paga',
  'conciliada',
]);

export interface ReceivableRecognitionResult {
  eligible: boolean;
  error?: string;
  presentedCents: MoneyCents;
  approvedCents?: MoneyCents;
  exigibleCents: MoneyCents;
}

export function evaluateGuideReceivableEligibility(
  guide: InsuranceGuide,
  glosas: readonly GlosaRecord[]
): ReceivableRecognitionResult {
  const presentedCents = guide.totalOperatorShareCents;

  if (!RECEIVABLE_ELIGIBLE_GUIDE_STATUSES.has(guide.status)) {
    return {
      eligible: false,
      error: `Guia ${guide.guideNumber} em situação "${guide.status}" não está elegível para geração de título a receber (guias em rascunho, aguardando documentação/autorização, integralmente glosadas ou canceladas são bloqueadas).`,
      presentedCents,
      exigibleCents: 0,
    };
  }

  if (guide.items.length === 0) {
    return {
      eligible: false,
      error: `Guia ${guide.guideNumber} não possui procedimentos vinculados.`,
      presentedCents,
      exigibleCents: 0,
    };
  }

  if (guide.items.some((it) => !it.servicePerformed)) {
    return {
      eligible: false,
      error: `Guia ${guide.guideNumber} possui procedimento(s) ainda não realizados efetivamente. Somente guias de atendimentos realizados podem gerar contas a receber.`,
      presentedCents,
      exigibleCents: 0,
    };
  }

  if (guide.administrativePendingReasons.length > 0) {
    return {
      eligible: false,
      error: `Guia ${guide.guideNumber} possui pendências administrativas bloqueantes: ${guide.administrativePendingReasons.join(' ')}`,
      presentedCents,
      exigibleCents: 0,
    };
  }

  const activeGuideGlosas = glosas.filter(
    (g) => g.guideId === guide.id && g.status !== 'cancelada'
  );

  let approvedCents: MoneyCents | undefined;
  let exigibleCents = presentedCents;

  if (activeGuideGlosas.length > 0) {
    const glosaByItemId = new Map<EntityId, GlosaRecord[]>();
    for (const gl of activeGuideGlosas) {
      const list = glosaByItemId.get(gl.guideItemId) ?? [];
      list.push(gl);
      glosaByItemId.set(gl.guideItemId, list);
    }
    let computedApproved = 0;
    for (const item of guide.items) {
      const itemGlosas = glosaByItemId.get(item.id) ?? [];
      if (itemGlosas.length > 0) {
        const totalGlosed = itemGlosas.reduce((s, g) => s + g.glosaValueCents, 0);
        const totalRecovered = itemGlosas.reduce((s, g) => s + g.recoveredValueCents, 0);
        computedApproved += Math.max(0, Math.min(item.operatorShareCents, item.operatorShareCents - totalGlosed + totalRecovered));
      } else {
        computedApproved += item.approvedValueCents ?? item.operatorShareCents;
      }
    }
    approvedCents = computedApproved;
    exigibleCents = computedApproved;
  } else if (guide.items.some((it) => it.approvedValueCents !== undefined)) {
    approvedCents = guide.items.reduce(
      (sum, it) => sum + (it.approvedValueCents ?? it.operatorShareCents),
      0
    );
    exigibleCents = approvedCents;
  }

  if (exigibleCents <= 0) {
    return {
      eligible: false,
      error: `Guia ${guide.guideNumber} não possui valor exigível da operadora para gerar conta a receber.`,
      presentedCents,
      approvedCents,
      exigibleCents: 0,
    };
  }

  return {
    eligible: true,
    presentedCents,
    approvedCents,
    exigibleCents,
  };
}

export function evaluateBatchReceivableEligibility(
  batch: BillingBatch,
  batchGuides: readonly InsuranceGuide[],
  glosas: readonly GlosaRecord[]
): ReceivableRecognitionResult {
  const presentedCents = batch.totalPresentedCents;

  if (
    batch.status === 'rascunho' ||
    batch.status === 'cancelado' ||
    batch.status === 'rejeitado'
  ) {
    return {
      eligible: false,
      error: `Lote ${batch.batchCode} em situação "${batch.status}" não está elegível para geração de título a receber.`,
      presentedCents,
      exigibleCents: 0,
    };
  }

  if (batch.guideIds.length === 0 || batchGuides.length !== batch.guideIds.length) {
    return {
      eligible: false,
      error: `Lote ${batch.batchCode} não possui todas as guias vinculadas válidas para geração de contas a receber.`,
      presentedCents,
      exigibleCents: 0,
    };
  }

  for (const guide of batchGuides) {
    const gCheck = evaluateGuideReceivableEligibility(guide, glosas);
    if (!gCheck.eligible) {
      return {
        eligible: false,
        error: `Lote ${batch.batchCode} bloqueado por guia inelegível (${guide.guideNumber}): ${gCheck.error}`,
        presentedCents,
        exigibleCents: 0,
      };
    }
  }

  let approvedCents: MoneyCents | undefined;
  let exigibleCents = presentedCents;

  if (batch.status === 'retorno_parcial' || batch.status === 'retorno_completo') {
    const recoveredInBatch = glosas
      .filter((g) => g.batchId === batch.id && g.status !== 'cancelada')
      .reduce((sum, g) => sum + g.recoveredValueCents, 0);
    approvedCents = Math.min(presentedCents, batch.totalApprovedCents + recoveredInBatch);
    exigibleCents = approvedCents;
  }

  if (exigibleCents <= 0) {
    return {
      eligible: false,
      error: `Lote ${batch.batchCode} não possui valor exigível da operadora para gerar título a receber.`,
      presentedCents,
      approvedCents,
      exigibleCents: 0,
    };
  }

  return {
    eligible: true,
    presentedCents,
    approvedCents,
    exigibleCents,
  };
}

export function evaluateCopaymentReceivableEligibility(
  guide: InsuranceGuide
): { eligible: boolean; error?: string; copaymentCents: MoneyCents } {
  const copaymentCents = guide.totalPatientCopaymentCents;

  if (
    guide.status === 'cancelada' ||
    guide.status === 'rascunho' ||
    guide.status === 'aguardando_documentacao' ||
    guide.status === 'aguardando_autorizacao'
  ) {
    return {
      eligible: false,
      error: `Não é permitido gerar coparticipação para guia em situação "${guide.status}".`,
      copaymentCents: 0,
    };
  }

  if (guide.items.length === 0 || guide.items.some((it) => !it.servicePerformed)) {
    return {
      eligible: false,
      error:
        'Não é permitido gerar coparticipação para guia com procedimento(s) ainda não realizados efetivamente.',
      copaymentCents: 0,
    };
  }

  if (guide.administrativePendingReasons.length > 0) {
    return {
      eligible: false,
      error: `Guia possui pendências administrativas que impedem o faturamento de coparticipação: ${guide.administrativePendingReasons.join(' ')}`,
      copaymentCents: 0,
    };
  }

  if (copaymentCents <= 0) {
    return {
      eligible: false,
      error:
        'Esta guia não possui coparticipação contratual do paciente. Glosas nunca são transferidas automaticamente ao paciente.',
      copaymentCents: 0,
    };
  }

  return { eligible: true, copaymentCents };
}

// ============================================================================
// HT-BUG-012: ALOCAÇÃO E ESTORNO EM MÚLTIPLAS PARCELAS
// ============================================================================

export function allocateSettlementAcrossInstallments(input: {
  installments: readonly ReceivableInstallment[];
  cashCents: MoneyCents;
  nonCashCents: MoneyCents;
  paymentDate: string;
  todayIso: string;
}): {
  updatedInstallments: ReceivableInstallment[];
  allocations: ReconciliationInstallmentAllocation[];
  totalAppliedCents: MoneyCents;
  unallocatedCashSurplusCents: MoneyCents;
} {
  const sorted = [...input.installments].sort((a, b) => a.installmentNumber - b.installmentNumber);
  let remainingCash = Math.max(0, Math.round(input.cashCents));
  let remainingNonCash = Math.max(0, Math.round(input.nonCashCents));
  const allocations: ReconciliationInstallmentAllocation[] = [];
  let totalAppliedCents = 0;

  const updatedMap = new Map<EntityId, ReceivableInstallment>();

  for (const inst of sorted) {
    const open = Math.max(0, inst.amountCents - inst.paidAmountCents);
    const availableTotal = remainingCash + remainingNonCash;
    if (open <= 0 || availableTotal <= 0) {
      updatedMap.set(inst.id, inst);
      continue;
    }

    const applyTotal = Math.min(open, availableTotal);
    const applyCash = Math.min(remainingCash, applyTotal);
    const applyNonCash = applyTotal - applyCash;

    remainingCash -= applyCash;
    remainingNonCash -= applyNonCash;
    totalAppliedCents += applyTotal;

    const nextPaid = inst.paidAmountCents + applyTotal;
    const nextStatus = deriveInstallmentStatus(
      { amountCents: inst.amountCents, paidAmountCents: nextPaid, dueDate: inst.dueDate },
      false,
      input.todayIso
    );

    updatedMap.set(inst.id, {
      ...inst,
      paidAmountCents: nextPaid,
      status: nextStatus,
      paidAt: nextPaid >= inst.amountCents ? input.paymentDate : inst.paidAt,
    });

    allocations.push({
      installmentId: inst.id,
      installmentNumber: inst.installmentNumber,
      totalSettledCents: applyTotal,
      cashAppliedCents: applyCash,
      nonCashAppliedCents: applyNonCash,
    });
  }

  return {
    updatedInstallments: input.installments.map((inst) => updatedMap.get(inst.id) ?? inst),
    allocations,
    totalAppliedCents,
    unallocatedCashSurplusCents: remainingCash,
  };
}

export function reverseSettlementAcrossInstallments(input: {
  installments: readonly ReceivableInstallment[];
  reversalAmountCents: MoneyCents;
  todayIso: string;
}): {
  updatedInstallments: ReceivableInstallment[];
  totalReversedCents: MoneyCents;
} {
  const sortedDesc = [...input.installments].sort(
    (a, b) => b.installmentNumber - a.installmentNumber
  );
  let remaining = Math.max(0, Math.round(input.reversalAmountCents));
  let totalReversedCents = 0;
  const updatedMap = new Map<EntityId, ReceivableInstallment>();

  for (const inst of sortedDesc) {
    if (remaining <= 0 || inst.paidAmountCents <= 0) {
      updatedMap.set(inst.id, inst);
      continue;
    }
    const revert = Math.min(inst.paidAmountCents, remaining);
    remaining -= revert;
    totalReversedCents += revert;
    const nextPaid = Math.max(0, inst.paidAmountCents - revert);
    const nextStatus = deriveInstallmentStatus(
      { amountCents: inst.amountCents, paidAmountCents: nextPaid, dueDate: inst.dueDate },
      false,
      input.todayIso
    );
    updatedMap.set(inst.id, {
      ...inst,
      paidAmountCents: nextPaid,
      status: nextStatus,
      paidAt: nextPaid >= inst.amountCents ? inst.paidAt : undefined,
    });
  }

  return {
    updatedInstallments: input.installments.map((inst) => updatedMap.get(inst.id) ?? inst),
    totalReversedCents,
  };
}

// ============================================================================
// 018-F & 018-G: VALIDAÇÃO DE GUIAS, LOTES E PREPARAÇÃO XML TISS
// ============================================================================

export function validateGuideForBillingEligibility(
  guide: InsuranceGuide,
  allGuides: readonly InsuranceGuide[]
): { eligible: boolean; reasons: string[] } {
  const reasons: string[] = [];

  if (guide.status === 'cancelada') {
    reasons.push('Guia cancelada não pode ser faturada.');
  }
  if (guide.items.length === 0) {
    reasons.push('A guia não possui procedimentos vinculados.');
  }

  const unperformed = guide.items.filter((i) => !i.servicePerformed);
  if (unperformed.length > 0) {
    reasons.push(
      `Existem ${unperformed.length} item(ns) ainda não realizados efetivamente (apenas agendados). Procedimentos não realizados são excluídos do faturamento.`
    );
  }

  const otherActiveKeys = new Set<string>();
  const otherCanonicalKeys = new Set<string>();
  for (const other of allGuides) {
    if (other.id === guide.id || other.status === 'cancelada') continue;
    if (other.organizationId !== guide.organizationId) continue;
    for (const item of other.items) {
      otherActiveKeys.add(item.billableItemKey);
      otherCanonicalKeys.add(resolveGuideItemCanonicalKey(other, item));
    }
  }

  for (const item of guide.items) {
    const canonicalKey = resolveGuideItemCanonicalKey(guide, item);
    if (otherActiveKeys.has(item.billableItemKey) || otherCanonicalKeys.has(canonicalKey)) {
      reasons.push(
        `Item duplicado detectado (${item.procedureNameSnapshot} — evento ${canonicalKey}) já presente em outra guia ativa.`
      );
    }
  }

  if (guide.administrativePendingReasons.length > 0) {
    reasons.push(...guide.administrativePendingReasons);
  }

  return { eligible: reasons.length === 0, reasons };
}

export function validateBatchGuideInclusion(input: {
  operatorId: EntityId;
  organizationId: EntityId;
  guideIds: readonly EntityId[];
  guides: readonly InsuranceGuide[];
  existingBatches: readonly BillingBatch[];
  ignoreBatchId?: EntityId;
}): { valid: boolean; errors: string[]; resolvedGuides: InsuranceGuide[] } {
  const errors: string[] = [];
  const uniqueIds = Array.from(new Set(input.guideIds));
  if (uniqueIds.length !== input.guideIds.length) {
    errors.push('Não é permitido incluir a mesma guia duplicadamente no lote.');
  }
  if (uniqueIds.length === 0) {
    errors.push('Selecione ao menos uma guia elegível para montar o lote.');
  }

  const alreadyBatchedGuideIds = new Set<EntityId>();
  const alreadyBatchedItemKeys = new Set<string>();
  const alreadyBatchedCanonicalKeys = new Set<string>();

  for (const batch of input.existingBatches) {
    if (batch.status === 'cancelado') continue;
    if (input.ignoreBatchId && batch.id === input.ignoreBatchId) continue;
    if (batch.organizationId !== input.organizationId) continue;
    for (const gid of batch.guideIds) {
      alreadyBatchedGuideIds.add(gid);
      const g = input.guides.find((x) => x.id === gid);
      if (g) {
        for (const item of g.items) {
          alreadyBatchedItemKeys.add(item.billableItemKey);
          alreadyBatchedCanonicalKeys.add(resolveGuideItemCanonicalKey(g, item));
        }
      }
    }
  }

  const resolvedGuides: InsuranceGuide[] = [];
  const batchItemKeys = new Set<string>();
  const batchCanonicalKeys = new Set<string>();

  for (const gid of uniqueIds) {
    const guide = input.guides.find(
      (g) => g.id === gid && g.organizationId === input.organizationId
    );
    if (!guide) {
      errors.push(`Guia ${gid} não encontrada na organização ativa.`);
      continue;
    }
    if (guide.operatorId !== input.operatorId) {
      errors.push(`Guia ${guide.guideNumber} pertence a outra operadora.`);
      continue;
    }
    if (alreadyBatchedGuideIds.has(guide.id) || (guide.batchId && guide.batchId !== input.ignoreBatchId)) {
      errors.push(`Guia ${guide.guideNumber} já está incluída em outro lote ativo.`);
      continue;
    }
    if (guide.status !== 'pronta_para_faturamento') {
      errors.push(
        `Guia ${guide.guideNumber} não está pronta para faturamento (situação atual: ${guide.status}).`
      );
      continue;
    }
    const elig = validateGuideForBillingEligibility(guide, input.guides);
    if (!elig.eligible) {
      errors.push(`Guia ${guide.guideNumber}: ${elig.reasons.join(' ')}`);
      continue;
    }

    for (const item of guide.items) {
      const canonicalKey = resolveGuideItemCanonicalKey(guide, item);
      if (
        alreadyBatchedItemKeys.has(item.billableItemKey) ||
        batchItemKeys.has(item.billableItemKey) ||
        alreadyBatchedCanonicalKeys.has(canonicalKey) ||
        batchCanonicalKeys.has(canonicalKey)
      ) {
        errors.push(
          `Item faturável duplicado (${item.procedureNameSnapshot}) na guia ${guide.guideNumber}.`
        );
      }
      batchItemKeys.add(item.billableItemKey);
      batchCanonicalKeys.add(canonicalKey);
    }

    resolvedGuides.push(guide);
  }

  return { valid: errors.length === 0, errors, resolvedGuides };
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export interface TissXmlPreparationResult {
  officialXsdAvailable: false;
  officialTransmissionEnabled: false;
  schemaVersionLabel: string;
  disclaimer: string;
  warnings: string[];
  xmlPreview: string;
}

/**
 * 018-G Seção 27: Interface de preparação XML versionada (exemplo sintético; sem XSD oficial).
 */
export function buildTissXmlPreparationPreview(input: {
  batch: BillingBatch;
  guides: readonly InsuranceGuide[];
  operator?: InsuranceOperator;
  settings?: InsuranceModuleSettings;
}): TissXmlPreparationResult {
  const warnings: string[] = [
    TISS_XML_UNAVAILABLE_NOTICE,
    'Transmissão oficial para operadoras permanece desabilitada.',
  ];
  const unverifiedTerms = input.guides.some((g) =>
    g.items.some((i) => !i.terminologyVerifiedSnapshot)
  );
  if (unverifiedTerms) {
    warnings.push(
      'Existem itens com terminologia sintética/não verificada oficialmente na ANS/TUSS.'
    );
  }

  const guidesXml = input.guides
    .map(
      (g) => `    <guiaDemonstrativa numero="${escapeXml(g.guideNumber)}" tipoMapeamentoFuturo="${escapeXml(g.tissFutureMapping)}" versao="${g.versionNumber}">
      <beneficiario>${escapeXml(g.beneficiaryNumberSnapshot)}</beneficiario>
      <dataExecucao>${escapeXml(g.executionDate)}</dataExecucao>
      <valorOperadoraCentavos>${g.totalOperatorShareCents}</valorOperadoraCentavos>
      <valorCoparticipacaoCentavos>${g.totalPatientCopaymentCents}</valorCoparticipacaoCentavos>
      <itens>
${g.items
  .map(
    (it) =>
      `        <item codigo="${escapeXml(it.terminologyCodeSnapshot ?? 'SEM-CODIGO')}" verificadoOficial="${it.terminologyVerifiedSnapshot}" quantidade="${it.quantity}" valorTotalCentavos="${it.totalContractualValueCents}"${it.toothFdi ? ` denteFDI="${escapeXml(it.toothFdi)}"` : ''} />`
  )
  .join('\n')}
      </itens>
    </guiaDemonstrativa>`
    )
    .join('\n');

  const ansUrl =
    input.settings?.tissReferenceUrl ||
    'https://www.gov.br/ans/pt-br/assuntos/prestadores/padrao-para-troca-de-informacao-de-saude-suplementar-2013-tiss/';
  const xmlPreview = `<?xml version="1.0" encoding="UTF-8"?>
<!-- ${DEMO_GUIDE_PRINT_DISCLAIMER} -->
<!-- Exemplo sintético de preparação estrutural — sem XSD oficial ANS embarcado -->
<!-- Referência oficial ANS TISS: ${escapeXml(ansUrl)} -->
<loteDemonstrativoTissPrep versaoPreparacao="0.11.6-demo-no-xsd" conformidadeOficial="false" transmissaoHabilitada="false">
  <cabecalho>
    <codigoLote>${escapeXml(input.batch.batchCode)}</codigoLote>
    <operadora>${escapeXml(input.operator?.tradeName ?? 'Operadora Demo')}</operadora>
    <periodo inicio="${escapeXml(input.batch.periodStart)}" fim="${escapeXml(input.batch.periodEnd)}" />
    <valorApresentadoCentavos>${input.batch.totalPresentedCents}</valorApresentadoCentavos>
  </cabecalho>
  <guias>
${guidesXml}
  </guias>
</loteDemonstrativoTissPrep>`;

  return {
    officialXsdAvailable: false,
    officialTransmissionEnabled: false,
    schemaVersionLabel:
      input.settings?.tissComponentVersions.find((c) => c.component === 'conteudo_estrutura')
        ?.versionLabel ?? 'Preparação estrutural (sem XSD embarcado)',
    disclaimer: TISS_XML_UNAVAILABLE_NOTICE,
    warnings,
    xmlPreview,
  };
}

// ============================================================================
// 018-H & 018-I: GLOSAS, RECURSOS E CONCILIAÇÃO FINANCEIRA
// ============================================================================

export function computeGlosaBreakdown(
  presentedValueCents: MoneyCents,
  approvedValueCents: MoneyCents
): { valid: boolean; error?: string; glosaValueCents: MoneyCents } {
  const presented = Math.round(presentedValueCents);
  const approved = Math.round(approvedValueCents);
  if (presented < 0 || approved < 0) {
    return { valid: false, error: 'Valores apresentado e aprovado não podem ser negativos.', glosaValueCents: 0 };
  }
  if (approved > presented) {
    return {
      valid: false,
      error: 'Valor aprovado não pode exceder o valor apresentado.',
      glosaValueCents: 0,
    };
  }
  return { valid: true, glosaValueCents: presented - approved };
}

export function computeGlosaAppealOutcome(input: {
  glosaValueCents: MoneyCents;
  contestedValueCents: MoneyCents;
  recoveredValueCents: MoneyCents;
}): {
  valid: boolean;
  error?: string;
  definitiveGlosaCents: MoneyCents;
  recoveryRatePercent: number | null;
} {
  const glosa = Math.round(input.glosaValueCents);
  const contested = Math.round(input.contestedValueCents);
  const recovered = Math.round(input.recoveredValueCents);

  if (contested <= 0 || contested > glosa) {
    return {
      valid: false,
      error: 'Valor contestado deve ser maior que zero e não exceder o valor glosado.',
      definitiveGlosaCents: glosa,
      recoveryRatePercent: null,
    };
  }
  if (recovered < 0 || recovered > contested) {
    return {
      valid: false,
      error: 'Valor recuperado não pode ser negativo nem exceder o valor contestado.',
      definitiveGlosaCents: glosa,
      recoveryRatePercent: null,
    };
  }

  const definitive = Math.max(0, glosa - recovered);
  const rate = contested > 0 ? Number(((recovered / contested) * 100).toFixed(2)) : null;

  return {
    valid: true,
    definitiveGlosaCents: definitive,
    recoveryRatePercent: rate,
  };
}

/**
 * Concilia pagamento de operadora distinguindo estritamente depósito, retenção documentada,
 * desconto contratual, glosa, excedente, valor não identificado e estorno.
 * Cenário C: Exigível 800, Depósito 600 -> Saldo 200.
 * Cenário E: Aprovado 1.000, Retenção documentada 100, Depósito 900 -> Saldo 0, Glosa 0, Retenção 100.
 */
export function computeReconciliationBalance(input: {
  approvedValueCents: MoneyCents;
  depositedValueCents: MoneyCents;
  retentionCents?: MoneyCents;
  contractualDiscountCents?: MoneyCents;
  glosaCents?: MoneyCents;
  reversalCents?: MoneyCents;
}): {
  valid: boolean;
  error?: string;
  netSettledCents: MoneyCents;
  outstandingBalanceCents: MoneyCents;
  surplusCents: MoneyCents;
  retentionDistinctFromGlosa: boolean;
} {
  const approved = Math.round(input.approvedValueCents);
  const deposited = Math.round(input.depositedValueCents);
  const retention = Math.round(input.retentionCents ?? 0);
  const discount = Math.round(input.contractualDiscountCents ?? 0);
  const reversal = Math.round(input.reversalCents ?? 0);

  if (approved < 0 || deposited < 0 || retention < 0 || discount < 0 || reversal < 0) {
    return {
      valid: false,
      error: 'Valores financeiros de conciliação não podem ser negativos.',
      netSettledCents: 0,
      outstandingBalanceCents: 0,
      surplusCents: 0,
      retentionDistinctFromGlosa: true,
    };
  }

  // Valor efetivamente baixado contra o exigível aprovado = depósito + retenção documentada + desconto contratual - estorno
  const netSettled = deposited + retention + discount - reversal;
  const diff = approved - netSettled;
  const outstandingBalanceCents = diff > 0 ? diff : 0;
  const surplusCents = diff < 0 ? Math.abs(diff) : 0;

  return {
    valid: true,
    netSettledCents: netSettled,
    outstandingBalanceCents,
    surplusCents,
    retentionDistinctFromGlosa: true,
  };
}

// ============================================================================
// 018-J: INDICADORES MATEMÁTICOS E RENTABILIDADE POR OPERADORA/PROCEDIMENTO
// ============================================================================

export interface InsuranceMathIndicator {
  ratePercent: number | null;
  numerator: number;
  denominator: number;
  available: boolean;
  formulaLabel: string;
}

export interface InsuranceDashboardMetrics {
  activeOperatorsCount: number;
  activeBeneficiariesCount: number;
  pendingAuthorizationsCount: number;
  expiringAuthorizationsCount: number;
  readyToBillGuidesCount: number;
  totalBilledCents: MoneyCents;
  totalApprovedCents: MoneyCents;
  totalReceivedCents: MoneyCents;
  totalRetentionCents: MoneyCents;
  totalGlosaCents: MoneyCents;
  totalPendingCents: MoneyCents;
  openAppealsCount: number;
  totalRecoveredCents: MoneyCents;
  totalDefinitiveGlosaCents: MoneyCents;
  averagePaymentTermDays: number | null;
  glosaRateByValue: InsuranceMathIndicator;
  glosaRateByGuide: InsuranceMathIndicator;
  recoveryRate: InsuranceMathIndicator;
  receiptRate: InsuranceMathIndicator;
}

const ANALYZED_GUIDE_STATUSES: ReadonlySet<GuideStatus> = new Set<GuideStatus>([
  'parcialmente_aprovada',
  'aprovada',
  'parcialmente_glosada',
  'glosada',
  'paga',
  'conciliada',
]);

function safeRateIndicator(
  numerator: number,
  denominator: number,
  formulaLabel: string
): InsuranceMathIndicator {
  if (denominator <= 0) {
    return {
      ratePercent: null,
      numerator,
      denominator: 0,
      available: false,
      formulaLabel,
    };
  }
  return {
    ratePercent: Number(((numerator / denominator) * 100).toFixed(2)),
    numerator,
    denominator,
    available: true,
    formulaLabel,
  };
}

function diffIsoDays(fromIso: string, toIso: string): number {
  const [y1, m1, d1] = fromIso.split('-').map(Number);
  const [y2, m2, d2] = toIso.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

export function computeInsuranceDashboardMetrics(input: {
  todayIso: string;
  alertDays?: number;
  operators: readonly InsuranceOperator[];
  patientInsurances: readonly PatientInsurance[];
  authorizations: readonly AuthorizationRequest[];
  guides: readonly InsuranceGuide[];
  batches: readonly BillingBatch[];
  glosas: readonly GlosaRecord[];
  appeals: readonly GlosaAppeal[];
  reconciliations: readonly InsuranceReconciliationRecord[];
  receivableTitles?: readonly ReceivableTitle[];
}): InsuranceDashboardMetrics {
  const alertWindowDays = input.alertDays ?? 7;

  const activeOperatorsCount = input.operators.filter((o) => o.status === 'ativa').length;
  const activeBeneficiariesCount = input.patientInsurances.filter((p) => p.status === 'ativo').length;

  const pendingAuthorizationsCount = input.authorizations.filter(
    (a) => a.status === 'solicitada' || a.status === 'pendente' || a.status === 'rascunho'
  ).length;

  const expiringAuthorizationsCount = input.authorizations.filter((a) => {
    if (a.status !== 'autorizada' && a.status !== 'parcialmente_autorizada') return false;
    if (!a.validUntil || !isValidCivilDate(a.validUntil)) return false;
    const daysLeft = diffIsoDays(input.todayIso, a.validUntil);
    return daysLeft >= 0 && daysLeft <= alertWindowDays;
  }).length;

  const nonCancelledGuides = input.guides.filter((g) => g.status !== 'cancelada');
  const readyToBillGuidesCount = nonCancelledGuides.filter(
    (g) => g.status === 'pronta_para_faturamento'
  ).length;

  const billedGuides = nonCancelledGuides.filter(
    (g) =>
      g.status !== 'rascunho' &&
      g.status !== 'aguardando_documentacao' &&
      g.status !== 'aguardando_autorizacao' &&
      g.status !== 'pronta_para_faturamento'
  );
  const totalBilledCents = billedGuides.reduce((acc, g) => acc + g.totalOperatorShareCents, 0);

  const analyzedGuides = nonCancelledGuides.filter((g) => ANALYZED_GUIDE_STATUSES.has(g.status));
  const analyzedPresentedCents = analyzedGuides.reduce(
    (acc, g) => acc + g.totalOperatorShareCents,
    0
  );

  const activeGlosas = input.glosas.filter((g) => g.status !== 'cancelada');
  const totalGlosaCents = activeGlosas.reduce((acc, g) => acc + g.glosaValueCents, 0);
  const totalRecoveredCents = activeGlosas.reduce((acc, g) => acc + g.recoveredValueCents, 0);
  const totalDefinitiveGlosaCents = activeGlosas.reduce(
    (acc, g) => acc + g.definitiveGlosaCents,
    0
  );

  // Valor aprovado: soma dos itens aprovados ou (valor apresentado analisado - glosas)
  const totalApprovedCents = analyzedGuides.reduce((acc, g) => {
    const itemApproved = g.items.reduce((sum, it) => {
      if (it.approvedValueCents !== undefined) return sum + it.approvedValueCents;
      const itemGlosa = it.glosaValueCents ?? 0;
      return sum + Math.max(0, it.operatorShareCents - itemGlosa);
    }, 0);
    return acc + itemApproved;
  }, 0);

  const glosedGuideIds = new Set(activeGlosas.map((g) => g.guideId));
  const glosedAnalyzedGuidesCount = analyzedGuides.filter(
    (g) => g.status === 'glosada' || g.status === 'parcialmente_glosada' || glosedGuideIds.has(g.id)
  ).length;

  const openAppealsCount = input.appeals.filter(
    (a) => a.status === 'rascunho' || a.status === 'envio_informado' || a.status === 'aguardando_resposta'
  ).length;

  const decidedAppeals = input.appeals.filter(
    (a) =>
      a.status === 'aceito_integralmente' ||
      a.status === 'aceito_parcialmente' ||
      a.status === 'negado' ||
      a.status === 'encerrado'
  );
  const decidedContestedCents = decidedAppeals.reduce((acc, a) => acc + a.contestedValueCents, 0);
  const decidedRecoveredCents = decidedAppeals.reduce((acc, a) => acc + a.recoveredValueCents, 0);

  const totalReceivedCents = Math.max(
    0,
    input.reconciliations.reduce(
      (acc, r) => acc + (r.depositedValueCents - r.reversalCents),
      0
    )
  );
  const totalRetentionCents = input.reconciliations.reduce((acc, r) => acc + r.retentionCents, 0);
  const totalSettledAgainstApprovedCents = Math.max(
    0,
    input.reconciliations.reduce(
      (acc, r) =>
        acc +
        (r.depositedValueCents +
          r.retentionCents +
          r.contractualDiscountCents -
          r.reversalCents),
      0
    )
  );
  const effectiveReceivableBaseCents = Math.max(0, totalApprovedCents + totalRecoveredCents);
  const totalPendingCents = Math.max(0, effectiveReceivableBaseCents - totalSettledAgainstApprovedCents);

  // Prazo médio de pagamento (dias entre submissionDate do lote e reconciliationDate)
  const paymentTerms: number[] = [];
  const batchById = new Map(input.batches.map((b) => [b.id, b]));
  for (const rec of input.reconciliations) {
    if (!rec.batchId) continue;
    const batch = batchById.get(rec.batchId);
    if (batch?.submissionDate && isValidCivilDate(batch.submissionDate) && isValidCivilDate(rec.reconciliationDate)) {
      const days = diffIsoDays(batch.submissionDate, rec.reconciliationDate);
      if (days >= 0) paymentTerms.push(days);
    }
  }
  const averagePaymentTermDays =
    paymentTerms.length > 0
      ? Number((paymentTerms.reduce((a, b) => a + b, 0) / paymentTerms.length).toFixed(1))
      : null;

  return {
    activeOperatorsCount,
    activeBeneficiariesCount,
    pendingAuthorizationsCount,
    expiringAuthorizationsCount,
    readyToBillGuidesCount,
    totalBilledCents,
    totalApprovedCents,
    totalReceivedCents,
    totalRetentionCents,
    totalGlosaCents,
    totalPendingCents,
    openAppealsCount,
    totalRecoveredCents,
    totalDefinitiveGlosaCents,
    averagePaymentTermDays,
    glosaRateByValue: safeRateIndicator(
      totalGlosaCents,
      analyzedPresentedCents,
      'valor glosado ÷ valor apresentado elegível e analisado'
    ),
    glosaRateByGuide: safeRateIndicator(
      glosedAnalyzedGuidesCount,
      analyzedGuides.length,
      'guias glosadas ÷ guias elegíveis analisadas'
    ),
    recoveryRate: safeRateIndicator(
      decidedRecoveredCents,
      decidedContestedCents,
      'valor recuperado ÷ valor contestado com resultado definido'
    ),
    receiptRate: safeRateIndicator(
      totalReceivedCents,
      effectiveReceivableBaseCents,
      'valor recebido ÷ valor correspondente efetivamente exigível'
    ),
  };
}

export interface OperatorProfitabilityRow {
  operatorId: EntityId;
  operatorName: string;
  guidesCount: number;
  recognizedOwnRevenueCents: MoneyCents;
  thirdPartyRevenueCents: MoneyCents;
  receivedCents: MoneyCents;
  estimatedDirectCostCents: MoneyCents;
  recordedActualCostCents: MoneyCents | null;
  professionalFeesCents: MoneyCents;
  glosaImpactCents: MoneyCents;
  contributionMarginEstimatedCents: MoneyCents;
  managerialResultCents: MoneyCents;
  averagePaymentTermDays: number | null;
  costBasisDisclaimer: string;
}

/**
 * 018-I Seção 35: Rentabilidade por operadora diferenciando receita própria vs terceiros
 * e custos estimados (precificação) vs custos apurados.
 * Nunca utiliza rentabilidade para indicar ou contraindicar tratamentos clínicos.
 */
export function computeOperatorProfitabilityRows(input: {
  operators: readonly InsuranceOperator[];
  guides: readonly InsuranceGuide[];
  batches: readonly BillingBatch[];
  glosas: readonly GlosaRecord[];
  reconciliations: readonly InsuranceReconciliationRecord[];
  pricingSnapshots: readonly PricingCalculationSnapshot[];
  feeCalculationRecords: readonly FeeCalculationRecord[];
}): OperatorProfitabilityRow[] {
  const latestSnapshotByProcedure = new Map<EntityId, PricingCalculationSnapshot>();
  for (const snap of input.pricingSnapshots) {
    const prev = latestSnapshotByProcedure.get(snap.procedureId);
    if (!prev || snap.createdAt > prev.createdAt) {
      latestSnapshotByProcedure.set(snap.procedureId, snap);
    }
  }

  const batchById = new Map(input.batches.map((b) => [b.id, b]));

  return input.operators.map((op) => {
    const opGuides = input.guides.filter(
      (g) => g.operatorId === op.id && g.status !== 'cancelada'
    );
    const opGlosas = input.glosas.filter(
      (g) => g.operatorId === op.id && g.status !== 'cancelada'
    );
    const opRecons = input.reconciliations.filter((r) => r.operatorId === op.id);

    const recognizedOwnRevenueCents = opGuides.reduce(
      (acc, g) => acc + g.totalOperatorShareCents + g.totalPatientCopaymentCents,
      0
    );
    // Receita de terceiros separada (ex.: honorários/repasses externos vinculados)
    const guideAppointmentIds = new Set(
      opGuides.map((g) => g.appointmentId).filter((id): id is EntityId => Boolean(id))
    );
    const linkedFees = input.feeCalculationRecords.filter(
      (f) => f.appointmentId && guideAppointmentIds.has(f.appointmentId) && f.status !== 'estornado'
    );
    const professionalFeesCents = linkedFees.reduce((acc, f) => acc + f.calculatedFeeCents, 0);

    const receivedCents = Math.max(
      0,
      opRecons.reduce((acc, r) => acc + (r.depositedValueCents - r.reversalCents), 0)
    );
    const glosaImpactCents = opGlosas.reduce(
      (acc, g) => acc + Math.max(0, g.glosaValueCents - g.recoveredValueCents),
      0
    );

    let estimatedDirectCostCents = 0;
    for (const guide of opGuides) {
      for (const item of guide.items) {
        const snap = latestSnapshotByProcedure.get(item.procedureId);
        if (snap) {
          estimatedDirectCostCents += snap.memory.directVariableCostCents * item.quantity;
        }
      }
    }

    const netRecognizedAfterDefinitiveGlosa = Math.max(
      0,
      recognizedOwnRevenueCents - glosaImpactCents
    );
    const contributionMarginEstimatedCents =
      netRecognizedAfterDefinitiveGlosa - estimatedDirectCostCents - professionalFeesCents;

    const terms: number[] = [];
    for (const rec of opRecons) {
      if (!rec.batchId) continue;
      const batch = batchById.get(rec.batchId);
      if (batch?.submissionDate && isValidCivilDate(batch.submissionDate) && isValidCivilDate(rec.reconciliationDate)) {
        const d = diffIsoDays(batch.submissionDate, rec.reconciliationDate);
        if (d >= 0) terms.push(d);
      }
    }

    return {
      operatorId: op.id,
      operatorName: op.tradeName,
      guidesCount: opGuides.length,
      recognizedOwnRevenueCents,
      thirdPartyRevenueCents: 0,
      receivedCents,
      estimatedDirectCostCents,
      recordedActualCostCents: null,
      professionalFeesCents,
      glosaImpactCents,
      contributionMarginEstimatedCents,
      managerialResultCents: contributionMarginEstimatedCents,
      averagePaymentTermDays:
        terms.length > 0 ? Number((terms.reduce((a, b) => a + b, 0) / terms.length).toFixed(1)) : null,
      costBasisDisclaimer:
        'Custos diretos exibidos são estimados a partir de fichas/snapshots de precificação (não apresentados como custos efetivamente apurados). Análise exclusivamente gerencial; não indica nem contraindica tratamentos.',
    };
  });
}

/**
 * Sanitização contra injeção de fórmulas em planilhas CSV (CSV Formula Injection).
 */
export function sanitizeCsvCellForInsurance(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (text.includes(';') || text.includes('"') || text.includes('\n') || text.includes('\r')) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function buildSafeInsuranceCsv(headers: readonly string[], rows: readonly (readonly (string | number | boolean | null | undefined)[])[]): string {
  const headerLine = headers.map(sanitizeCsvCellForInsurance).join(';');
  const bodyLines = rows.map((row) => row.map(sanitizeCsvCellForInsurance).join(';'));
  return `\uFEFF${[headerLine, ...bodyLines].join('\n')}`;
}

// ============================================================================
// HT-DEV-CZ-I011 — VALIDAÇÃO DE VÍNCULO COM EXECUÇÃO DE PROCEDIMENTOS E
// DISTINÇÃO FINANCEIRA COMPLETA DE CONVÊNIOS
// ============================================================================

export interface ValidateGuideItemExecutionLinkInput {
  executionRecordId: EntityId;
  executionRecords: readonly ProcedureExecutionRecord[];
  organizationId: EntityId;
  expectedPatientId: EntityId;
  expectedProcedureId: EntityId;
  expectedProfessionalId: EntityId;
  expectedClinicId?: EntityId;
  expectedServiceLocationId?: EntityId;
  expectedAppointmentId?: EntityId;
  expectedTreatmentPlanId?: EntityId;
  expectedTreatmentStageId?: EntityId;
  servicePerformed: boolean;
  existingActiveGuides?: readonly InsuranceGuide[];
}

export interface ValidateGuideItemExecutionLinkResult {
  valid: boolean;
  error?: string;
  executionRecord?: ProcedureExecutionRecord;
}

/**
 * Valida explicitamente o vínculo de um item de guia de convênio com um registro
 * confirmado de execução de procedimento (ProcedureExecutionRecord — I009/I011).
 * Preserva independência entre execução clínica, consumo de estoque, faturamento e pagamento.
 */
export function validateGuideItemExecutionLink(
  input: ValidateGuideItemExecutionLinkInput
): ValidateGuideItemExecutionLinkResult {
  const exec = input.executionRecords.find(
    (r) => r.id === input.executionRecordId && r.organizationId === input.organizationId
  );
  if (!exec) {
    return {
      valid: false,
      error: 'Execução clínica vinculada não encontrada na organização ativa.',
    };
  }

  if (exec.status === 'cancelado') {
    return {
      valid: false,
      error: 'Não é permitido faturar em guia uma execução clínica cancelada.',
    };
  }

  if (exec.status !== 'concluido') {
    return {
      valid: false,
      error:
        'A execução clínica vinculada ainda está em andamento. Confirme a conclusão do procedimento antes de faturá-lo em guia.',
    };
  }

  if (!input.servicePerformed) {
    return {
      valid: false,
      error:
        'Inconsistência: ao vincular uma execução clínica concluída, o item da guia deve indicar procedimento efetivamente realizado.',
    };
  }

  if (exec.patientId !== input.expectedPatientId) {
    return {
      valid: false,
      error: 'Execução clínica vinculada pertence a outro paciente.',
    };
  }

  if (exec.procedureId !== input.expectedProcedureId) {
    return {
      valid: false,
      error: 'Execução clínica vinculada refere-se a outro procedimento do catálogo.',
    };
  }

  if (exec.professionalId !== input.expectedProfessionalId) {
    return {
      valid: false,
      error: 'Execução clínica vinculada pertence a outro profissional executor.',
    };
  }

  if (input.expectedClinicId && exec.clinicId && exec.clinicId !== input.expectedClinicId) {
    return {
      valid: false,
      error: 'Execução clínica vinculada pertence a outra unidade clínica.',
    };
  }

  if (
    input.expectedServiceLocationId &&
    exec.serviceLocationId &&
    exec.serviceLocationId !== input.expectedServiceLocationId
  ) {
    return {
      valid: false,
      error: 'Execução clínica vinculada pertence a outro local de atendimento.',
    };
  }

  if (
    input.expectedAppointmentId &&
    exec.appointmentId &&
    exec.appointmentId !== input.expectedAppointmentId
  ) {
    return {
      valid: false,
      error: 'Execução clínica vinculada está associada a outro agendamento.',
    };
  }

  if (
    input.expectedTreatmentPlanId &&
    exec.treatmentPlanId &&
    exec.treatmentPlanId !== input.expectedTreatmentPlanId
  ) {
    return {
      valid: false,
      error: 'Execução clínica vinculada pertence a outro plano de tratamento.',
    };
  }

  if (
    input.expectedTreatmentStageId &&
    exec.treatmentPlanStageId &&
    exec.treatmentPlanStageId !== input.expectedTreatmentStageId
  ) {
    return {
      valid: false,
      error: 'Execução clínica vinculada pertence a outra etapa de tratamento.',
    };
  }

  if (input.existingActiveGuides) {
    const duplicateGuide = input.existingActiveGuides.find(
      (g) =>
        g.organizationId === input.organizationId &&
        g.status !== 'cancelada' &&
        g.items.some((it) => it.executionRecordId === exec.id)
    );
    if (duplicateGuide) {
      return {
        valid: false,
        error: `Duplicidade bloqueada: a execução clínica (${exec.executionKey}) já está vinculada à guia ativa ${duplicateGuide.guideNumber}.`,
      };
    }
  }

  return { valid: true, executionRecord: exec };
}

export interface InsuranceFinancialDistinction {
  /** Produção clínica confirmada (execuções concluídas ou itens de guia realizados sem duplicar execução já contabilizada). */
  clinicalProductionCents: MoneyCents;
  confirmedExecutionsCount: number;
  /** Faturado (parcela operadora + parcela coparticipação do paciente em guias efetivamente faturadas). */
  billedOperatorCents: MoneyCents;
  billedPatientCopaymentCents: MoneyCents;
  billedTotalCents: MoneyCents;
  /** Aprovado pela operadora (inclui valores recuperados via recurso de glosa). */
  approvedOperatorCents: MoneyCents;
  /** Glosas em aberto/recurso, recuperadas e definitivas. */
  glosedOpenCents: MoneyCents;
  recoveredAppealsCents: MoneyCents;
  definitiveGlosaCents: MoneyCents;
  /** Recebido em caixa (líquido de estornos, separando operadora vs coparticipação do paciente). */
  receivedOperatorCents: MoneyCents;
  receivedCopaymentCents: MoneyCents;
  totalReceivedCents: MoneyCents;
  /** Retenções documentadas e estornos (distintos de glosa e de caixa). */
  withholdingCents: MoneyCents;
  reversedCents: MoneyCents;
  /** Saldos em aberto (operadora vs coparticipação do paciente). */
  outstandingOperatorCents: MoneyCents;
  outstandingCopaymentCents: MoneyCents;
  totalOutstandingCents: MoneyCents;
  /** Remuneração profissional vinculada a convênios (nunca misturada à receita de clínica parceira). */
  professionalRemunerationCents: MoneyCents;
  /** Receita de clínica parceira / local externo (separada da receita própria e dos honorários profissionais). */
  partnerClinicRevenueCents: MoneyCents;
  /** Parcela faturada em unidades próprias da organização. */
  ownClinicBilledCents: MoneyCents;
  manualModeDisclaimer: string;
}

/**
 * Distingue estritamente produção clínica, faturamento (operadora + coparticipação),
 * aprovação/glosa/recuperação, caixa recebido, saldos em aberto, receita de clínica parceira
 * e remuneração profissional em operações de convênio (I011).
 */
export function computeInsuranceFinancialDistinction(input: {
  guides: readonly InsuranceGuide[];
  glosas: readonly GlosaRecord[];
  reconciliations: readonly InsuranceReconciliationRecord[];
  procedureExecutions?: readonly ProcedureExecutionRecord[];
  procedures?: readonly ProcedureCatalogItem[];
  receivableTitles?: readonly ReceivableTitle[];
  receiptRecords?: readonly ReceiptRecord[];
  feeCalculationRecords?: readonly FeeCalculationRecord[];
  commissionEntries?: readonly CommissionEntry[];
  serviceLocations?: readonly ServiceLocation[];
  periodStart?: string;
  periodEnd?: string;
}): InsuranceFinancialDistinction {
  const hasPeriod = Boolean(
    input.periodStart &&
      input.periodEnd &&
      isValidCivilDate(input.periodStart) &&
      isValidCivilDate(input.periodEnd) &&
      input.periodStart <= input.periodEnd
  );
  const inPeriod = (dateStr?: string): boolean => {
    if (!hasPeriod) return true;
    return Boolean(
      dateStr &&
        isValidCivilDate(dateStr) &&
        dateStr >= input.periodStart! &&
        dateStr <= input.periodEnd!
    );
  };

  const procMap = new Map((input.procedures ?? []).map((p) => [p.id, p]));
  const locationMap = new Map((input.serviceLocations ?? []).map((l) => [l.id, l]));

  const activeGuides = input.guides.filter(
    (g) => g.status !== 'cancelada' && inPeriod(g.executionDate)
  );
  const activeGuideIds = new Set(activeGuides.map((g) => g.id));

  // 1. Produção clínica confirmada (sem duplicar execuções já vinculadas a guias)
  let clinicalProductionCents = 0;
  let confirmedExecutionsCount = 0;
  const countedExecutionIds = new Set<EntityId>();

  for (const exec of input.procedureExecutions ?? []) {
    if (exec.status !== 'concluido') continue;
    const execDate = exec.executedAt.slice(0, 10);
    if (!inPeriod(execDate)) continue;
    countedExecutionIds.add(exec.id);
    const proc = procMap.get(exec.procedureId);
    const refCents =
      exec.productionReferenceCents && exec.productionReferenceCents > 0
        ? exec.productionReferenceCents
        : (proc?.financialPrep?.referenceFeeCents ?? 0);
    clinicalProductionCents += Math.max(0, refCents);
    confirmedExecutionsCount += 1;
  }

  for (const guide of activeGuides) {
    for (const item of guide.items) {
      if (!item.servicePerformed) continue;
      if (item.executionRecordId && countedExecutionIds.has(item.executionRecordId)) continue;
      clinicalProductionCents += Math.max(0, item.totalContractualValueCents);
      confirmedExecutionsCount += 1;
    }
  }

  // 2. Faturamento (operadora vs coparticipação) e separação unidade própria vs clínica parceira
  const billedGuides = activeGuides.filter(
    (g) =>
      g.status !== 'rascunho' &&
      g.status !== 'aguardando_documentacao' &&
      g.status !== 'aguardando_autorizacao' &&
      g.status !== 'pronta_para_faturamento'
  );

  let billedOperatorCents = 0;
  let billedPatientCopaymentCents = 0;
  let partnerClinicRevenueCents = 0;
  let ownClinicBilledCents = 0;

  for (const g of billedGuides) {
    billedOperatorCents += g.totalOperatorShareCents;
    billedPatientCopaymentCents += g.totalPatientCopaymentCents;

    const loc = g.serviceLocationId ? locationMap.get(g.serviceLocationId) : undefined;
    const isPartnerLocation =
      loc?.ownership === 'local_externo' ||
      loc?.kind === 'clinica_parceira' ||
      loc?.kind === 'hospital' ||
      loc?.kind === 'centro_cirurgico';
    if (isPartnerLocation) {
      partnerClinicRevenueCents += g.totalOperatorShareCents + g.totalPatientCopaymentCents;
    } else {
      ownClinicBilledCents += g.totalOperatorShareCents + g.totalPatientCopaymentCents;
    }
  }
  const billedTotalCents = billedOperatorCents + billedPatientCopaymentCents;

  // 3. Aprovado, glosado e recuperado
  const relevantGlosas = input.glosas.filter(
    (g) =>
      g.status !== 'cancelada' &&
      (hasPeriod ? inPeriod(g.glosaDate) || activeGuideIds.has(g.guideId) : true)
  );
  const recoveredAppealsCents = relevantGlosas.reduce((sum, g) => sum + g.recoveredValueCents, 0);
  const definitiveGlosaCents = relevantGlosas.reduce((sum, g) => sum + g.definitiveGlosaCents, 0);
  const glosedOpenCents = relevantGlosas.reduce((sum, g) => {
    if (g.status === 'aberta' || g.status === 'em_recurso') {
      return sum + Math.max(0, g.glosaValueCents - g.recoveredValueCents - g.definitiveGlosaCents);
    }
    return sum;
  }, 0);

  const analyzedGuides = activeGuides.filter((g) => ANALYZED_GUIDE_STATUSES.has(g.status));
  const baseApprovedOperatorCents = analyzedGuides.reduce((acc, g) => {
    const itemApproved = g.items.reduce((sum, it) => {
      if (it.approvedValueCents !== undefined) return sum + it.approvedValueCents;
      const itemGlosa = it.glosaValueCents ?? 0;
      return sum + Math.max(0, it.operatorShareCents - itemGlosa);
    }, 0);
    return acc + itemApproved;
  }, 0);
  const approvedOperatorCents = baseApprovedOperatorCents + recoveredAppealsCents;

  // 4. Recebido em caixa, retenções e estornos (operadora + coparticipação)
  const relevantRecons = input.reconciliations.filter((r) =>
    hasPeriod ? inPeriod(r.reconciliationDate) : true
  );
  const receivedOperatorCents = Math.max(
    0,
    relevantRecons.reduce((sum, r) => sum + (r.depositedValueCents - r.reversalCents), 0)
  );
  const withholdingCents = relevantRecons.reduce((sum, r) => sum + r.retentionCents, 0);
  let reversedCents = relevantRecons.reduce((sum, r) => sum + r.reversalCents, 0);

  const operatorTitles = (input.receivableTitles ?? []).filter(
    (t) =>
      t.status !== 'cancelada' &&
      !t.canceledAt &&
      (t.origin === 'convenio_guia' || t.origin === 'convenio_lote') &&
      (hasPeriod ? inPeriod(t.competenceDate) : true)
  );
  const copaymentTitles = (input.receivableTitles ?? []).filter(
    (t) =>
      t.status !== 'cancelada' &&
      !t.canceledAt &&
      t.origin === 'convenio_coparticipacao' &&
      (hasPeriod ? inPeriod(t.competenceDate) : true)
  );
  const copayTitleIds = new Set(copaymentTitles.map((t) => t.id));

  let receivedCopaymentCents = 0;
  for (const rec of input.receiptRecords ?? []) {
    if (!copayTitleIds.has(rec.receivableTitleId)) continue;
    if (hasPeriod && !inPeriod(rec.receivedAt)) continue;
    receivedCopaymentCents += Math.max(0, rec.netAmountCents - rec.reversedAmountCents);
    reversedCents += Math.max(0, rec.reversedAmountCents);
  }
  const totalReceivedCents = receivedOperatorCents + receivedCopaymentCents;

  // 5. Saldos em aberto (títulos a receber + parcela aprovada ainda não titulada, sem dupla contagem)
  const titledOperatorPending = operatorTitles.reduce(
    (sum, t) =>
      sum +
      t.installments.reduce((s, inst) => s + Math.max(0, inst.amountCents - inst.paidAmountCents), 0),
    0
  );
  const totalSettledOperatorCents = Math.max(
    0,
    relevantRecons.reduce(
      (sum, r) =>
        sum +
        (r.depositedValueCents + r.retentionCents + r.contractualDiscountCents - r.reversalCents),
      0
    )
  );
  const outstandingOperatorCents =
    operatorTitles.length > 0
      ? titledOperatorPending
      : Math.max(0, approvedOperatorCents - totalSettledOperatorCents);

  const titledCopaymentPending = copaymentTitles.reduce(
    (sum, t) =>
      sum +
      t.installments.reduce((s, inst) => s + Math.max(0, inst.amountCents - inst.paidAmountCents), 0),
    0
  );
  const untitledCopaymentCents = activeGuides
    .filter((g) => g.totalPatientCopaymentCents > 0 && !g.patientCopaymentReceivableId)
    .reduce((sum, g) => sum + g.totalPatientCopaymentCents, 0);
  const outstandingCopaymentCents = titledCopaymentPending + untitledCopaymentCents;
  const totalOutstandingCents = outstandingOperatorCents + outstandingCopaymentCents;

  // 6. Remuneração profissional vinculada a convênios (deduplicada entre feeCalculationRecords e commissionEntries)
  const guideAppointmentIds = new Set(
    activeGuides.map((g) => g.appointmentId).filter((id): id is EntityId => Boolean(id))
  );
  const insuranceTitleIds = new Set([
    ...operatorTitles.map((t) => t.id),
    ...copaymentTitles.map((t) => t.id),
  ]);
  const countedCommissionIds = new Set<EntityId>();
  let professionalRemunerationCents = 0;

  for (const fee of input.feeCalculationRecords ?? []) {
    if (fee.status === 'estornado') continue;
    if (hasPeriod && !inPeriod(fee.referenceDate)) continue;
    if (!fee.appointmentId || !guideAppointmentIds.has(fee.appointmentId)) continue;
    professionalRemunerationCents += Math.max(0, fee.calculatedFeeCents);
    if (fee.linkedCommissionEntryId) countedCommissionIds.add(fee.linkedCommissionEntryId);
  }

  for (const comm of input.commissionEntries ?? []) {
    if (comm.status === 'reversed') continue;
    if (countedCommissionIds.has(comm.id)) continue;
    if (hasPeriod && !inPeriod(comm.referenceDate)) continue;
    if (!comm.receivableTitleId || !insuranceTitleIds.has(comm.receivableTitleId)) continue;
    professionalRemunerationCents += Math.max(0, comm.commissionAmountCents);
  }

  return {
    clinicalProductionCents,
    confirmedExecutionsCount,
    billedOperatorCents,
    billedPatientCopaymentCents,
    billedTotalCents,
    approvedOperatorCents,
    glosedOpenCents,
    recoveredAppealsCents,
    definitiveGlosaCents,
    receivedOperatorCents,
    receivedCopaymentCents,
    totalReceivedCents,
    withholdingCents,
    reversedCents,
    outstandingOperatorCents,
    outstandingCopaymentCents,
    totalOutstandingCents,
    professionalRemunerationCents,
    partnerClinicRevenueCents,
    ownClinicBilledCents,
    manualModeDisclaimer: MANUAL_INSURANCE_WORKFLOW_DISCLAIMER,
  };
}

