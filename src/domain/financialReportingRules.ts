import { computeProjectedCashFlow, computeRealizedCashFlow } from '@/src/domain/cashFlowRules';
import {
  deriveFinancialAccountBalanceCents,
  formatCentsBRL,
} from '@/src/domain/financialMath';
import {
  computeInsuranceFinancialDistinction,
  type InsuranceFinancialDistinction,
} from '@/src/domain/insurance/insuranceRules';
import {
  findInconsistentFinancialDates,
  InconsistentDateIssue,
} from '@/src/domain/storeIntegrityRules';
import { formatIsoDatePtBr, isValidCivilDate, toCivilDateInTimezone } from '@/src/lib/date';
import {
  BUDGET_STATUS_LABELS,
  CARD_SETTLEMENT_STATUS_LABELS,
  COMMISSION_STATUS_LABELS,
  EXPENSE_BEHAVIOR_LABELS,
  FINANCIAL_MOVEMENT_ORIGIN_LABELS,
  PAYABLE_STATUS_LABELS,
  RECEIVABLE_ORIGIN_LABELS,
  RECEIVABLE_STATUS_LABELS,
} from '@/src/lib/locale';
import { ClinicDataSnapshot } from '@/src/repositories/contracts';
import { MoneyCents } from '@/src/types/models';

export interface FinancialOverviewMetrics {
  periodStart: string;
  periodEnd: string;
  // Core indicators (separating competence vs cash explicitly)
  recognizedBillingCents: MoneyCents;
  billedTitlesCount: number;
  effectiveReceiptsCents: MoneyCents;
  recognizedPayablesCents: MoneyCents;
  /**
   * Comissões reconhecidas por competência (commissionEntries não estornadas
   * com referenceDate no período). Não se confunde com repasses pagos.
   */
  recognizedCommissionsCents: MoneyCents;
  /**
   * Repasses efetivamente pagos a profissionais no período (regime de caixa — paidAt).
   */
  paidPayoutsCents: MoneyCents;
  /**
   * @deprecated Mantido como alias de `recognizedCommissionsCents` para compatibilidade.
   */
  recognizedPayoutsCents: MoneyCents;
  recognizedExpensesTotalCents: MoneyCents;
  effectivePaymentsCents: MoneyCents;
  cashResultCents: MoneyCents;
  openReceivablesCents: MoneyCents;
  openPayablesCents: MoneyCents;
  overdueReceivablesCents: MoneyCents;
  overduePayablesCents: MoneyCents;
  overdueTotalCents: MoneyCents;
  /** Saldo disponível atual das contas ativas (exclui conta de liquidação de cartão). */
  availableAccountsBalanceCents: MoneyCents;
  /** Saldo disponível das contas ativas na data de corte (`periodEnd`), respeitando initialBalanceDate. */
  availableAccountsBalanceAtCutoffCents: MoneyCents;
  /** Quantidade de contas migradas cuja data de referência do saldo inicial aguarda revisão. */
  unreviewedOpeningDateAccountsCount: number;
  pendingCardSettlementsCents: MoneyCents;
  projectedInflowsCents: MoneyCents;
  projectedOutflowsCents: MoneyCents;
  averageTicketCents: MoneyCents;
  // Managerial accrual breakdown (Non-DRE)
  /** Taxas de cartão reconhecidas pela data da transação no período (prevista ou efetiva, sem duplicidade). */
  recognizedCardFeesCents: MoneyCents;
  /** Taxas de cartão efetivamente liquidadas no período (data da liquidação — referência de caixa). */
  settledCardFeesCents: MoneyCents;
  /**
   * @deprecated Alias de `recognizedCardFeesCents` para compatibilidade.
   */
  cardOperatorFeesCents: MoneyCents;
  fixedPayablesCents: MoneyCents;
  variablePayablesCents: MoneyCents;
  unclassifiedPayablesCents: MoneyCents;
  managerialResultCents: MoneyCents;
  // Metodologia explícita e alertas de integridade histórica
  methodologyNotes: string[];
  inconsistentDateIssues: InconsistentDateIssue[];
  // Visual breakdown lists
  incomeByCategory: Array<{ name: string; amountCents: MoneyCents }>;
  expenseByCategory: Array<{ name: string; amountCents: MoneyCents }>;
  billingBySpecialty: Array<{ name: string; amountCents: MoneyCents }>;
}

