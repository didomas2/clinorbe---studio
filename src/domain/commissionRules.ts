import { calculateBasisPointsCents, formatCentsBRL } from '@/src/domain/financialMath';
import { isValidCivilDate } from '@/src/lib/date';
import {
  Appointment,
  BasisPoints,
  CommissionBase,
  CommissionEntry,
  CommissionModality,
  CommissionRule,
  CommissionTrigger,
  EntityId,
  MoneyCents,
  ProcedureCatalogItem,
  ReceiptRecord,
  ReceivableTitle,
  TreatmentPlan,
} from '@/src/types/models';

export interface CommissionRuleInput {
  professionalId: EntityId;
  procedureId?: EntityId;
  modality: CommissionModality;
  fixedAmountCents?: MoneyCents;
  percentageBp?: BasisPoints;
  calculationBase: CommissionBase;
  trigger: CommissionTrigger;
  active: boolean;
  notes?: string;
}

export interface ManualCommissionEntryInput {
  professionalId: EntityId;
  patientId?: EntityId;
  procedureId?: EntityId;
  procedureNameSnapshot: string;
  baseAmountCents: MoneyCents;
  commissionAmountCents?: MoneyCents;
  referenceDate: string; // YYYY-MM-DD
  notes?: string;
}

export interface ProfessionalPayoutInput {
  professionalId: EntityId;
  periodStart: string; // YYYY-MM-DD
  periodEnd: string; // YYYY-MM-DD
  paidAt: string; // YYYY-MM-DD
  financialAccountId: EntityId;
  paymentMethodId: EntityId;
  commissionEntryIds: EntityId[];
  notes?: string;
}

export function validateCommissionRuleInput(
  input: CommissionRuleInput,
  existingRules: CommissionRule[],
  editingRuleId?: EntityId
): Record<string, string> {
  const errors: Record<string, string> = {};

  if (!input.professionalId) {
    errors.professionalId = 'Selecione o profissional para a regra de comissão.';
  }

  if (input.modality === 'fixed_cents') {
    if (!Number.isInteger(input.fixedAmountCents) || (input.fixedAmountCents ?? 0) <= 0) {
      errors.fixedAmountCents = 'Informe um valor fixo positivo em reais.';
    }
  } else if (input.modality === 'percentage_bp') {
    if (
      !Number.isInteger(input.percentageBp) ||
      (input.percentageBp ?? 0) <= 0 ||
      (input.percentageBp ?? 0) > 10000
    ) {
      errors.percentageBp = 'Informe um percentual entre 0,01% e 100,00%.';
    }
  }

  if (input.active && input.professionalId) {
    const duplicate = existingRules.find(
      (r) =>
        r.id !== editingRuleId &&
        r.active &&
        r.professionalId === input.professionalId &&
        (r.procedureId ?? '') === (input.procedureId ?? '')
    );
    if (duplicate) {
      errors.procedureId = input.procedureId
        ? 'Já existe uma regra ativa para este profissional e procedimento específico.'
        : 'Já existe uma regra geral ativa para este profissional.';
    }
  }

  return errors;
}

/**
 * Precedence:
 * 1) Active rule specific to (professionalId + procedureId)
 * 2) Active general rule for (professionalId) with no procedureId
 */
export function resolveCommissionRule(
  rules: CommissionRule[],
  professionalId: EntityId,
  procedureId?: EntityId
): CommissionRule | undefined {
  if (procedureId) {
    const exact = rules.find(
      (r) => r.active && r.professionalId === professionalId && r.procedureId === procedureId
    );
    if (exact) return exact;
  }
  return rules.find(
    (r) => r.active && r.professionalId === professionalId && !r.procedureId
  );
}

