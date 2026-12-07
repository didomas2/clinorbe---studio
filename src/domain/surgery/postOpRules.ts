import type {
  EntityId,
  PostOpComplication,
  PostOpComplicationPriority,
  PostOpComplicationStatus,
  PostOpContactChannel,
  PostOpEvolutionEntry,
  PostOpFindingState,
  PostOpFollowUpPlan,
  PostOpInfoSource,
  PostOpReturnStatus,
  SurgicalCase,
} from '@/src/types/models';

export const POSTOP_RETURN_STATUS_LABELS: Record<PostOpReturnStatus, string> = {
  programado: 'Programado',
  realizado: 'Realizado',
  faltou: 'Paciente faltou',
  reagendado: 'Reagendado',
  cancelado: 'Cancelado',
};

export const POSTOP_FINDING_STATE_LABELS: Record<PostOpFindingState, string> = {
  presente: 'Presente',
  negado: 'Negado',
  desconhecido: 'Desconhecido',
  nao_avaliado: 'Não avaliado',
};

export const POSTOP_INFO_SOURCE_LABELS: Record<PostOpInfoSource, string> = {
  relato_paciente: 'Relato do paciente',
  relato_responsavel: 'Relato do responsável',
  observacao_profissional: 'Observação profissional',
};

export const POSTOP_COMPLICATION_STATUS_LABELS: Record<PostOpComplicationStatus, string> = {
  registrada: 'Registrada',
  em_avaliacao: 'Em avaliação',
  em_acompanhamento: 'Em acompanhamento',
  resolvida_registro_profissional: 'Resolvida (registro profissional)',
};

export const POSTOP_COMPLICATION_PRIORITY_LABELS: Record<PostOpComplicationPriority, string> = {
  baixa: 'Baixa (manual)',
  media: 'Média (manual)',
  alta: 'Alta (manual)',
};

export const POSTOP_CONTACT_CHANNEL_LABELS: Record<PostOpContactChannel, string> = {
  telefone: 'Telefone',
  mensagem: 'Mensagem',
  presencial: 'Presencial',
  outro: 'Outro canal',
};

export interface PainEvolutionPoint {
  evolutionId: EntityId;
  recordedAt: string;
  dateLabel: string;
  painValue: number; // estritamente 0..10 quando explicitamente registrado
  sourceOfInfo: PostOpInfoSource;
  professionalName: string;
}

export interface PainEvolutionSeriesResult {
  points: PainEvolutionPoint[];
  omittedUninformedCount: number;
  totalEvolutionsCount: number;
  disclaimer: string;
}

/**
 * Monta série cronológica da escala de dor (0 a 10).
 * REGRA CRÍTICA: entradas com painScale0To10 === null ou undefined são EXPLICITAMENTE
 * omitidas do gráfico e contabilizadas em omittedUninformedCount — NUNCA preenchidas como 0.
 * Não interpreta clinicamente se a curva é "normal" ou "anormal".
 */
export function buildPainEvolutionSeries(
  evolutions: PostOpEvolutionEntry[]
): PainEvolutionSeriesResult {
  const sorted = [...evolutions].sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
  const points: PainEvolutionPoint[] = [];
  let omittedUninformedCount = 0;

  for (const ev of sorted) {
    if (
      ev.painScale0To10 === null ||
      ev.painScale0To10 === undefined ||
      !Number.isFinite(ev.painScale0To10)
    ) {
      omittedUninformedCount += 1;
      continue;
    }

    const clamped = Math.max(0, Math.min(10, Math.round(ev.painScale0To10)));
    const datePart = ev.recordedAt.slice(0, 10);
    const [y, m, d] = datePart.split('-');
    const timePart = ev.recordedAt.slice(11, 16);
    const dateLabel = y && m && d ? `${d}/${m}${timePart ? ` ${timePart}` : ''}` : ev.recordedAt;

    points.push({
      evolutionId: ev.id,
      recordedAt: ev.recordedAt,
      dateLabel,
      painValue: clamped,
      sourceOfInfo: ev.sourceOfInfo,
      professionalName: ev.professionalNameSnapshot,
    });
  }

  return {
    points,
    omittedUninformedCount,
    totalEvolutionsCount: sorted.length,
    disclaimer:
      'Exibição cronológica dos valores registrados (0 a 10). Registros sem dor informada não são convertidos em 0. A interpretação clínica pertence exclusivamente ao profissional.',
  };
}

