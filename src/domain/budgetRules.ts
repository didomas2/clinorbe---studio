import {
  allocateInstallmentsCents,
  computeNetAmountCents,
  formatCentsBRL,
} from '@/src/domain/financialMath';
import { addDaysToIsoDate, isValidCivilDate } from '@/src/lib/date';
import {
  CreateReceivableInput,
  validateCreateReceivableInput,
} from '@/src/domain/receivablesRules';
import {
  BasisPoints,
  Budget,
  BudgetItem,
  BudgetItemAcceptanceStatus,
  BudgetStatus,
  Clinic,
  EntityId,
  MoneyCents,
  Patient,
  PricingCalculationSnapshot,
  ProcedureCatalogItem,
  Professional,
  TreatmentPlan,
} from '@/src/types/models';

export interface BudgetItemInput {
  id?: EntityId;
  procedureId?: EntityId;
  procedureCodeSnapshot?: string;
  nameSnapshot: string;
  specialtySnapshot?: string;
  quantity: number;
  unitPriceCents: MoneyCents;
  discountCents: MoneyCents;
  notes?: string;
  /** HT-DEV-CZ-I007: Optional planning linkage & frozen pricing snapshot */
  treatmentPlanStageId?: EntityId;
  alternativeId?: EntityId;
  phaseName?: string;
  phaseOrder?: number;
  teeth?: string[];
  anatomicalRegion?: string;
  pricingSnapshotId?: EntityId;
  pricingUnitSnapshotCents?: MoneyCents;
  pricingSnapshotCapturedAt?: string;
  /** Strictly internal management fields — stripped from all patient-facing outputs */
  internalCostSnapshotCents?: MoneyCents;
  internalMarginBpSnapshot?: BasisPoints;
  acceptanceStatus?: BudgetItemAcceptanceStatus;
}

export interface BudgetInput {
  patientId: EntityId;
  professionalId: EntityId;
  treatmentPlanId?: EntityId;
  treatmentAlternativeId?: EntityId;
  selectedPhaseNames?: string[];
  title: string;
  status: BudgetStatus;
  issueDate: string; // YYYY-MM-DD
  validUntil?: string; // YYYY-MM-DD
  validityDays?: number;
  items: BudgetItemInput[];
  globalDiscountCents: MoneyCents;
  suggestedInstallmentCount?: number;
  suggestedDownPaymentCents?: MoneyCents;
  suggestedIntervalDays?: number;
  suggestedPaymentSummary?: string;
  negotiationNotes?: string;
  notes?: string;
  legalGuardianName?: string;
  legalGuardianContact?: string;
  legalGuardianDocumentDemo?: string;
  financialResponsibleName?: string;
  financialResponsibleContact?: string;
  financialResponsibleDocumentDemo?: string;
  financialResponsibleRelation?: string;
}

export interface ConvertBudgetToReceivableInput {
  categoryId: EntityId;
  costCenterId?: EntityId;
  issueDate: string; // YYYY-MM-DD
  competenceDate: string; // YYYY-MM-DD
  firstDueDate: string; // YYYY-MM-DD
  installmentCount: number;
  downPaymentCents?: MoneyCents;
  intervalDays?: number;
  paymentMethodId?: EntityId;
  financialResponsibleName?: string;
  notes?: string;
}

export interface ComputedBudgetTotals {
  subtotalCents: MoneyCents;
  itemDiscountsTotalCents: MoneyCents;
  globalDiscountCents: MoneyCents;
  netTotalCents: MoneyCents;
  normalizedItems: Array<BudgetItemInput & { totalCents: MoneyCents }>;
}

export interface PartialAcceptanceCalculation {
  acceptedItemIds: EntityId[];
  acceptedPhaseNames: string[];
  isPartial: boolean;
  acceptedSubtotalCents: MoneyCents;
  acceptedItemDiscountsCents: MoneyCents;
  acceptedGlobalDiscountCents: MoneyCents;
  acceptedDiscountCents: MoneyCents;
  acceptedTotalCents: MoneyCents;
  installmentPreviewCents: MoneyCents[];
}