export function calculateCommissionCents(
  rule: Pick<CommissionRule, 'modality' | 'fixedAmountCents' | 'percentageBp'>,
  baseAmountCents: MoneyCents
): MoneyCents {
  if (rule.modality === 'none') return 0;
  if (rule.modality === 'fixed_cents') {
    return Math.max(0, Math.round(rule.fixedAmountCents ?? 0));
  }
  return calculateBasisPointsCents(Math.max(0, baseAmountCents), rule.percentageBp ?? 0);
}

export function formatBasisPointsPct(bp: BasisPoints): string {
  return `${(bp / 100).toFixed(2).replace('.', ',')}%`;
}

export function formatRuleDescriptionSnapshot(
  rule: CommissionRule,
  procedureName?: string
): string {
  const scope = rule.procedureId
    ? `Regra específica${procedureName ? ` (${procedureName})` : ''}`
    : 'Regra geral do profissional';

  if (rule.modality === 'none') {
    return `Sem repasse — ${scope}`;
  }
  if (rule.modality === 'fixed_cents') {
    return `${formatCentsBRL(rule.fixedAmountCents ?? 0)} fixo — ${scope}`;
  }
  return `${formatBasisPointsPct(rule.percentageBp ?? 0)} — ${scope}`;
}

export interface CommissionCandidateDraft {
  professionalId: EntityId;
  patientId?: EntityId;
  procedureId?: EntityId;
  procedureNameSnapshot: string;
  appointmentId?: EntityId;
  treatmentPlanId?: EntityId;
  treatmentStageId?: EntityId;
  receivableTitleId?: EntityId;
  receiptRecordId?: EntityId;
  ruleId: EntityId;
  ruleDescriptionSnapshot: string;
  sourceKey: string;
  baseAmountCents: MoneyCents;
  commissionAmountCents: MoneyCents;
  referenceDate: string;
  notes?: string;
}