export function computeFinancialOverviewMetrics(
  snapshot: ClinicDataSnapshot,
  periodStart: string,
  periodEnd: string,
  todayIso: string
): FinancialOverviewMetrics {
  const accounts = snapshot.financialAccounts ?? [];
  const categories = snapshot.financialCategories ?? [];
  const movements = snapshot.financialMovements ?? [];
  const receivableTitles = snapshot.receivableTitles ?? [];
  const payableTitles = snapshot.payableTitles ?? [];
  const cardSettlements = snapshot.cardSettlements ?? [];
  const reversals = snapshot.financialReversals ?? [];
  const commissionEntries = snapshot.commissionEntries ?? [];
  const payouts = snapshot.professionalPayouts ?? [];
  const procedures = snapshot.procedures ?? [];

  const categoryMap = new Map(categories.map((c) => [c.id, c]));
  const procMap = new Map(procedures.map((p) => [p.id, p]));
  const reversalTypeById = new Map(reversals.map((r) => [r.id, r.targetType]));

  const validPeriod =
    isValidCivilDate(periodStart) && isValidCivilDate(periodEnd) && periodStart <= periodEnd;
  const safeStart = validPeriod ? periodStart : todayIso;
  const safeEnd = validPeriod ? periodEnd : todayIso;

  // 1) Recognized revenue (competenceDate in period, non-canceled)
  let recognizedBillingCents = 0;
  let billedTitlesCount = 0;
  const incomeCategoryTotals = new Map<string, MoneyCents>();
  const specialtyTotals = new Map<string, MoneyCents>();

  for (const t of receivableTitles) {
    if (t.status === 'cancelada') continue;
    if (
      isValidCivilDate(t.competenceDate) &&
      t.competenceDate >= safeStart &&
      t.competenceDate <= safeEnd
    ) {
      recognizedBillingCents += t.netAmountCents;
      billedTitlesCount += 1;

      const catName = categoryMap.get(t.categoryId)?.name ?? 'Sem categoria';
      incomeCategoryTotals.set(
        catName,
        (incomeCategoryTotals.get(catName) ?? 0) + t.netAmountCents
      );

      const spec =
        (t.procedureId ? procMap.get(t.procedureId)?.specialty : undefined) ??
        'Serviços Clínicos';
      specialtyTotals.set(spec, (specialtyTotals.get(spec) ?? 0) + t.netAmountCents);
    }
  }

  // 2) Effective cash receipts & payments (liquid of reversals, respecting initialBalanceDate)
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  let effectiveReceiptsCents = 0;
  let effectivePaymentsCents = 0;
  for (const m of movements) {
    if (!m.affectsOperationalResult || m.isTransfer) continue;
    if (!isValidCivilDate(m.occurredAt)) continue;
    if (m.occurredAt < safeStart || m.occurredAt > safeEnd) continue;

    const acc = accountById.get(m.accountId);
    if (
      acc?.initialBalanceDate &&
      isValidCivilDate(acc.initialBalanceDate) &&
      m.occurredAt < acc.initialBalanceDate
    ) {
      // Movements strictly prior to the account's opening balance reference date are already
      // reflected in initialBalanceCents and excluded from post-cutoff operational cash totals.
      continue;
    }

    if (m.origin === 'recebimento' || m.origin === 'liquidacao_cartao') {
      if (m.direction === 'in') effectiveReceiptsCents += m.amountCents;
    } else if (m.origin === 'pagamento' || m.origin === 'repasse') {
      if (m.direction === 'out') effectivePaymentsCents += m.amountCents;
    } else if (m.origin === 'estorno') {
      const targetType = reversalTypeById.get(m.sourceId);
      if (m.direction === 'out' && (targetType === 'receipt' || targetType === 'card_settlement')) {
        effectiveReceiptsCents -= m.amountCents;
      } else if (m.direction === 'in' && targetType === 'payment') {
        effectivePaymentsCents -= m.amountCents;
      } else if (m.direction === 'out') {
        effectivePaymentsCents += m.amountCents;
      } else {
        effectiveReceiptsCents += m.amountCents;
      }
    } else if (m.direction === 'in') {
      effectiveReceiptsCents += m.amountCents;
    } else {
      effectivePaymentsCents += m.amountCents;
    }
  }

  const realizedSummary = computeRealizedCashFlow(accounts, movements, {
    startDate: safeStart,
    endDate: safeEnd,
    accountId: 'all',
    categoryId: 'all',
    costCenterId: 'all',
    origin: 'all',
  });
  const cashResultCents = realizedSummary.periodCashResultCents;

  // 3) Recognized payables in period (competence basis)
  let recognizedPayablesCents = 0;
  let fixedPayablesCents = 0;
  let variablePayablesCents = 0;
  let unclassifiedPayablesCents = 0;
  const expenseCategoryTotals = new Map<string, MoneyCents>();

  for (const p of payableTitles) {
    if (p.status === 'cancelada') continue;
    if (
      isValidCivilDate(p.competenceDate) &&
      p.competenceDate >= safeStart &&
      p.competenceDate <= safeEnd
    ) {
      recognizedPayablesCents += p.amountCents;
      if (p.expenseBehavior === 'fixed') fixedPayablesCents += p.amountCents;
      else if (p.expenseBehavior === 'variable') variablePayablesCents += p.amountCents;
      else unclassifiedPayablesCents += p.amountCents;

      const catName = categoryMap.get(p.categoryId)?.name ?? 'Sem categoria';
      expenseCategoryTotals.set(
        catName,
        (expenseCategoryTotals.get(catName) ?? 0) + p.amountCents
      );
    }
  }

  // 3b) Recognized commissions (competence basis — commissionEntries.referenceDate, non-reversed)
  let recognizedCommissionsCents = 0;
  for (const entry of commissionEntries) {
    if (entry.status === 'reversed') continue;
    if (
      isValidCivilDate(entry.referenceDate) &&
      entry.referenceDate >= safeStart &&
      entry.referenceDate <= safeEnd
    ) {
      recognizedCommissionsCents += entry.commissionAmountCents;
    }
  }
  if (recognizedCommissionsCents > 0) {
    expenseCategoryTotals.set(
      'Comissões reconhecidas (competência)',
      (expenseCategoryTotals.get('Comissões reconhecidas (competência)') ?? 0) +
        recognizedCommissionsCents
    );
  }

  // 3c) Paid payouts (cash basis — professionalPayouts.paidAt — kept strictly separate from accrual!)
  let paidPayoutsCents = 0;
  for (const po of payouts) {
    if (isValidCivilDate(po.paidAt) && po.paidAt >= safeStart && po.paidAt <= safeEnd) {
      paidPayoutsCents += po.totalAmountCents;
    }
  }

  // 3d) Card operator fees: explicitly separated between competence (transactionDate) and cash (actualSettlementDate)
  let recognizedCardFeesCents = 0;
  let settledCardFeesCents = 0;
  for (const s of cardSettlements) {
    if (s.status === 'estornada') continue;
    const effectiveFee =
      s.status === 'liquidada' && s.settledNetAmountCents !== undefined
        ? Math.max(0, s.grossAmountCents - s.settledNetAmountCents)
        : s.operatorFeeCents;

    // Competence basis: attributed to transactionDate (whether still pending or already settled, never doubled)
    if (
      isValidCivilDate(s.transactionDate) &&
      s.transactionDate >= safeStart &&
      s.transactionDate <= safeEnd
    ) {
      recognizedCardFeesCents += effectiveFee;
    }

    // Settlement/cash basis: attributed to actualSettlementDate only when settled
    if (
      s.status === 'liquidada' &&
      s.actualSettlementDate &&
      isValidCivilDate(s.actualSettlementDate) &&
      s.actualSettlementDate >= safeStart &&
      s.actualSettlementDate <= safeEnd
    ) {
      settledCardFeesCents += effectiveFee;
    }
  }

  const recognizedExpensesTotalCents =
    recognizedPayablesCents + recognizedCommissionsCents + recognizedCardFeesCents;
  const managerialResultCents = recognizedBillingCents - recognizedExpensesTotalCents;

  // 4) Open & Overdue Receivables/Payables (snapshot overall)
  let openReceivablesCents = 0;
  let overdueReceivablesCents = 0;
  for (const t of receivableTitles) {
    if (t.status === 'cancelada') continue;
    for (const inst of t.installments) {
      const pending = Math.max(0, inst.amountCents - inst.paidAmountCents);
      if (pending > 0) {
        openReceivablesCents += pending;
        if (isValidCivilDate(inst.dueDate) && inst.dueDate < todayIso) {
          overdueReceivablesCents += pending;
        }
      }
    }
  }

  let openPayablesCents = 0;
  let overduePayablesCents = 0;
  for (const p of payableTitles) {
    if (p.status === 'cancelada') continue;
    const pending = Math.max(0, p.amountCents - p.paidAmountCents);
    if (pending > 0) {
      openPayablesCents += pending;
      if (isValidCivilDate(p.dueDate) && p.dueDate < todayIso) {
        overduePayablesCents += pending;
      }
    }
  }

  // 5) Available accounts balance (excluding card clearing account!)
  let availableAccountsBalanceCents = 0;
  let availableAccountsBalanceAtCutoffCents = 0;
  let unreviewedOpeningDateAccountsCount = 0;
  for (const acc of accounts) {
    if (acc.initialBalanceDateSource === 'migrated_unreviewed') {
      unreviewedOpeningDateAccountsCount += 1;
    }
    if (!acc.active || acc.type === 'cartao_recebimento') continue;
    availableAccountsBalanceCents += deriveFinancialAccountBalanceCents(acc, movements);
    availableAccountsBalanceAtCutoffCents += deriveFinancialAccountBalanceCents(
      acc,
      movements,
      safeEnd
    );
  }
  const pendingCardSettlementsCents = cardSettlements
    .filter((s) => s.status === 'pendente')
    .reduce((sum, s) => sum + s.expectedNetAmountCents, 0);

  // 6) Projected inflows & outflows inside selected period
  const projected = computeProjectedCashFlow({
    receivableTitles,
    cardSettlements,
    payableTitles,
    patients: snapshot.patients,
    suppliers: snapshot.suppliers ?? [],
    startDate: safeStart,
    endDate: safeEnd,
    referenceDateIso: todayIso,
  });

  // 7) Average ticket (strictly defined: recognized net billing ÷ active billed titles in period)
  const averageTicketCents =
    billedTitlesCount > 0 ? Math.round(recognizedBillingCents / billedTitlesCount) : 0;

  // 8) Explicit methodological transparency & historical date audit
  const methodologyNotes: string[] = [
    'Regime de caixa: Resultado de Caixa considera entradas e saídas efetivamente movimentadas no período em contas financeiras (exceto transferências internas e lançamentos anteriores à data de referência do saldo inicial da conta).',
    'Regime gerencial de competência (não é DRE contábil): considera Receitas pela data de competência dos títulos ativos, Despesas a Pagar pela data de competência, Comissões reconhecidas pela data de referência do lançamento (não estornadas) e Taxas de Cartão pela data da transação.',
    'Repasses efetivamente pagos (data do pagamento) e Taxas de cartão liquidadas (data da liquidação) são apresentados separadamente como referência de caixa e não são misturados ao resultado gerencial por competência.',
    'Limitação explícita: depreciação, amortização, tributos fiscais sobre faturamento/lucro, provisões trabalhistas e estoque consumido ainda não compõem este quadro simplificado.',
  ];
  if (realizedSummary.excludedPriorMovementsCount > 0) {
    methodologyNotes.push(
      `${realizedSummary.excludedPriorMovementsCount} movimentação(ões) anteriores à data de referência do saldo inicial das contas foram desconsideradas para evitar duplicidade com o saldo inicial.`
    );
  }
  if (unreviewedOpeningDateAccountsCount > 0) {
    methodologyNotes.push(
      `${unreviewedOpeningDateAccountsCount} conta(s) possuem data de referência do saldo inicial atribuída por migração automática. Revise-as em Financeiro → Contas e Bases.`
    );
  }

  const inconsistentDateIssues = findInconsistentFinancialDates(snapshot);

  return {
    periodStart: safeStart,
    periodEnd: safeEnd,
    recognizedBillingCents,
    billedTitlesCount,
    effectiveReceiptsCents,
    recognizedPayablesCents,
    recognizedCommissionsCents,
    paidPayoutsCents,
    recognizedPayoutsCents: recognizedCommissionsCents,
    recognizedExpensesTotalCents,
    effectivePaymentsCents,
    cashResultCents,
    openReceivablesCents,
    openPayablesCents,
    overdueReceivablesCents,
    overduePayablesCents,
    overdueTotalCents: overdueReceivablesCents + overduePayablesCents,
    availableAccountsBalanceCents,
    availableAccountsBalanceAtCutoffCents,
    unreviewedOpeningDateAccountsCount,
    pendingCardSettlementsCents,
    projectedInflowsCents: projected.projectedInflowsCents,
    projectedOutflowsCents: projected.projectedOutflowsCents,
    averageTicketCents,
    recognizedCardFeesCents,
    settledCardFeesCents,
    cardOperatorFeesCents: recognizedCardFeesCents,
    fixedPayablesCents,
    variablePayablesCents,
    unclassifiedPayablesCents,
    managerialResultCents,
    methodologyNotes,
    inconsistentDateIssues,
    incomeByCategory: Array.from(incomeCategoryTotals.entries())
      .map(([name, amountCents]) => ({ name, amountCents }))
      .sort((a, b) => b.amountCents - a.amountCents),
    expenseByCategory: Array.from(expenseCategoryTotals.entries())
      .map(([name, amountCents]) => ({ name, amountCents }))
      .sort((a, b) => b.amountCents - a.amountCents),
    billingBySpecialty: Array.from(specialtyTotals.entries())
      .map(([name, amountCents]) => ({ name, amountCents }))
      .sort((a, b) => b.amountCents - a.amountCents),
  };
}