export interface PatientFacingQuotationItem {
  id: EntityId;
  procedureCodeSnapshot?: string;
  nameSnapshot: string;
  specialtySnapshot?: string;
  phaseName?: string;
  phaseOrder?: number;
  teeth?: string[];
  anatomicalRegion?: string;
  quantity: number;
  unitPriceCents: MoneyCents;
  discountCents: MoneyCents;
  totalCents: MoneyCents;
  acceptanceStatus?: BudgetItemAcceptanceStatus;
  notes?: string;
}

/**
 * Strictly allowlisted patient-facing commercial projection.
 * Internal costs, profit margins, markup, break-even, and pricing calculation
 * internals are NEVER included in this structure.
 */
export interface PatientFacingQuotationView {
  id: EntityId;
  code: string;
  versionNumber: number;
  title: string;
  status: BudgetStatus;
  issueDate: string;
  validUntil?: string;
  clinicName: string;
  clinicPhone?: string;
  clinicEmail?: string;
  clinicAddress?: string;
  patientName: string;
  patientCode?: string;
  professionalName: string;
  professionalRegistration?: string;
  legalGuardian?: {
    name: string;
    contact?: string;
    documentDemo?: string;
  };
  financialResponsible?: {
    name: string;
    contact?: string;
    documentDemo?: string;
    relation?: string;
  };
  items: PatientFacingQuotationItem[];
  subtotalCents: MoneyCents;
  itemDiscountsTotalCents: MoneyCents;
  globalDiscountCents: MoneyCents;
  netTotalCents: MoneyCents;
  partialAcceptance: boolean;
  acceptedTotalCents?: MoneyCents;
  suggestedPaymentSummary?: string;
  suggestedInstallmentCount?: number;
  suggestedDownPaymentCents?: MoneyCents;
  installmentPreviewCents: MoneyCents[];
  notes?: string;
}

const FORBIDDEN_PATIENT_DOC_KEYS = [
  'internalcost',
  'internalmargin',
  'totalcostcents',
  'directvariablecost',
  'directstructurerental',
  'fixedcost',
  'contributionmargin',
  'profitmargin',
  'effectiveprofitmargin',
  'costmarkup',
  'operatingresult',
  'breakeven',
  'margem de lucro',
  'custo interno',
  'custo variável',
  'custo fixo',
];

export function computeBudgetItemTotalCents(
  quantity: number,
  unitPriceCents: MoneyCents,
  discountCents: MoneyCents
): MoneyCents {
  const qty = Math.max(0, Math.round(quantity));
  const unit = Math.max(0, Math.round(unitPriceCents));
  const disc = Math.max(0, Math.round(discountCents));
  return Math.max(0, qty * unit - disc);
}

export function computeBudgetTotals(
  items: BudgetItemInput[],
  globalDiscountCents: MoneyCents
): ComputedBudgetTotals {
  let subtotalCents = 0;
  let itemDiscountsTotalCents = 0;

  const normalizedItems = items.map((item) => {
    const qty = Math.max(0, Math.round(item.quantity));
    const unit = Math.max(0, Math.round(item.unitPriceCents));
    const disc = Math.max(0, Math.round(item.discountCents));
    const lineGross = qty * unit;
    const totalCents = Math.max(0, lineGross - disc);
    subtotalCents += lineGross;
    itemDiscountsTotalCents += disc;
    return {
      ...item,
      quantity: qty,
      unitPriceCents: unit,
      discountCents: disc,
      totalCents,
    };
  });

  const globalDisc = Math.max(0, Math.round(globalDiscountCents));
  const netTotalCents = Math.max(0, subtotalCents - itemDiscountsTotalCents - globalDisc);

  return {
    subtotalCents,
    itemDiscountsTotalCents,
    globalDiscountCents: globalDisc,
    netTotalCents,
    normalizedItems,
  };
}

/**
 * Deterministic BigInt half-up rounding for proportional integer-cent division:
 * round((numerator * multiplier) / denominator) without IEEE-754 float drift.
 */
export function deterministicProportionalCents(
  baseCents: MoneyCents,
  partWeightCents: MoneyCents,
  totalWeightCents: MoneyCents
): MoneyCents {
  if (baseCents <= 0 || partWeightCents <= 0 || totalWeightCents <= 0) return 0;
  if (partWeightCents >= totalWeightCents) return Math.round(baseCents);
  const num = BigInt(Math.round(baseCents)) * BigInt(Math.round(partWeightCents));
  const den = BigInt(Math.round(totalWeightCents));
  const rounded = (num + den / 2n) / den;
  return Number(rounded);
}