export function buildPendingCommissionCandidates(params: {
  rules: CommissionRule[];
  existingEntries: CommissionEntry[];
  appointments: Appointment[];
  treatmentPlans: TreatmentPlan[];
  receivableTitles: ReceivableTitle[];
  receiptRecords: ReceiptRecord[];
  procedures: ProcedureCatalogItem[];
}): CommissionCandidateDraft[] {
  const {
    rules,
    existingEntries,
    appointments,
    treatmentPlans,
    receivableTitles,
    receiptRecords,
    procedures,
  } = params;

  const existingKeys = new Set(existingEntries.map((e) => e.sourceKey));
  const procMap = new Map(procedures.map((p) => [p.id, p]));
  const titleById = new Map(receivableTitles.map((t) => [t.id, t]));
  const titleByAppointment = new Map<string, ReceivableTitle>();
  for (const t of receivableTitles) {
    if (t.appointmentId && t.status !== 'cancelada') {
      titleByAppointment.set(t.appointmentId, t);
    }
  }

  const drafts: CommissionCandidateDraft[] = [];

  // 1) Trigger: procedure_completed on completed appointments
  for (const appt of appointments) {
    if (appt.status !== 'concluido') continue;
    const sourceKey = `appointment:${appt.id}`;
    if (existingKeys.has(sourceKey)) continue;

    const rule = resolveCommissionRule(rules, appt.professionalId, appt.procedureId);
    if (!rule || rule.trigger !== 'procedure_completed' || rule.modality === 'none') continue;

    const proc = appt.procedureId ? procMap.get(appt.procedureId) : undefined;
    const linkedTitle = titleByAppointment.get(appt.id);

    let baseCents = 0;
    if (rule.calculationBase === 'gross_procedure') {
      baseCents = linkedTitle?.grossAmountCents ?? proc?.financialPrep?.referenceFeeCents ?? 0;
    } else if (rule.calculationBase === 'net_after_discount') {
      baseCents = linkedTitle?.netAmountCents ?? proc?.financialPrep?.referenceFeeCents ?? 0;
    } else if (rule.calculationBase === 'actually_received') {
      baseCents = linkedTitle
        ? linkedTitle.installments.reduce((s, i) => s + i.paidAmountCents, 0)
        : 0;
    } else {
      baseCents = linkedTitle?.netAmountCents ?? proc?.financialPrep?.referenceFeeCents ?? 0;
    }

    const commissionCents = calculateCommissionCents(rule, baseCents);
    if (commissionCents <= 0) continue;

    existingKeys.add(sourceKey);
    drafts.push({
      professionalId: appt.professionalId,
      patientId: appt.patientId,
      procedureId: appt.procedureId,
      procedureNameSnapshot: appt.procedureNameSnapshot ?? proc?.name ?? 'Atendimento clínico',
      appointmentId: appt.id,
      treatmentPlanId: appt.treatmentPlanId,
      treatmentStageId: appt.treatmentStageId,
      receivableTitleId: linkedTitle?.id,
      ruleId: rule.id,
      ruleDescriptionSnapshot: formatRuleDescriptionSnapshot(rule, proc?.name),
      sourceKey,
      baseAmountCents: baseCents,
      commissionAmountCents: commissionCents,
      referenceDate: appt.date,
      notes: 'Apuração gerada a partir de atendimento concluído.',
    });
  }

  // 2) Trigger: procedure_completed on completed treatment plan stages without a counted appointment
  for (const plan of treatmentPlans) {
    for (const stage of plan.stages) {
      if (stage.status !== 'realizada') continue;
      if (stage.linkedAppointmentId && existingKeys.has(`appointment:${stage.linkedAppointmentId}`)) {
        continue;
      }
      const sourceKey = `stage:${plan.id}:${stage.id}`;
      if (existingKeys.has(sourceKey)) continue;

      const profId = stage.professionalId ?? plan.responsibleProfessionalId;
      const rule = resolveCommissionRule(rules, profId, stage.procedureId);
      if (!rule || rule.trigger !== 'procedure_completed' || rule.modality === 'none') continue;

      const proc = stage.procedureId ? procMap.get(stage.procedureId) : undefined;
      const baseCents = proc?.financialPrep?.referenceFeeCents ?? 0;
      const commissionCents = calculateCommissionCents(rule, baseCents);
      if (commissionCents <= 0) continue;

      existingKeys.add(sourceKey);
      drafts.push({
        professionalId: profId,
        patientId: plan.patientId,
        procedureId: stage.procedureId,
        procedureNameSnapshot: stage.procedureNameSnapshot ?? stage.title,
        treatmentPlanId: plan.id,
        treatmentStageId: stage.id,
        ruleId: rule.id,
        ruleDescriptionSnapshot: formatRuleDescriptionSnapshot(rule, proc?.name),
        sourceKey,
        baseAmountCents: baseCents,
        commissionAmountCents: commissionCents,
        referenceDate: (stage.completedAt ?? plan.updatedAt).slice(0, 10),
        notes: `Apuração gerada a partir de etapa realizada (${plan.title}).`,
      });
    }
  }

  // 3) Trigger: financial_receipt on non-reversed receipt records
  for (const rec of receiptRecords) {
    const netReceivedGross = Math.max(0, rec.grossAmountCents - rec.reversedAmountCents);
    if (netReceivedGross <= 0) continue;

    const sourceKey = `receipt:${rec.id}`;
    if (existingKeys.has(sourceKey)) continue;

    const title = titleById.get(rec.receivableTitleId);
    if (!title || !title.professionalId || title.status === 'cancelada') continue;

    const rule = resolveCommissionRule(rules, title.professionalId, title.procedureId);
    if (!rule || rule.trigger !== 'financial_receipt' || rule.modality === 'none') continue;

    const proc = title.procedureId ? procMap.get(title.procedureId) : undefined;
    const baseCents =
      rule.calculationBase === 'actually_received'
        ? netReceivedGross
        : rule.calculationBase === 'gross_procedure'
          ? title.grossAmountCents
          : netReceivedGross;

    const commissionCents = calculateCommissionCents(rule, baseCents);
    if (commissionCents <= 0) continue;

    existingKeys.add(sourceKey);
    drafts.push({
      professionalId: title.professionalId,
      patientId: title.patientId,
      procedureId: title.procedureId,
      procedureNameSnapshot: title.procedureNameSnapshot ?? title.description,
      appointmentId: title.appointmentId,
      treatmentPlanId: title.treatmentPlanId,
      receivableTitleId: title.id,
      receiptRecordId: rec.id,
      ruleId: rule.id,
      ruleDescriptionSnapshot: formatRuleDescriptionSnapshot(rule, proc?.name),
      sourceKey,
      baseAmountCents: baseCents,
      commissionAmountCents: commissionCents,
      referenceDate: rec.receivedAt,
      notes: 'Apuração gerada a partir de recebimento financeiro.',
    });
  }

  return drafts;
}