export function validatePainScaleInput(raw: string): {
  valid: boolean;
  value: number | null;
  error?: string;
} {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { valid: true, value: null };
  }
  if (!/^\d+$/.test(trimmed)) {
    return { valid: false, value: null, error: 'Informe um número inteiro entre 0 e 10, ou deixe em branco.' };
  }
  const num = Number(trimmed);
  if (num < 0 || num > 10) {
    return { valid: false, value: null, error: 'A escala de dor deve estar entre 0 e 10.' };
  }
  return { valid: true, value: num };
}

export interface PostOpPendingAlertItem {
  kind:
    | 'retorno_proximo'
    | 'retorno_em_atraso'
    | 'intercorrencia_aberta'
    | 'caso_sem_encerramento'
    | 'avaliacao_pendente';
  surgicalCaseId: EntityId;
  surgicalCaseCode: string;
  patientId: EntityId;
  referenceDate?: string;
  summary: string;
}

/**
 * Organiza pendências administrativas de acompanhamento pós-operatório
 * sem gerar alarmes diagnósticos ou triagem clínica automática.
 */
export function computePostOpPendingAlerts(params: {
  cases: SurgicalCase[];
  plans: PostOpFollowUpPlan[];
  evolutions: PostOpEvolutionEntry[];
  complications: PostOpComplication[];
  todayIso: string;
}): PostOpPendingAlertItem[] {
  const alerts: PostOpPendingAlertItem[] = [];
  const caseMap = new Map(params.cases.filter((c) => !c.archived).map((c) => [c.id, c]));

  // Calcula data limite "próximos 7 dias" em UTC civil
  const [ty, tm, td] = params.todayIso.split('-').map(Number);
  const plus7 = new Date(Date.UTC(ty, (tm || 1) - 1, (td || 1) + 7));
  const plus7Iso = plus7.toISOString().slice(0, 10);

  for (const plan of params.plans) {
    const sCase = caseMap.get(plan.surgicalCaseId);
    if (!sCase || plan.status !== 'ativo') continue;

    for (const ret of plan.scheduledReturns) {
      if (ret.status !== 'programado' && ret.status !== 'reagendado') continue;
      if (ret.plannedDate < params.todayIso) {
        alerts.push({
          kind: 'retorno_em_atraso',
          surgicalCaseId: sCase.id,
          surgicalCaseCode: sCase.code,
          patientId: sCase.patientId,
          referenceDate: ret.plannedDate,
          summary: `${ret.followUpType} previsto para ${ret.plannedDate} ainda sem registro de realização.`,
        });
      } else if (ret.plannedDate <= plus7Iso) {
        alerts.push({
          kind: 'retorno_proximo',
          surgicalCaseId: sCase.id,
          surgicalCaseCode: sCase.code,
          patientId: sCase.patientId,
          referenceDate: ret.plannedDate,
          summary: `${ret.followUpType} programado para ${ret.plannedDate}.`,
        });
      }
    }

    const caseEvolutions = params.evolutions.filter((e) => e.surgicalCaseId === sCase.id);
    if (caseEvolutions.length === 0 && sCase.status === 'em_acompanhamento') {
      alerts.push({
        kind: 'avaliacao_pendente',
        surgicalCaseId: sCase.id,
        surgicalCaseCode: sCase.code,
        patientId: sCase.patientId,
        referenceDate: plan.procedureDate,
        summary: 'Caso em acompanhamento pós-operatório ainda sem registro de evolução.',
      });
    }
  }

  for (const comp of params.complications) {
    const sCase = caseMap.get(comp.surgicalCaseId);
    if (!sCase || comp.status === 'resolvida_registro_profissional') continue;
    alerts.push({
      kind: 'intercorrencia_aberta',
      surgicalCaseId: sCase.id,
      surgicalCaseCode: sCase.code,
      patientId: sCase.patientId,
      referenceDate: comp.reassessmentDate ?? comp.recordedDate,
      summary: `Intercorrência registrada (${comp.userCategory || 'Sem categoria'} — ${POSTOP_COMPLICATION_STATUS_LABELS[comp.status]}).`,
    });
  }

  for (const sCase of caseMap.values()) {
    if (sCase.status === 'realizada') {
      alerts.push({
        kind: 'caso_sem_encerramento',
        surgicalCaseId: sCase.id,
        surgicalCaseCode: sCase.code,
        patientId: sCase.patientId,
        referenceDate: sCase.plannedDate,
        summary:
          'Cirurgia marcada como realizada sem encaminhamento para acompanhamento pós-operatório ou encerramento explícito.',
      });
    }
  }

  return alerts;
}

export interface ComplicationCategoryBreakdown {
  category: string;
  count: number;
  distinctCasesCount: number;
  rateBp: number | null; // basis points (ex: 1250 = 12,50%) apenas quando denominator > 0
}