export function computeConfigurableValidUntil(
  issueDate: string,
  validityDays?: number,
  explicitValidUntil?: string
): string | undefined {
  if (explicitValidUntil && isValidCivilDate(explicitValidUntil)) {
    return explicitValidUntil;
  }
  if (
    validityDays !== undefined &&
    Number.isInteger(validityDays) &&
    validityDays >= 1 &&
    validityDays <= 365 &&
    isValidCivilDate(issueDate)
  ) {
    return addDaysToIsoDate(issueDate, validityDays);
  }
  return explicitValidUntil;
}

export function buildQuotationItemsFromTreatmentPlan(params: {
  plan: TreatmentPlan;
  procedures: ProcedureCatalogItem[];
  pricingSnapshots: PricingCalculationSnapshot[];
  alternativeId?: EntityId;
  selectedPhaseNames?: string[];
  selectedStageIds?: EntityId[];
  unitPriceOverridesByStageId?: Record<EntityId, MoneyCents>;
  fallbackUnitPriceCents?: MoneyCents;
}): { ok: true; items: BudgetItemInput[] } | { ok: false; error: string } {
  const activeStages = params.plan.stages.filter((s) => s.status !== 'cancelada');
  if (activeStages.length === 0) {
    return { ok: false, error: 'O plano de tratamento não possui etapas ativas para orçamentação.' };
  }

  let selectedStages = activeStages;

  if (params.alternativeId) {
    const altExists = (params.plan.alternatives ?? []).some((a) => a.id === params.alternativeId);
    if (!altExists) {
      return { ok: false, error: 'Alternativa terapêutica selecionada não pertence ao plano.' };
    }
    selectedStages = selectedStages.filter(
      (s) => s.alternativeId === params.alternativeId || !s.alternativeId
    );
  }

  if (params.selectedPhaseNames && params.selectedPhaseNames.length > 0) {
    const phaseSet = new Set(params.selectedPhaseNames.map((p) => p.trim().toLowerCase()));
    selectedStages = selectedStages.filter(
      (s) => s.phaseName && phaseSet.has(s.phaseName.trim().toLowerCase())
    );
  }

  if (params.selectedStageIds && params.selectedStageIds.length > 0) {
    const stageSet = new Set(params.selectedStageIds);
    selectedStages = selectedStages.filter((s) => stageSet.has(s.id));
  }

  if (selectedStages.length === 0) {
    return {
      ok: false,
      error: 'Nenhuma etapa ativa corresponde à alternativa, fase ou procedimentos selecionados.',
    };
  }

  const procMap = new Map(params.procedures.map((p) => [p.id, p]));
  const approvedSnapByProc = new Map<EntityId, PricingCalculationSnapshot>();
  const sortedApproved = [...params.pricingSnapshots]
    .filter((snap) => snap.status === 'aprovada')
    .sort((a, b) => (b.approvedAt ?? b.updatedAt).localeCompare(a.approvedAt ?? a.updatedAt));
  for (const snap of sortedApproved) {
    if (!approvedSnapByProc.has(snap.procedureId)) {
      approvedSnapByProc.set(snap.procedureId, snap);
    }
  }

  const items: BudgetItemInput[] = [];
  for (const stage of selectedStages) {
    const proc = stage.procedureId ? procMap.get(stage.procedureId) : undefined;
    const snap = stage.procedureId ? approvedSnapByProc.get(stage.procedureId) : undefined;
    const overridePrice = params.unitPriceOverridesByStageId?.[stage.id];
    const resolvedUnitPriceCents =
      overridePrice !== undefined && overridePrice > 0
        ? Math.round(overridePrice)
        : snap && snap.approvedPriceCents > 0
          ? snap.approvedPriceCents
          : proc?.financialPrep?.referenceFeeCents && proc.financialPrep.referenceFeeCents > 0
            ? proc.financialPrep.referenceFeeCents
            : params.fallbackUnitPriceCents && params.fallbackUnitPriceCents > 0
              ? Math.round(params.fallbackUnitPriceCents)
              : 0;

    if (resolvedUnitPriceCents <= 0) {
      return {
        ok: false,
        error: `A etapa "${stage.title}" não possui preço aprovado na precificação nem valor de referência. Informe o valor unitário antes de gerar o orçamento.`,
      };
    }

    items.push({
      procedureId: stage.procedureId,
      procedureCodeSnapshot: proc?.code,
      nameSnapshot: stage.title || stage.procedureNameSnapshot,
      specialtySnapshot: proc?.specialty ?? params.plan.specialty,
      quantity: 1,
      unitPriceCents: resolvedUnitPriceCents,
      discountCents: 0,
      notes: stage.notes,
      treatmentPlanStageId: stage.id,
      alternativeId: stage.alternativeId,
      phaseName: stage.phaseName,
      phaseOrder: stage.phaseOrder,
      teeth: stage.teeth ? [...stage.teeth] : undefined,
      anatomicalRegion: stage.anatomicalRegion,
      pricingSnapshotId: snap?.id,
      pricingUnitSnapshotCents: resolvedUnitPriceCents,
      pricingSnapshotCapturedAt: snap?.approvedAt ?? snap?.updatedAt ?? new Date().toISOString(),
      // Internal management snapshot — strictly stripped from patient-facing outputs
      internalCostSnapshotCents: snap?.memory?.totalEstimatedCostCents,
      internalMarginBpSnapshot: snap?.memory?.operatingMarginOnGrossBp,
      acceptanceStatus: 'pendente',
    });
  }

  return { ok: true, items };
}