// ============================================================================
// HT-DEV-CZ-I008 — RECONCILIAÇÃO DOS 5 BLOCOS FINANCEIROS DISTINTOS
// (Contratado × Produção Clínica × Receita Reconhecida × Caixa Recebido × Repasses)
// ============================================================================

export interface FiveBucketFinancialReconciliation {
  periodStart: string;
  periodEnd: string;
  /** 1. Valores contratados (orçamentos explicitamente aceitos, respeitando aceite parcial). */
  contractedAmountsCents: MoneyCents;
  contractedBudgetsCount: number;
  partialAcceptedBudgetsCount: number;
  /** 2. Produção clínica concluída (etapas/procedimentos efetivamente executados — independente de faturamento). */
  clinicalProductionCents: MoneyCents;
  completedProceduresCount: number;
  /** 3. Receita reconhecida por competência (títulos a receber não cancelados no período). */
  recognizedRevenueCents: MoneyCents;
  billedTitlesCount: number;
  outstandingReceivablesInPeriodCents: MoneyCents;
  discountsGrantedInPeriodCents: MoneyCents;
  /** 4. Caixa efetivamente recebido (entradas líquidas de estornos/devoluções no período). */
  cashReceivedCents: MoneyCents;
  refundsAndReversalsCents: MoneyCents;
  /** 5. Repasses profissionais (efetivamente pagos no caixa vs. comissões apuradas por competência). */
  professionalPayoutsPaidCents: MoneyCents;
  professionalCommissionsAccruedCents: MoneyCents;
  /** Detalhamento integrado de convênios e faturamento (produção, faturado, aprovado, recebido, aberto, clínica parceira e honorários). */
  insuranceBreakdown: InsuranceFinancialDistinction;
  reconciliationNotes: string[];
}