export function validateManualCommissionEntryInput(
  input: ManualCommissionEntryInput
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!input.professionalId) {
    errors.professionalId = 'Selecione o profissional.';
  }
  if (!input.procedureNameSnapshot.trim()) {
    errors.procedureNameSnapshot = 'Informe a descrição do procedimento ou serviço.';
  }
  if (!isValidCivilDate(input.referenceDate)) {
    errors.referenceDate = 'Informe uma data de referência válida.';
  }
  if (!Number.isInteger(input.baseAmountCents) || input.baseAmountCents < 0) {
    errors.baseAmountCents = 'Base de cálculo inválida.';
  }
  if (
    input.commissionAmountCents !== undefined &&
    (!Number.isInteger(input.commissionAmountCents) || input.commissionAmountCents <= 0)
  ) {
    errors.commissionAmountCents = 'Valor da comissão deve ser maior que zero.';
  }
  return errors;
}

export function validateProfessionalPayoutInput(
  input: ProfessionalPayoutInput,
  entries: CommissionEntry[]
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!input.professionalId) {
    errors.professionalId = 'Selecione o profissional para o repasse.';
  }
  if (!isValidCivilDate(input.periodStart) || !isValidCivilDate(input.periodEnd)) {
    errors.periodStart = 'Informe um período válido.';
  } else if (input.periodEnd < input.periodStart) {
    errors.periodEnd = 'Data final do período não pode ser anterior à data inicial.';
  }
  if (!isValidCivilDate(input.paidAt)) {
    errors.paidAt = 'Informe a data do pagamento.';
  }
  if (!input.financialAccountId) {
    errors.financialAccountId = 'Selecione a conta financeira pagadora.';
  }
  if (!input.paymentMethodId) {
    errors.paymentMethodId = 'Selecione o meio de pagamento do repasse.';
  }
  if (!input.commissionEntryIds || input.commissionEntryIds.length === 0) {
    errors.commissionEntryIds = 'Selecione ao menos uma comissão aprovada para pagar.';
    return errors;
  }

  const entryMap = new Map(entries.map((e) => [e.id, e]));
  let total = 0;
  for (const id of input.commissionEntryIds) {
    const entry = entryMap.get(id);
    if (!entry) {
      errors.commissionEntryIds = 'Comissão selecionada não encontrada.';
      break;
    }
    if (entry.professionalId !== input.professionalId) {
      errors.commissionEntryIds =
        'Todas as comissões do repasse devem pertencer ao mesmo profissional.';
      break;
    }
    if (entry.status !== 'approved' || entry.payoutId) {
      errors.commissionEntryIds =
        'Apenas comissões com situação "Aprovada para repasse" e ainda não pagas podem integrar o pagamento.';
      break;
    }
    total += entry.commissionAmountCents;
  }

  if (!errors.commissionEntryIds && total <= 0) {
    errors.commissionEntryIds = 'O total do repasse deve ser maior que zero.';
  }

  return errors;
}