/**
 * Computes deterministic integer-cent totals for full or partial quotation acceptance
 * (selected by item IDs and/or treatment phase names).
 */
export function computePartialAcceptanceTotals(
  budget: Budget,
  params: {
    acceptedItemIds?: EntityId[];
    acceptedPhaseNames?: string[];
    installmentCount?: number;
    downPaymentCents?: MoneyCents;
  }
): { ok: true; data: PartialAcceptanceCalculation } | { ok: false; error: string } {
  const allItems = budget.items;
  if (allItems.length === 0) {
    return { ok: false, error: 'Orçamento sem itens não pode receber aceite.' };
  }

  const itemById = new Map(allItems.map((it) => [it.id, it]));
  const selectedIds = new Set<EntityId>();

  if (params.acceptedItemIds && params.acceptedItemIds.length > 0) {
    for (const id of params.acceptedItemIds) {
      if (!itemById.has(id)) {
        return {
          ok: false,
          error: `Item de orçamento inválido selecionado para aceite (${id}).`,
        };
      }
      selectedIds.add(id);
    }
  }

  if (params.acceptedPhaseNames && params.acceptedPhaseNames.length > 0) {
    const phaseSet = new Set(params.acceptedPhaseNames.map((p) => p.trim().toLowerCase()));
    let matchedPhase = false;
    for (const item of allItems) {
      if (item.phaseName && phaseSet.has(item.phaseName.trim().toLowerCase())) {
        selectedIds.add(item.id);
        matchedPhase = true;
      }
    }
    if (!matchedPhase && selectedIds.size === 0) {
      return {
        ok: false,
        error: 'Nenhuma fase selecionada corresponde aos itens deste orçamento.',
      };
    }
  }

  // If neither items nor phases were passed, treat as full acceptance
  if (
    (!params.acceptedItemIds || params.acceptedItemIds.length === 0) &&
    (!params.acceptedPhaseNames || params.acceptedPhaseNames.length === 0)
  ) {
    allItems.forEach((it) => selectedIds.add(it.id));
  }

  if (selectedIds.size === 0) {
    return { ok: false, error: 'Selecione ao menos um item ou fase para registrar o aceite.' };
  }

  const chosenItems = allItems.filter((it) => selectedIds.has(it.id));
  const isPartial = chosenItems.length < allItems.length;

  const acceptedSubtotalCents = chosenItems.reduce(
    (sum, it) => sum + Math.round(it.quantity) * Math.round(it.unitPriceCents),
    0
  );
  const acceptedItemDiscountsCents = chosenItems.reduce(
    (sum, it) => sum + Math.round(it.discountCents),
    0
  );
  const acceptedAfterItemDiscounts = Math.max(
    0,
    acceptedSubtotalCents - acceptedItemDiscountsCents
  );
  const totalAfterItemDiscounts = Math.max(
    0,
    budget.subtotalCents - budget.itemDiscountsTotalCents
  );

  let acceptedGlobalDiscountCents = 0;
  if (!isPartial) {
    acceptedGlobalDiscountCents = Math.round(budget.globalDiscountCents);
  } else if (budget.globalDiscountCents > 0 && totalAfterItemDiscounts > 0) {
    acceptedGlobalDiscountCents = deterministicProportionalCents(
      budget.globalDiscountCents,
      acceptedAfterItemDiscounts,
      totalAfterItemDiscounts
    );
    if (acceptedGlobalDiscountCents >= acceptedAfterItemDiscounts && acceptedAfterItemDiscounts > 0) {
      acceptedGlobalDiscountCents = acceptedAfterItemDiscounts - 1;
    }
  }

  const acceptedDiscountCents = acceptedItemDiscountsCents + acceptedGlobalDiscountCents;
  const acceptedTotalCents = computeNetAmountCents(
    acceptedSubtotalCents,
    acceptedDiscountCents,
    0
  );

  if (acceptedTotalCents <= 0) {
    return {
      ok: false,
      error: 'O valor líquido aceito deve ser maior que zero.',
    };
  }

  const down = Math.min(
    acceptedTotalCents,
    Math.max(0, Math.round(params.downPaymentCents ?? budget.suggestedDownPaymentCents ?? 0))
  );
  const remaining = Math.max(0, acceptedTotalCents - down);
  const instCount = Math.max(
    1,
    Math.min(48, Math.round(params.installmentCount ?? budget.suggestedInstallmentCount ?? 1))
  );
  const installmentPreviewCents =
    remaining > 0 ? allocateInstallmentsCents(remaining, instCount) : [];

  const acceptedPhaseNames = Array.from(
    new Set(chosenItems.map((it) => it.phaseName?.trim()).filter((v): v is string => Boolean(v)))
  );

  return {
    ok: true,
    data: {
      acceptedItemIds: chosenItems.map((it) => it.id),
      acceptedPhaseNames,
      isPartial,
      acceptedSubtotalCents,
      acceptedItemDiscountsCents,
      acceptedGlobalDiscountCents,
      acceptedDiscountCents,
      acceptedTotalCents,
      installmentPreviewCents,
    },
  };
}