export function computeFiveBucketFinancialReconciliation(
  snapshot: ClinicDataSnapshot,
  periodStart: string,
  periodEnd: string,
  todayIso: string
): FiveBucketFinancialReconciliation {
  const validPeriod =
    isValidCivilDate(periodStart) && isValidCivilDate(periodEnd) && periodStart <= periodEnd;
  const safeStart = validPeriod ? periodStart : todayIso;
  const safeEnd = validPeriod ? periodEnd : todayIso;

  const clinicTz = snapshot.clinic?.timezone;
  const inPeriod = (dateStr?: string): boolean =>
    Boolean(dateStr && isValidCivilDate(dateStr) && dateStr >= safeStart && dateStr <= safeEnd);

  // 1. Valores contratados (somente orçamentos aceitos, não substituídos e não cancelados)
  let contractedAmountsCents = 0;
  let contractedBudgetsCount = 0;
  let partialAcceptedBudgetsCount = 0;
  for (const b of snapshot.budgets ?? []) {
    if (b.status !== 'aceito' || b.supersededByBudgetId) continue;
    const refDate = b.acceptedAt ? toCivilDateInTimezone(b.acceptedAt, clinicTz) : b.issueDate;
    if (!inPeriod(refDate)) continue;
    const effective =
      b.partialAcceptance && b.acceptedTotalCents !== undefined
        ? b.acceptedTotalCents
        : b.netTotalCents;
    contractedAmountsCents += Math.max(0, effective);
    contractedBudgetsCount += 1;
    if (b.partialAcceptance) partialAcceptedBudgetsCount += 1;
  }

  // 2. Produção clínica concluída (etapas concluídas de planos de tratamento + execuções registradas)
  const procMap = new Map((snapshot.procedures ?? []).map((p) => [p.id, p]));
  let clinicalProductionCents = 0;
  let completedProceduresCount = 0;
  const countedStageIds = new Set<string>();

  for (const plan of snapshot.treatmentPlans ?? []) {
    for (const stage of plan.stages) {
      if (stage.status !== 'realizada') continue;
      const doneDate = stage.completedAt
        ? toCivilDateInTimezone(stage.completedAt, clinicTz)
        : toCivilDateInTimezone(plan.updatedAt, clinicTz);
      if (!inPeriod(doneDate)) continue;
      countedStageIds.add(stage.id);
      const proc = stage.procedureId ? procMap.get(stage.procedureId) : undefined;
      const valueCents = proc?.financialPrep?.referenceFeeCents ?? 0;
      clinicalProductionCents += Math.max(0, valueCents);
      completedProceduresCount += 1;
    }
  }

  // Inclui execuções clínicas diretas que não dupliquem etapa já contabilizada
  for (const exec of snapshot.procedureExecutions ?? []) {
    if (exec.status !== 'concluido') continue;
    if (exec.treatmentPlanStageId && countedStageIds.has(exec.treatmentPlanStageId)) continue;
    const execDate = exec.executedAt.slice(0, 10);
    if (!inPeriod(execDate)) continue;
    const proc = procMap.get(exec.procedureId);
    const valueCents =
      exec.productionReferenceCents && exec.productionReferenceCents > 0
        ? exec.productionReferenceCents
        : (proc?.financialPrep?.referenceFeeCents ?? 0);
    clinicalProductionCents += Math.max(0, valueCents);
    completedProceduresCount += 1;
  }

  // 3. Receita reconhecida (competência) + descontos + saldo em aberto
  let recognizedRevenueCents = 0;
  let billedTitlesCount = 0;
  let outstandingReceivablesInPeriodCents = 0;
  let discountsGrantedInPeriodCents = 0;
  for (const t of snapshot.receivableTitles ?? []) {
    if (t.status === 'cancelada') continue;
    if (!inPeriod(t.competenceDate)) continue;
    recognizedRevenueCents += t.netAmountCents;
    discountsGrantedInPeriodCents += Math.max(0, t.discountCents);
    billedTitlesCount += 1;
    for (const inst of t.installments) {
      outstandingReceivablesInPeriodCents += Math.max(0, inst.amountCents - inst.paidAmountCents);
    }
  }

  // 4. Caixa recebido e devoluções/estornos (usando a mesma métrica canônica)
  const overview = computeFinancialOverviewMetrics(snapshot, safeStart, safeEnd, todayIso);
  const cashReceivedCents = overview.effectiveReceiptsCents;

  let refundsAndReversalsCents = 0;
  for (const rev of snapshot.financialReversals ?? []) {
    if (rev.targetType !== 'receipt' && rev.targetType !== 'card_settlement') continue;
    if (!inPeriod(rev.reversedAt)) continue;
    refundsAndReversalsCents += Math.max(0, rev.amountCents);
  }

  // 5. Repasses profissionais pagos (caixa) × Comissões apuradas (competência)
  const professionalPayoutsPaidCents = overview.paidPayoutsCents;
  const professionalCommissionsAccruedCents = overview.recognizedCommissionsCents;

  // 6. Detalhamento integrado de convênios e faturamento (I011)
  const insuranceBreakdown = computeInsuranceFinancialDistinction({
    guides: snapshot.insuranceGuides ?? [],
    glosas: snapshot.glosaRecords ?? [],
    reconciliations: snapshot.insuranceReconciliations ?? [],
    procedureExecutions: snapshot.procedureExecutions ?? [],
    procedures: snapshot.procedures ?? [],
    receivableTitles: snapshot.receivableTitles ?? [],
    receiptRecords: snapshot.receiptRecords ?? [],
    feeCalculationRecords: snapshot.feeCalculationRecords ?? [],
    commissionEntries: snapshot.commissionEntries ?? [],
    serviceLocations: snapshot.serviceLocations ?? [],
    periodStart: safeStart,
    periodEnd: safeEnd,
  });

  return {
    periodStart: safeStart,
    periodEnd: safeEnd,
    contractedAmountsCents,
    contractedBudgetsCount,
    partialAcceptedBudgetsCount,
    clinicalProductionCents,
    completedProceduresCount,
    recognizedRevenueCents,
    billedTitlesCount,
    outstandingReceivablesInPeriodCents,
    discountsGrantedInPeriodCents,
    cashReceivedCents,
    refundsAndReversalsCents,
    professionalPayoutsPaidCents,
    professionalCommissionsAccruedCents,
    insuranceBreakdown,
    reconciliationNotes: [
      'Valores contratados refletem apenas orçamentos explicitamente aceitos (incluindo aceite parcial) e não equivalem a receita realizada nem caixa.',
      'Produção clínica reflete procedimentos/etapas efetivamente concluídos no período, independente de emissão de cobrança ou recebimento.',
      'Receita reconhecida considera títulos a receber ativos por data de competência (incluindo convênios e coparticipações sem duplicidade, separando valores faturados, aprovados, glosados, retenções e clínica parceira); Caixa recebido considera entradas efetivas líquidas de estornos e devoluções.',
      'Repasses profissionais pagos (regime de caixa) são mantidos estritamente separados das comissões apuradas (competência) e da receita de clínicas parceiras.',
    ],
  };
}