export interface ComplicationIndicatorsReport {
  periodLabel: string;
  numeratorComplicationsCount: number;
  numeratorCasesWithComplicationCount: number;
  denominatorRealizedCasesCount: number;
  casesWithComplicationRateBp: number | null;
  byCategory: ComplicationCategoryBreakdown[];
  byProcedure: Array<{
    procedureName: string;
    realizedCasesCount: number;
    casesWithComplicationCount: number;
    rateBp: number | null;
  }>;
  inclusionCriteria: string;
  completenessDisclaimer: string;
}

/**
 * Calcula indicadores descritivos de intercorrências com transparência metodológica:
 * numerador, denominador, período, critério de inclusão e aviso de completude.
 * NUNCA gera rankings clínicos comparativos de profissionais.
 */
export function computeComplicationIndicators(params: {
  cases: SurgicalCase[];
  complications: PostOpComplication[];
  dateFrom?: string;
  dateTo?: string;
}): ComplicationIndicatorsReport {
  const realizedCases = params.cases.filter((c) => {
    if (c.archived) return false;
    if (
      c.status !== 'realizada' &&
      c.status !== 'em_acompanhamento' &&
      c.status !== 'encerrada'
    ) {
      return false;
    }
    const refDate = c.plannedDate ?? c.updatedAt.slice(0, 10);
    if (params.dateFrom && refDate < params.dateFrom) return false;
    if (params.dateTo && refDate > params.dateTo) return false;
    return true;
  });

  const realizedIds = new Set(realizedCases.map((c) => c.id));
  const eligibleComplications = params.complications.filter((comp) =>
    realizedIds.has(comp.surgicalCaseId)
  );

  const distinctCasesWithComp = new Set(eligibleComplications.map((c) => c.surgicalCaseId));
  const denominator = realizedCases.length;

  const catMap = new Map<string, { count: number; cases: Set<EntityId> }>();
  for (const comp of eligibleComplications) {
    const key = comp.userCategory.trim() || 'Não categorizada';
    const current = catMap.get(key) ?? { count: 0, cases: new Set<EntityId>() };
    current.count += 1;
    current.cases.add(comp.surgicalCaseId);
    catMap.set(key, current);
  }

  const byCategory: ComplicationCategoryBreakdown[] = Array.from(catMap.entries())
    .map(([category, info]) => ({
      category,
      count: info.count,
      distinctCasesCount: info.cases.size,
      rateBp:
        denominator > 0 ? Math.round((info.cases.size * 10000) / denominator) : null,
    }))
    .sort((a, b) => b.count - a.count);

  const procMap = new Map<string, { total: number; withComp: number }>();
  for (const c of realizedCases) {
    const procName = c.primaryProcedureNameSnapshot || 'Sem procedimento principal';
    const entry = procMap.get(procName) ?? { total: 0, withComp: 0 };
    entry.total += 1;
    if (distinctCasesWithComp.has(c.id)) {
      entry.withComp += 1;
    }
    procMap.set(procName, entry);
  }

  const byProcedure = Array.from(procMap.entries())
    .map(([procedureName, info]) => ({
      procedureName,
      realizedCasesCount: info.total,
      casesWithComplicationCount: info.withComp,
      rateBp:
        info.total > 0 ? Math.round((info.withComp * 10000) / info.total) : null,
    }))
    .sort((a, b) => b.realizedCasesCount - a.realizedCasesCount);

  const periodLabel =
    params.dateFrom || params.dateTo
      ? `${params.dateFrom ?? 'início'} até ${params.dateTo ?? 'hoje'}`
      : 'Todos os registros disponíveis';

  return {
    periodLabel,
    numeratorComplicationsCount: eligibleComplications.length,
    numeratorCasesWithComplicationCount: distinctCasesWithComp.size,
    denominatorRealizedCasesCount: denominator,
    casesWithComplicationRateBp:
      denominator > 0
        ? Math.round((distinctCasesWithComp.size * 10000) / denominator)
        : null,
    byCategory,
    byProcedure,
    inclusionCriteria:
      'Denominador: cirurgias não arquivadas com status "Realizada", "Em acompanhamento" ou "Encerrada" no período selecionado. Numerador: intercorrências registradas manualmente vinculadas exclusivamente a esses casos.',
    completenessDisclaimer:
      'Indicador descritivo sujeito à completude dos registros preenchidos no ambiente demonstrativo. Não representa taxa epidemiológica validada e não compara desempenho clínico entre profissionais.',
  };
}