/**
 * Builds a strictly patient-safe quotation view.
 * Explicitly strips internal cost snapshots, margins, markup, and pricing engine internals.
 */
export function buildPatientFacingQuotationView(params: {
  budget: Budget;
  patient?: Patient;
  clinic?: Clinic;
  professional?: Professional;
}): PatientFacingQuotationView {
  const { budget, patient, clinic, professional } = params;
  const effectiveNet =
    budget.status === 'aceito' && budget.acceptedTotalCents !== undefined
      ? budget.acceptedTotalCents
      : budget.netTotalCents;
  const down = Math.min(
    effectiveNet,
    Math.max(0, Math.round(budget.suggestedDownPaymentCents ?? 0))
  );
  const remaining = Math.max(0, effectiveNet - down);
  const instCount = Math.max(1, Math.min(48, Math.round(budget.suggestedInstallmentCount ?? 1)));
  const installmentPreviewCents =
    remaining > 0 ? allocateInstallmentsCents(remaining, instCount) : [];

  const legalName = budget.legalGuardianName?.trim() || patient?.guardianName?.trim();
  const legalContact = budget.legalGuardianContact?.trim() || patient?.guardianContact?.trim();
  const finName = budget.financialResponsibleName?.trim();

  return {
    id: budget.id,
    code: budget.code,
    versionNumber: budget.versionNumber ?? 1,
    title: budget.title,
    status: budget.status,
    issueDate: budget.issueDate,
    validUntil: budget.validUntil,
    clinicName: clinic?.tradeName || clinic?.name || 'Clínica Demonstrativa',
    clinicPhone: clinic?.phone,
    clinicEmail: clinic?.email,
    clinicAddress: clinic?.address,
    patientName: patient?.fullName ?? 'Paciente',
    patientCode: patient?.internalCode,
    professionalName: professional?.name ?? 'Profissional Responsável',
    professionalRegistration: professional
      ? `${professional.council} ${professional.registrationNumber}`
      : undefined,
    legalGuardian: legalName
      ? {
          name: legalName,
          contact: legalContact || undefined,
          documentDemo: budget.legalGuardianDocumentDemo?.trim() || undefined,
        }
      : undefined,
    financialResponsible: finName
      ? {
          name: finName,
          contact: budget.financialResponsibleContact?.trim() || undefined,
          documentDemo: budget.financialResponsibleDocumentDemo?.trim() || undefined,
          relation: budget.financialResponsibleRelation?.trim() || undefined,
        }
      : undefined,
    items: budget.items.map((item) => ({
      id: item.id,
      procedureCodeSnapshot: item.procedureCodeSnapshot,
      nameSnapshot: item.nameSnapshot,
      specialtySnapshot: item.specialtySnapshot,
      phaseName: item.phaseName,
      phaseOrder: item.phaseOrder,
      teeth: item.teeth ? [...item.teeth] : undefined,
      anatomicalRegion: item.anatomicalRegion,
      quantity: item.quantity,
      unitPriceCents: item.unitPriceCents,
      discountCents: item.discountCents,
      totalCents: item.totalCents,
      acceptanceStatus: item.acceptanceStatus,
      notes: item.notes,
    })),
    subtotalCents: budget.subtotalCents,
    itemDiscountsTotalCents: budget.itemDiscountsTotalCents,
    globalDiscountCents: budget.globalDiscountCents,
    netTotalCents: budget.netTotalCents,
    partialAcceptance: Boolean(budget.partialAcceptance),
    acceptedTotalCents: budget.acceptedTotalCents,
    suggestedPaymentSummary:
      budget.suggestedPaymentSummary ||
      (instCount > 1
        ? `${down > 0 ? `Entrada ${formatCentsBRL(down)} + ` : ''}${instCount}x de ${formatCentsBRL(installmentPreviewCents[0] ?? 0)}`
        : undefined),
    suggestedInstallmentCount: budget.suggestedInstallmentCount,
    suggestedDownPaymentCents: budget.suggestedDownPaymentCents,
    installmentPreviewCents,
    notes: budget.notes,
  };
}