export type FinancialReportId =
  | 'receivables'
  | 'payables'
  | 'cash_flow'
  | 'account_statement'
  | 'by_category'
  | 'by_cost_center'
  | 'billing_by_prof_proc'
  | 'budgets'
  | 'commissions'
  | 'delinquency';

export interface FinancialReportDefinition {
  id: FinancialReportId;
  label: string;
  description: string;
}

export const FINANCIAL_REPORT_DEFINITIONS: FinancialReportDefinition[] = [
  {
    id: 'receivables',
    label: '1. Contas a receber',
    description: 'Títulos emitidos no período com valor líquido, baixas e saldo pendente.',
  },
  {
    id: 'payables',
    label: '2. Contas a pagar',
    description: 'Despesas lançadas por vencimento/competência, comportamento de custo e saldo.',
  },
  {
    id: 'cash_flow',
    label: '3. Fluxo de caixa realizado e projetado',
    description: 'Entradas e saídas realizadas no período e previsões em aberto até o fim do período.',
  },
  {
    id: 'account_statement',
    label: '4. Extrato por conta financeira',
    description: 'Movimentações detalhadas da conta selecionada (ou consolidado).',
  },
  {
    id: 'by_category',
    label: '5. Receitas e despesas por categoria',
    description: 'Consolidado gerencial por categoria financeira (títulos não cancelados + repasses).',
  },
  {
    id: 'by_cost_center',
    label: '6. Receitas e despesas por centro de custo',
    description: 'Distribuição por setor clínico/administrativo no período.',
  },
  {
    id: 'billing_by_prof_proc',
    label: '7. Faturamento por profissional e procedimento',
    description: 'Títulos a receber reconhecidos por competência agrupados por profissional/procedimento.',
  },
  {
    id: 'budgets',
    label: '8. Orçamentos e conversão comercial',
    description: 'Propostas comerciais emitidas no período e vínculo de conversão.',
  },
  {
    id: 'commissions',
    label: '9. Comissões e repasses',
    description: 'Apurações por profissional, regra aplicada, situação e vínculo de pagamento.',
  },
  {
    id: 'delinquency',
    label: '10. Inadimplência (parcelas em atraso)',
    description: 'Parcelas em aberto com vencimento anterior à data de referência.',
  },
];