/**
 * Guard helper verifying that a serialized patient-facing quotation/contract payload
 * does not leak internal cost or profit margin fields.
 */
export function containsForbiddenInternalCostLeak(payload: unknown): boolean {
  const serialized = typeof payload === 'string' ? payload : JSON.stringify(payload ?? '');
  const lowered = serialized.toLowerCase();
  return FORBIDDEN_PATIENT_DOC_KEYS.some((key) => lowered.includes(key));
}

export function generateNextBudgetCode(existingBudgets: Budget[]): string {
  let maxNumber = 0;
  for (const b of existingBudgets) {
    const match = /^ORC-(\d+)(?:-V\d+)?$/i.exec(b.code.trim());
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxNumber) {
        maxNumber = n;
      }
    }
  }
  const next = maxNumber + 1;
  return `ORC-${String(next).padStart(4, '0')}`;
}

export function generateBudgetRevisionCode(parentCode: string, nextVersion: number): string {
  const base = parentCode.trim().replace(/-V\d+$/i, '');
  return `${base}-V${nextVersion}`;
}

export function isBudgetEditable(budget: Budget): boolean {
  return (
    !budget.convertedReceivableTitleId &&
    !budget.supersededByBudgetId &&
    budget.status !== 'aceito' &&
    budget.status !== 'cancelado'
  );
}

export function validateBudgetInput(input: BudgetInput): Record<string, string> {
  const errors: Record<string, string> = {};

  if (!input.patientId) {
    errors.patientId = 'Selecione o paciente para o orçamento.';
  }
  if (!input.professionalId) {
    errors.professionalId = 'Selecione o profissional responsável pelo orçamento.';
  }
  if (!input.title.trim()) {
    errors.title = 'Informe um título para o orçamento.';
  }
  if (!isValidCivilDate(input.issueDate)) {
    errors.issueDate = 'Informe uma data de emissão válida.';
  }
  if (
    input.validityDays !== undefined &&
    (!Number.isInteger(input.validityDays) || input.validityDays < 1 || input.validityDays > 365)
  ) {
    errors.validUntil = 'Prazo de validade deve ser um número inteiro entre 1 e 365 dias.';
  }
  if (input.validUntil && !isValidCivilDate(input.validUntil)) {
    errors.validUntil = 'Data de validade inválida.';
  }
  if (
    input.validUntil &&
    isValidCivilDate(input.issueDate) &&
    isValidCivilDate(input.validUntil) &&
    input.validUntil < input.issueDate
  ) {
    errors.validUntil = 'A validade não pode ser anterior à data de emissão.';
  }
  if (
    input.suggestedInstallmentCount !== undefined &&
    (!Number.isInteger(input.suggestedInstallmentCount) ||
      input.suggestedInstallmentCount < 1 ||
      input.suggestedInstallmentCount > 48)
  ) {
    errors.suggestedInstallmentCount = 'Número sugerido de parcelas deve ser entre 1 e 48.';
  }
  if (
    input.suggestedDownPaymentCents !== undefined &&
    (!Number.isInteger(input.suggestedDownPaymentCents) || input.suggestedDownPaymentCents < 0)
  ) {
    errors.suggestedDownPaymentCents = 'Valor de entrada sugerido inválido.';
  }
  if (!Array.isArray(input.items) || input.items.length === 0) {
    errors.items = 'Adicione pelo menos um item ao orçamento.';
    return errors;
  }

  for (let i = 0; i < input.items.length; i += 1) {
    const item = input.items[i];
    if (!item.nameSnapshot.trim()) {
      errors.items = `Item ${i + 1}: informe a descrição do procedimento ou item.`;
      break;
    }
    if (!Number.isInteger(item.quantity) || item.quantity < 1) {
      errors.items = `Item ${i + 1}: quantidade deve ser um número inteiro maior ou igual a 1.`;
      break;
    }
    if (!Number.isInteger(item.unitPriceCents) || item.unitPriceCents <= 0) {
      errors.items = `Item ${i + 1}: valor unitário deve ser maior que zero.`;
      break;
    }
    if (!Number.isInteger(item.discountCents) || item.discountCents < 0) {
      errors.items = `Item ${i + 1}: desconto não pode ser negativo.`;
      break;
    }
    const lineGross = item.quantity * item.unitPriceCents;
    if (item.discountCents > lineGross) {
      errors.items = `Item ${i + 1}: o desconto do item não pode exceder o subtotal da linha.`;
      break;
    }
  }

  if (!Number.isInteger(input.globalDiscountCents) || input.globalDiscountCents < 0) {
    errors.globalDiscountCents = 'Desconto global não pode ser negativo.';
  }

  const totals = computeBudgetTotals(input.items, input.globalDiscountCents);
  if (totals.netTotalCents <= 0 && !errors.items) {
    errors.globalDiscountCents =
      'O valor líquido final do orçamento deve ser maior que zero após os descontos.';
  }
  if (
    input.suggestedDownPaymentCents !== undefined &&
    input.suggestedDownPaymentCents > totals.netTotalCents &&
    !errors.suggestedDownPaymentCents
  ) {
    errors.suggestedDownPaymentCents =
      'A entrada sugerida não pode ser maior que o valor líquido do orçamento.';
  }

  return errors;
}

export function buildBudgetReceivableInput(
  budget: Budget,
  input: ConvertBudgetToReceivableInput
): CreateReceivableInput {
  // Respect frozen partial-acceptance amounts when present (never bill unaccepted items)
  const usePartialFrozen =
    Boolean(budget.partialAcceptance) &&
    budget.acceptedSubtotalCents !== undefined &&
    budget.acceptedTotalCents !== undefined;

  const grossAmountCents = usePartialFrozen
    ? budget.acceptedSubtotalCents!
    : budget.subtotalCents;
  const totalDiscount = usePartialFrozen
    ? budget.acceptedDiscountCents ?? Math.max(0, grossAmountCents - budget.acceptedTotalCents!)
    : budget.itemDiscountsTotalCents + budget.globalDiscountCents;
  const computedNet = computeNetAmountCents(grossAmountCents, totalDiscount, 0);

  return {
    patientId: budget.patientId,
    professionalId: budget.professionalId,
    treatmentPlanId: budget.treatmentPlanId,
    budgetId: budget.id,
    categoryId: input.categoryId,
    costCenterId: input.costCenterId,
    origin: 'orcamento',
    description: usePartialFrozen
      ? `Orçamento ${budget.code} (aceite parcial) — ${budget.title}`
      : `Orçamento ${budget.code} — ${budget.title}`,
    grossAmountCents,
    discountCents: totalDiscount,
    additionCents: 0,
    issueDate: input.issueDate,
    competenceDate: input.competenceDate,
    firstDueDate: input.firstDueDate,
    installmentCount: input.installmentCount,
    downPaymentCents: input.downPaymentCents ?? 0,
    intervalDays: input.intervalDays ?? 30,
    paymentMethodId: input.paymentMethodId,
    financialResponsibleName:
      input.financialResponsibleName?.trim() ||
      budget.financialResponsibleName?.trim() ||
      undefined,
    notes:
      input.notes?.trim() ||
      `Gerado a partir da conversão do orçamento comercial ${budget.code} (valor líquido ${computedNet}).`,
  };
}