export interface GeneratedFinancialReport {
  id: FinancialReportId;
  title: string;
  subtitle: string;
  columns: string[];
  rows: string[][];
  summaryNote: string;
}

export function buildFinancialReport(
  reportId: FinancialReportId,
  snapshot: ClinicDataSnapshot,
  params: {
    startDate: string;
    endDate: string;
    accountId?: string;
    todayIso: string;
  }
): GeneratedFinancialReport {
  const { startDate, endDate, accountId, todayIso } = params;
  const patients = new Map(snapshot.patients.map((p) => [p.id, p]));
  const profs = new Map(snapshot.professionals.map((p) => [p.id, p]));
  const cats = new Map((snapshot.financialCategories ?? []).map((c) => [c.id, c]));
  const ccs = new Map((snapshot.costCenters ?? []).map((c) => [c.id, c]));
  const accs = new Map((snapshot.financialAccounts ?? []).map((a) => [a.id, a]));
  const suppliers = new Map((snapshot.suppliers ?? []).map((s) => [s.id, s]));
  const procs = new Map((snapshot.procedures ?? []).map((p) => [p.id, p]));

  const receivables = snapshot.receivableTitles ?? [];
  const payables = snapshot.payableTitles ?? [];
  const movements = snapshot.financialMovements ?? [];
  const settlements = snapshot.cardSettlements ?? [];
  const budgets = snapshot.budgets ?? [];
  const commissions = snapshot.commissionEntries ?? [];
  const payouts = snapshot.professionalPayouts ?? [];

  if (reportId === 'receivables') {
    const filtered = receivables.filter(
      (t) => t.issueDate >= startDate && t.issueDate <= endDate
    );
    const totalNet = filtered
      .filter((t) => t.status !== 'cancelada')
      .reduce((s, t) => s + t.netAmountCents, 0);
    return {
      id: reportId,
      title: 'Relatório de Contas a Receber',
      subtitle: `Emissão de ${formatIsoDatePtBr(startDate)} a ${formatIsoDatePtBr(endDate)}`,
      columns: ['Emissão', 'Paciente', 'Descrição', 'Origem', 'Categoria', 'Líquido', 'Recebido', 'Situação'],
      rows: filtered.map((t) => {
        const paid = t.installments.reduce((s, i) => s + i.paidAmountCents, 0);
        return [
          formatIsoDatePtBr(t.issueDate),
          t.patientId ? (patients.get(t.patientId)?.fullName ?? '—') : '—',
          t.description,
          RECEIVABLE_ORIGIN_LABELS[t.origin] ?? t.origin,
          cats.get(t.categoryId)?.name ?? '—',
          formatCentsBRL(t.netAmountCents),
          formatCentsBRL(paid),
          RECEIVABLE_STATUS_LABELS[t.status] ?? t.status,
        ];
      }),
      summaryNote: `${filtered.length} título(s) no período · Líquido ativo: ${formatCentsBRL(totalNet)}`,
    };
  }

  if (reportId === 'payables') {
    const filtered = payables.filter(
      (p) => p.dueDate >= startDate && p.dueDate <= endDate
    );
    const totalActive = filtered
      .filter((p) => p.status !== 'cancelada')
      .reduce((s, p) => s + p.amountCents, 0);
    return {
      id: reportId,
      title: 'Relatório de Contas a Pagar',
      subtitle: `Vencimento de ${formatIsoDatePtBr(startDate)} a ${formatIsoDatePtBr(endDate)}`,
      columns: ['Vencimento', 'Fornecedor', 'Descrição', 'Categoria', 'Comportamento', 'Valor', 'Pago', 'Situação'],
      rows: filtered.map((p) => [
        formatIsoDatePtBr(p.dueDate),
        p.supplierId
          ? (suppliers.get(p.supplierId)?.name ?? p.supplierNameSnapshot ?? '—')
          : (p.supplierNameSnapshot ?? '—'),
        p.description,
        cats.get(p.categoryId)?.name ?? '—',
        EXPENSE_BEHAVIOR_LABELS[p.expenseBehavior] ?? p.expenseBehavior,
        formatCentsBRL(p.amountCents),
        formatCentsBRL(p.paidAmountCents),
        PAYABLE_STATUS_LABELS[p.status] ?? p.status,
      ]),
      summaryNote: `${filtered.length} título(s) no período · Total ativo: ${formatCentsBRL(totalActive)}`,
    };
  }

  if (reportId === 'cash_flow') {
    const realized = computeRealizedCashFlow(snapshot.financialAccounts ?? [], movements, {
      startDate,
      endDate,
      accountId: accountId || 'all',
      categoryId: 'all',
      costCenterId: 'all',
      origin: 'all',
    });
    const projected = computeProjectedCashFlow({
      receivableTitles: receivables,
      cardSettlements: settlements,
      payableTitles: payables,
      patients: snapshot.patients,
      suppliers: snapshot.suppliers ?? [],
      startDate,
      endDate,
      referenceDateIso: todayIso,
    });
    const rows: string[][] = [
      ...realized.movements.map((m) => [
        'Realizado',
        formatIsoDatePtBr(m.occurredAt),
        accs.get(m.accountId)?.name ?? '—',
        FINANCIAL_MOVEMENT_ORIGIN_LABELS[m.origin] ?? m.origin,
        m.description,
        m.direction === 'in' ? formatCentsBRL(m.amountCents) : `-${formatCentsBRL(m.amountCents)}`,
      ]),
      ...projected.items.map((item) => [
        'Projetado',
        formatIsoDatePtBr(item.date),
        'Previsão',
        item.kind === 'receivable_installment'
          ? 'Parcela a receber'
          : item.kind === 'card_settlement'
            ? `Cartão (${CARD_SETTLEMENT_STATUS_LABELS.pendente})`
            : 'Conta a pagar',
        item.description,
        item.direction === 'in'
          ? formatCentsBRL(item.amountCents)
          : `-${formatCentsBRL(item.amountCents)}`,
      ]),
    ];
    return {
      id: reportId,
      title: 'Relatório de Fluxo de Caixa Realizado e Projetado',
      subtitle: `Período de ${formatIsoDatePtBr(startDate)} a ${formatIsoDatePtBr(endDate)}`,
      columns: ['Regime', 'Data', 'Conta / Origem', 'Tipo', 'Descrição', 'Valor'],
      rows,
      summaryNote: `Realizado líquido: ${formatCentsBRL(realized.periodCashResultCents)} · Projetado líquido: ${formatCentsBRL(projected.projectedNetCents)}`,
    };
  }

  if (reportId === 'account_statement') {
    const targetAccId = accountId && accountId !== 'all' ? accountId : 'all';
    const filtered = movements
      .filter(
        (m) =>
          m.occurredAt >= startDate &&
          m.occurredAt <= endDate &&
          (targetAccId === 'all' || m.accountId === targetAccId)
      )
      .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));

    return {
      id: reportId,
      title: 'Extrato por Conta Financeira',
      subtitle: `${
        targetAccId === 'all' ? 'Todas as contas' : (accs.get(targetAccId)?.name ?? 'Conta')
      } · ${formatIsoDatePtBr(startDate)} a ${formatIsoDatePtBr(endDate)}`,
      columns: ['Data', 'Conta', 'Origem', 'Direção', 'Descrição', 'Valor'],
      rows: filtered.map((m) => [
        formatIsoDatePtBr(m.occurredAt),
        accs.get(m.accountId)?.name ?? '—',
        FINANCIAL_MOVEMENT_ORIGIN_LABELS[m.origin] ?? m.origin,
        m.direction === 'in' ? 'Entrada' : 'Saída',
        m.description,
        m.direction === 'in' ? formatCentsBRL(m.amountCents) : `-${formatCentsBRL(m.amountCents)}`,
      ]),
      summaryNote: `${filtered.length} movimentação(ões) exibida(s).`,
    };
  }

  if (reportId === 'by_category') {
    const map = new Map<string, { kind: string; total: MoneyCents; count: number }>();
    for (const t of receivables) {
      if (t.status === 'cancelada' || t.competenceDate < startDate || t.competenceDate > endDate) {
        continue;
      }
      const key = `R:${t.categoryId}`;
      const prev = map.get(key) ?? { kind: 'Receita', total: 0, count: 0 };
      prev.total += t.netAmountCents;
      prev.count += 1;
      map.set(key, prev);
    }
    for (const p of payables) {
      if (p.status === 'cancelada' || p.competenceDate < startDate || p.competenceDate > endDate) {
        continue;
      }
      const key = `D:${p.categoryId}`;
      const prev = map.get(key) ?? { kind: 'Despesa', total: 0, count: 0 };
      prev.total += p.amountCents;
      prev.count += 1;
      map.set(key, prev);
    }
    const rows = Array.from(map.entries()).map(([k, val]) => {
      const catId = k.slice(2);
      return [
        val.kind,
        cats.get(catId)?.name ?? 'Sem categoria',
        String(val.count),
        formatCentsBRL(val.total),
      ];
    });
    return {
      id: reportId,
      title: 'Receitas e Despesas por Categoria (Competência)',
      subtitle: `${formatIsoDatePtBr(startDate)} a ${formatIsoDatePtBr(endDate)}`,
      columns: ['Natureza', 'Categoria', 'Qtd. títulos', 'Total'],
      rows,
      summaryNote: `${rows.length} categoria(s) com movimento no período.`,
    };
  }

  if (reportId === 'by_cost_center') {
    const map = new Map<string, { income: MoneyCents; expense: MoneyCents }>();
    for (const t of receivables) {
      if (t.status === 'cancelada' || t.competenceDate < startDate || t.competenceDate > endDate) {
        continue;
      }
      const key = t.costCenterId ?? 'none';
      const prev = map.get(key) ?? { income: 0, expense: 0 };
      prev.income += t.netAmountCents;
      map.set(key, prev);
    }
    for (const p of payables) {
      if (p.status === 'cancelada' || p.competenceDate < startDate || p.competenceDate > endDate) {
        continue;
      }
      const key = p.costCenterId ?? 'none';
      const prev = map.get(key) ?? { income: 0, expense: 0 };
      prev.expense += p.amountCents;
      map.set(key, prev);
    }
    const rows = Array.from(map.entries()).map(([ccId, val]) => {
      const cc = ccId !== 'none' ? ccs.get(ccId) : undefined;
      return [
        cc ? `${cc.code ? `${cc.code} — ` : ''}${cc.name}` : 'Sem centro de custo',
        formatCentsBRL(val.income),
        formatCentsBRL(val.expense),
        formatCentsBRL(val.income - val.expense),
      ];
    });
    return {
      id: reportId,
      title: 'Receitas e Despesas por Centro de Custo',
      subtitle: `${formatIsoDatePtBr(startDate)} a ${formatIsoDatePtBr(endDate)}`,
      columns: ['Centro de custo', 'Receitas', 'Despesas', 'Saldo gerencial'],
      rows,
      summaryNote: `${rows.length} agrupamento(s) de centro de custo.`,
    };
  }

  if (reportId === 'billing_by_prof_proc') {
    const map = new Map<
      string,
      { profName: string; procName: string; spec: string; count: number; total: MoneyCents }
    >();
    for (const t of receivables) {
      if (t.status === 'cancelada' || t.competenceDate < startDate || t.competenceDate > endDate) {
        continue;
      }
      const profName = t.professionalId
        ? (profs.get(t.professionalId)?.name ?? 'Profissional')
        : 'Não atribuído';
      const proc = t.procedureId ? procs.get(t.procedureId) : undefined;
      const procName = t.procedureNameSnapshot ?? proc?.name ?? 'Lançamento geral';
      const spec = proc?.specialty ?? (t.professionalId ? profs.get(t.professionalId)?.specialty : undefined) ?? 'Geral';
      const key = `${profName}::${procName}::${spec}`;
      const prev = map.get(key) ?? { profName, procName, spec, count: 0, total: 0 };
      prev.count += 1;
      prev.total += t.netAmountCents;
      map.set(key, prev);
    }
    const rows = Array.from(map.values())
      .sort((a, b) => b.total - a.total)
      .map((item) => [
        item.profName,
        item.spec,
        item.procName,
        String(item.count),
        formatCentsBRL(item.total),
      ]);
    return {
      id: reportId,
      title: 'Faturamento por Profissional, Especialidade e Procedimento',
      subtitle: `Competência de ${formatIsoDatePtBr(startDate)} a ${formatIsoDatePtBr(endDate)}`,
      columns: ['Profissional', 'Especialidade', 'Procedimento / Descrição', 'Qtd.', 'Faturamento líquido'],
      rows,
      summaryNote: `${rows.length} linha(s) agrupada(s).`,
    };
  }

  if (reportId === 'budgets') {
    const filtered = budgets.filter((b) => b.issueDate >= startDate && b.issueDate <= endDate);
    return {
      id: reportId,
      title: 'Relatório de Orçamentos e Conversão Comercial',
      subtitle: `Emissão de ${formatIsoDatePtBr(startDate)} a ${formatIsoDatePtBr(endDate)}`,
      columns: ['Código', 'Emissão', 'Paciente', 'Título', 'Situação', 'Líquido', 'Convertido'],
      rows: filtered.map((b) => [
        b.code,
        formatIsoDatePtBr(b.issueDate),
        patients.get(b.patientId)?.fullName ?? '—',
        b.title,
        BUDGET_STATUS_LABELS[b.status] ?? b.status,
        formatCentsBRL(b.netTotalCents),
        b.convertedReceivableTitleId ? 'Sim' : 'Não',
      ]),
      summaryNote: `${filtered.length} orçamento(s) · ${filtered.filter((b) => b.convertedReceivableTitleId).length} convertido(s) em contas a receber.`,
    };
  }

  if (reportId === 'commissions') {
    const filtered = commissions.filter(
      (c) => c.referenceDate >= startDate && c.referenceDate <= endDate
    );
    const payoutById = new Map(payouts.map((p) => [p.id, p]));
    return {
      id: reportId,
      title: 'Relatório de Comissões e Repasses',
      subtitle: `Referência de ${formatIsoDatePtBr(startDate)} a ${formatIsoDatePtBr(endDate)}`,
      columns: ['Data ref.', 'Profissional', 'Procedimento', 'Regra (snapshot)', 'Base', 'Comissão', 'Situação', 'Repasse'],
      rows: filtered.map((c) => [
        formatIsoDatePtBr(c.referenceDate),
        profs.get(c.professionalId)?.name ?? '—',
        c.procedureNameSnapshot,
        c.ruleDescriptionSnapshot,
        formatCentsBRL(c.baseAmountCents),
        formatCentsBRL(c.commissionAmountCents),
        COMMISSION_STATUS_LABELS[c.status] ?? c.status,
        c.payoutId ? `Pago em ${formatIsoDatePtBr(payoutById.get(c.payoutId)?.paidAt ?? '')}` : '—',
      ]),
      summaryNote: `${filtered.length} lançamento(s) de comissão no período.`,
    };
  }

  // delinquency
  const overdueRows: string[][] = [];
  let totalOverdueCents = 0;
  for (const t of receivables) {
    if (t.status === 'cancelada') continue;
    for (const inst of t.installments) {
      const pending = Math.max(0, inst.amountCents - inst.paidAmountCents);
      if (pending > 0 && inst.dueDate < todayIso) {
        totalOverdueCents += pending;
        overdueRows.push([
          formatIsoDatePtBr(inst.dueDate),
          t.patientId ? (patients.get(t.patientId)?.fullName ?? '—') : '—',
          t.description,
          `${inst.installmentNumber}/${inst.totalInstallments}`,
          formatCentsBRL(inst.amountCents),
          formatCentsBRL(pending),
        ]);
      }
    }
  }
  return {
    id: 'delinquency',
    title: 'Relatório de Inadimplência (Parcelas Vencidas)',
    subtitle: `Referência atual: ${formatIsoDatePtBr(todayIso)}`,
    columns: ['Vencimento', 'Paciente', 'Título', 'Parcela', 'Valor original', 'Saldo em atraso'],
    rows: overdueRows,
    summaryNote: `${overdueRows.length} parcela(s) vencida(s) · Total em atraso: ${formatCentsBRL(totalOverdueCents)}`,
  };
}