export function validateConvertBudgetInput(
  budget: Budget,
  input: ConvertBudgetToReceivableInput
): Record<string, string> {
  const errors: Record<string, string> = {};

  if (budget.convertedReceivableTitleId) {
    errors.budget =
      'Este orçamento já foi convertido em conta a receber. Não é permitido duplicar a conversão.';
    return errors;
  }

  if (budget.supersededByBudgetId) {
    errors.budget =
      'Esta versão histórica do orçamento foi substituída por uma revisão posterior e não pode ser convertida.';
    return errors;
  }

  if (budget.status === 'cancelado' || budget.status === 'recusado' || budget.status === 'expirado') {
    errors.budget =
      'Orçamentos cancelados, recusados ou expirados não podem ser convertidos em contas a receber.';
    return errors;
  }

  if (budget.status !== 'aceito') {
    errors.budget =
      'Apenas orçamentos explicitamente aceitos podem ser convertidos em contas a receber. Registre o aceite total ou parcial antes da geração financeira.';
    return errors;
  }

  if (budget.partialAcceptance) {
    const acceptedItems = budget.items.filter((it) => it.acceptanceStatus === 'aceito');
    if (acceptedItems.length === 0) {
      errors.budget =
        'Orçamento com aceite parcial sem itens explicitamente aceitos não pode gerar contas a receber.';
      return errors;
    }
  }

  const effectiveNet =
    budget.partialAcceptance && budget.acceptedTotalCents !== undefined
      ? budget.acceptedTotalCents
      : budget.netTotalCents;

  if (effectiveNet <= 0) {
    errors.budget = 'Orçamento sem valor líquido positivo não pode ser convertido.';
    return errors;
  }

  const recInput = buildBudgetReceivableInput(budget, input);
  return validateCreateReceivableInput(recInput);
}

export function mapNormalizedItemsToBudgetItems(
  items: ComputedBudgetTotals['normalizedItems'],
  generateId: () => string
): BudgetItem[] {
  return items.map((item) => ({
    id: item.id || generateId(),
    procedureId: item.procedureId || undefined,
    procedureCodeSnapshot: item.procedureCodeSnapshot?.trim() || undefined,
    nameSnapshot: item.nameSnapshot.trim(),
    specialtySnapshot: item.specialtySnapshot?.trim() || undefined,
    quantity: item.quantity,
    unitPriceCents: item.unitPriceCents,
    discountCents: item.discountCents,
    totalCents: item.totalCents,
    notes: item.notes?.trim() || undefined,
    treatmentPlanStageId: item.treatmentPlanStageId || undefined,
    alternativeId: item.alternativeId || undefined,
    phaseName: item.phaseName?.trim() || undefined,
    phaseOrder: item.phaseOrder,
    teeth: item.teeth && item.teeth.length > 0 ? [...item.teeth] : undefined,
    anatomicalRegion: item.anatomicalRegion?.trim() || undefined,
    pricingSnapshotId: item.pricingSnapshotId || undefined,
    pricingUnitSnapshotCents: item.pricingUnitSnapshotCents ?? item.unitPriceCents,
    pricingSnapshotCapturedAt: item.pricingSnapshotCapturedAt,
    internalCostSnapshotCents: item.internalCostSnapshotCents,
    internalMarginBpSnapshot: item.internalMarginBpSnapshot,
    acceptanceStatus: item.acceptanceStatus ?? 'pendente',
  }));
}
