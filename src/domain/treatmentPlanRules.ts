import { isValidFdiTooth, isValidToothSurface } from '@/src/domain/odontogramRules';
import { isValidEntityId } from '@/src/domain/validation/centralValidationRules';
import {
  EntityId,
  ToothSurface,
  TreatmentPlan,
  TreatmentPlanAlternative,
  TreatmentPlanAlternativeStatus,
  TreatmentPlanStage,
  TreatmentPlanStatus,
  TreatmentStageStatus,
} from '@/src/types/models';

export interface TreatmentPlanAlternativeInput {
  id: EntityId;
  code?: string;
  label: string;
  description?: string;
  isRecommendedByClinician?: boolean;
  status?: TreatmentPlanAlternativeStatus;
  notes?: string;
}

export interface TreatmentPlanStageInput {
  id?: EntityId;
  order?: number;
  procedureId?: EntityId;
  procedureNameSnapshot: string;
  title: string;
  description?: string;
  professionalId?: EntityId;
  plannedDurationMinutes?: number;
  status: TreatmentStageStatus;
  linkedAppointmentId?: EntityId;
  completedAt?: string;
  notes?: string;
  /** HT-DEV-CZ-I006: Therapeutic alternative, phase, dependencies, anatomical site & odontogram link */
  alternativeId?: EntityId;
  phaseName?: string;
  phaseOrder?: number;
  dependsOnStageIds?: EntityId[];
  anatomicalRegion?: string;
  teeth?: string[];
  surfaces?: ToothSurface[];
  sourceOdontogramRecordId?: EntityId;
}

export interface TreatmentPlanInput {
  patientId: EntityId;
  responsibleProfessionalId: EntityId;
  title: string;
  objective: string;
  specialty: string;
  status: TreatmentPlanStatus;
  stages: TreatmentPlanStageInput[];
  alternatives?: TreatmentPlanAlternativeInput[];
  selectedAlternativeId?: EntityId;
  generalNotes?: string;
  financialPrep?: {
    notes?: string;
    estimatedFutureBillingCode?: string;
  };
}

export interface TreatmentPlanProgress {
  totalStages: number;
  activeStagesCount: number;
  completedCount: number;
  scheduledCount: number;
  percent: number;
}

export const ACCEPTED_PLAN_DISCLAIMER =
  'Registro administrativo demonstrativo — o status "Aceito" não substitui termo de consentimento assinado nem assinatura digital com validade jurídica.';

export const WORKFLOW_INDEPENDENCE_NOTICE =
  'Indicação clínica, aceite comercial, consentimento informado e execução do procedimento são etapas independentes e devem ser registradas separadamente.';

const VALID_ALTERNATIVE_STATUSES = new Set<TreatmentPlanAlternativeStatus>([
  'ativa',
  'selecionada',
  'arquivada',
]);

function normalizeTextKey(value?: string): string {
  return (value ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

/**
 * Builds a deterministic duplicate-detection key for a non-cancelled stage.
 * Two active stages within the same therapeutic alternative (and phase) targeting
 * the same procedure + anatomical location (teeth/surfaces/region) or originating
 * from the same odontogram finding are considered duplicates.
 */
export function buildTreatmentStageDuplicateKey(
  stage: Pick<
    TreatmentPlanStageInput,
    | 'alternativeId'
    | 'phaseName'
    | 'phaseOrder'
    | 'procedureId'
    | 'procedureNameSnapshot'
    | 'title'
    | 'teeth'
    | 'surfaces'
    | 'anatomicalRegion'
  >
): string {
  const altKey = stage.alternativeId ? stage.alternativeId.trim() : '__default__';
  const phaseKey = `${stage.phaseOrder ?? ''}|${normalizeTextKey(stage.phaseName)}`;
  const procKey = stage.procedureId
    ? `proc:${stage.procedureId.trim()}`
    : `title:${normalizeTextKey(stage.title || stage.procedureNameSnapshot)}`;
  const teethKey = Array.from(new Set((stage.teeth ?? []).map((t) => t.trim()).filter(Boolean)))
    .sort()
    .join(',');
  const surfacesKey = Array.from(
    new Set((stage.surfaces ?? []).map((s) => s.trim()).filter(Boolean))
  )
    .sort()
    .join(',');
  const regionKey = normalizeTextKey(stage.anatomicalRegion);
  return `${altKey}::${phaseKey}::${procKey}::${teethKey}::${surfacesKey}::${regionKey}`;
}

export interface DuplicateStageFinding {
  index: number;
  duplicateOfIndex: number;
  reason: 'same_odontogram_finding' | 'same_procedure_and_anatomy';
}

/**
 * Detects duplicate active (non-cancelled) treatment plan stages within the same
 * therapeutic alternative.
 */
export function findDuplicateTreatmentStages(
  stages: TreatmentPlanStageInput[]
): DuplicateStageFinding[] {
  const duplicates: DuplicateStageFinding[] = [];
  const seenBySignature = new Map<string, number>();
  const seenByOdontogramSource = new Map<string, number>();

  stages.forEach((stage, idx) => {
    if (stage.status === 'cancelada') return;

    const altKey = stage.alternativeId ? stage.alternativeId.trim() : '__default__';

    if (stage.sourceOdontogramRecordId) {
      const sourceKey = `${altKey}::odo:${stage.sourceOdontogramRecordId.trim()}`;
      const existingSourceIdx = seenByOdontogramSource.get(sourceKey);
      if (existingSourceIdx !== undefined) {
        duplicates.push({
          index: idx,
          duplicateOfIndex: existingSourceIdx,
          reason: 'same_odontogram_finding',
        });
        return;
      }
      seenByOdontogramSource.set(sourceKey, idx);
    }

    const sig = buildTreatmentStageDuplicateKey(stage);
    const existingSigIdx = seenBySignature.get(sig);
    if (existingSigIdx !== undefined) {
      duplicates.push({
        index: idx,
        duplicateOfIndex: existingSigIdx,
        reason: 'same_procedure_and_anatomy',
      });
      return;
    }
    seenBySignature.set(sig, idx);
  });

  return duplicates;
}

/**
 * Detects circular dependencies among treatment plan stages (e.g., A -> B -> A).
 * Returns the first cycle chain of stage IDs if found, or null if acyclic.
 */
export function detectTreatmentStageDependencyCycle(
  stages: Array<Pick<TreatmentPlanStageInput, 'id' | 'dependsOnStageIds'>>
): string[] | null {
  const adj = new Map<string, string[]>();
  for (const stage of stages) {
    if (!stage.id) continue;
    adj.set(stage.id, [...(stage.dependsOnStageIds ?? [])]);
  }

  const state = new Map<string, 0 | 1 | 2>(); // 0=unvisited, 1=visiting, 2=visited
  const stack: string[] = [];

  const dfs = (nodeId: string): string[] | null => {
    state.set(nodeId, 1);
    stack.push(nodeId);
    const neighbors = adj.get(nodeId) ?? [];
    for (const nextId of neighbors) {
      if (!adj.has(nextId)) continue;
      const nextState = state.get(nextId) ?? 0;
      if (nextState === 1) {
        const cycleStart = stack.indexOf(nextId);
        return [...stack.slice(cycleStart), nextId];
      }
      if (nextState === 0) {
        const found = dfs(nextId);
        if (found) return found;
      }
    }
    stack.pop();
    state.set(nodeId, 2);
    return null;
  };

  for (const nodeId of adj.keys()) {
    if ((state.get(nodeId) ?? 0) === 0) {
      const cycle = dfs(nodeId);
      if (cycle) return cycle;
    }
  }
  return null;
}

export function validateTreatmentPlanInput(
  input: TreatmentPlanInput,
  existingPlan?: TreatmentPlan
): Record<string, string> {
  const errors: Record<string, string> = {};

  if (!input.patientId || !isValidEntityId(input.patientId)) {
    errors.patientId = 'Selecione o paciente do plano de tratamento.';
  }
  if (!input.responsibleProfessionalId || !isValidEntityId(input.responsibleProfessionalId)) {
    errors.responsibleProfessionalId = 'Selecione o profissional responsável pelo plano.';
  }
  if (!input.title.trim()) {
    errors.title = 'Informe o título do plano de tratamento.';
  }
  if (!input.objective.trim()) {
    errors.objective = 'Informe o objetivo administrativo/terapêutico do plano.';
  }
  if (!input.specialty.trim()) {
    errors.specialty = 'Informe a especialidade principal do plano.';
  }

  // Validate therapeutic alternatives when provided
  const alternativeMap = new Map<string, TreatmentPlanAlternativeInput>();
  if (input.alternatives && input.alternatives.length > 0) {
    const seenLabels = new Set<string>();
    input.alternatives.forEach((alt, idx) => {
      if (!alt.id || !isValidEntityId(alt.id)) {
        errors[`alternative_${idx}`] = `Identificador inválido na alternativa terapêutica #${idx + 1}.`;
        return;
      }
      if (alternativeMap.has(alt.id)) {
        errors[`alternative_${idx}`] = `Alternativa terapêutica duplicada (ID ${alt.id}).`;
        return;
      }
      if (!alt.label.trim()) {
        errors[`alternative_${idx}`] = `Informe o nome da alternativa terapêutica #${idx + 1}.`;
        return;
      }
      const normLabel = normalizeTextKey(alt.label);
      if (seenLabels.has(normLabel)) {
        errors[`alternative_${idx}`] = `Já existe outra alternativa terapêutica chamada "${alt.label.trim()}".`;
        return;
      }
      if (alt.status && !VALID_ALTERNATIVE_STATUSES.has(alt.status)) {
        errors[`alternative_${idx}`] = `Situação inválida na alternativa "${alt.label.trim()}".`;
        return;
      }
      seenLabels.add(normLabel);
      alternativeMap.set(alt.id, alt);
    });

    if (input.selectedAlternativeId && !alternativeMap.has(input.selectedAlternativeId)) {
      errors.selectedAlternativeId =
        'A alternativa terapêutica selecionada não pertence a este plano.';
    }
  } else if (input.selectedAlternativeId) {
    errors.selectedAlternativeId =
      'Não é possível selecionar uma alternativa terapêutica quando o plano não possui alternativas cadastradas.';
  }

  if (!input.stages || input.stages.length === 0) {
    errors.stages = 'Adicione ao menos uma etapa ao plano de tratamento.';
  } else {
    const stageById = new Map<string, TreatmentPlanStageInput>();
    input.stages.forEach((st) => {
      if (st.id) {
        stageById.set(st.id, st);
      }
    });

    input.stages.forEach((stage, idx) => {
      if (!stage.title.trim() && !stage.procedureNameSnapshot.trim()) {
        errors[`stage_${idx}`] = `Informe o título ou procedimento da etapa #${idx + 1}.`;
      }
      if (
        stage.plannedDurationMinutes !== undefined &&
        (!Number.isFinite(stage.plannedDurationMinutes) ||
          stage.plannedDurationMinutes < 5 ||
          stage.plannedDurationMinutes > 480)
      ) {
        errors[`stage_duration_${idx}`] =
          `Duração prevista inválida na etapa #${idx + 1} (entre 5 e 480 min).`;
      }
      if (
        stage.phaseOrder !== undefined &&
        (!Number.isInteger(stage.phaseOrder) || stage.phaseOrder < 1 || stage.phaseOrder > 99)
      ) {
        errors[`stage_phase_${idx}`] = `Ordem de fase inválida na etapa #${idx + 1} (use inteiro entre 1 e 99).`;
      }
      if (stage.alternativeId && !alternativeMap.has(stage.alternativeId)) {
        errors[`stage_alternative_${idx}`] =
          `A etapa #${idx + 1} referencia uma alternativa terapêutica inexistente neste plano.`;
      }
      if (stage.teeth && stage.teeth.length > 0) {
        const badTooth = stage.teeth.find((t) => !isValidFdiTooth(t));
        if (badTooth !== undefined) {
          errors[`stage_teeth_${idx}`] =
            `Elemento dentário FDI inválido na etapa #${idx + 1}: ${badTooth || '(vazio)'}.`;
        }
      }
      if (stage.surfaces && stage.surfaces.length > 0) {
        const badSurface = stage.surfaces.find((s) => !isValidToothSurface(s));
        if (badSurface !== undefined) {
          errors[`stage_surfaces_${idx}`] =
            `Face anatômica inválida na etapa #${idx + 1}: ${String(badSurface)}.`;
        } else if (stage.surfaces.includes('whole') && stage.surfaces.length > 1) {
          errors[`stage_surfaces_${idx}`] =
            `Na etapa #${idx + 1}, não combine "Todo o elemento" com faces individuais.`;
        }
      }
      if (stage.anatomicalRegion && stage.anatomicalRegion.trim().length > 120) {
        errors[`stage_region_${idx}`] =
          `Região anatômica da etapa #${idx + 1} deve ter no máximo 120 caracteres.`;
      }
      if (stage.dependsOnStageIds && stage.dependsOnStageIds.length > 0) {
        for (const depId of stage.dependsOnStageIds) {
          if (stage.id && depId === stage.id) {
            errors[`stage_deps_${idx}`] = `A etapa #${idx + 1} não pode depender de si mesma.`;
            break;
          }
          const depStage = stageById.get(depId);
          if (!depStage) {
            errors[`stage_deps_${idx}`] =
              `A etapa #${idx + 1} depende de uma etapa inexistente neste plano.`;
            break;
          }
          if (
            stage.alternativeId &&
            depStage.alternativeId &&
            depStage.alternativeId !== stage.alternativeId
          ) {
            errors[`stage_deps_${idx}`] =
              `A etapa #${idx + 1} não pode depender de uma etapa de outra alternativa terapêutica.`;
            break;
          }
        }
      }
    });

    // Cycle check across dependencies
    const cycle = detectTreatmentStageDependencyCycle(input.stages);
    if (cycle && !errors.stages) {
      errors.stages =
        'Dependência circular detectada entre etapas do plano de tratamento. Revise a ordem de pré-requisitos.';
    }

    // Duplicate stage prevention
    const duplicates = findDuplicateTreatmentStages(input.stages);
    if (duplicates.length > 0) {
      const dup = duplicates[0];
      const msg =
        dup.reason === 'same_odontogram_finding'
          ? `A etapa #${dup.index + 1} duplica a etapa #${dup.duplicateOfIndex + 1} (mesmo achado do odontograma na mesma alternativa).`
          : `A etapa #${dup.index + 1} duplica a etapa #${dup.duplicateOfIndex + 1} (mesmo procedimento e região/elemento na mesma fase/alternativa).`;
      errors[`stage_${dup.index}`] = errors[`stage_${dup.index}`] ?? msg;
      if (!errors.stages) {
        errors.stages = msg;
      }
    }
  }

  // Guardrail: preserve already completed ('realizada') stages when editing
  if (existingPlan) {
    const existingCompletedIds = new Set(
      existingPlan.stages.filter((s) => s.status === 'realizada').map((s) => s.id)
    );
    const incomingMap = new Map(
      (input.stages ?? []).filter((s) => s.id).map((s) => [s.id as string, s])
    );

    for (const completedId of existingCompletedIds) {
      const nextStage = incomingMap.get(completedId);
      if (!nextStage || nextStage.status !== 'realizada') {
        errors.stages =
          'Etapas já marcadas como "Realizada" devem ser preservadas para manter o histórico do plano.';
        break;
      }
    }
  }

  return errors;
}

export function reorderTreatmentStages<T extends object>(
  stages: T[],
  index: number,
  direction: 'up' | 'down'
): Array<T & { order: number }> {
  const targetIndex = direction === 'up' ? index - 1 : index + 1;
  if (index < 0 || index >= stages.length || targetIndex < 0 || targetIndex >= stages.length) {
    return stages.map((item, idx) => ({ ...item, order: idx + 1 }));
  }

  const next = [...stages];
  const [moved] = next.splice(index, 1);
  next.splice(targetIndex, 0, moved);
  return next.map((item, idx) => ({
    ...item,
    order: idx + 1,
  }));
}

/**
 * Purely administrative progress ratio across non-cancelled stages.
 * Does NOT represent clinical prognosis or therapeutic efficacy.
 */
export function computeTreatmentPlanProgress(
  stages: Pick<TreatmentPlanStage, 'status'>[]
): TreatmentPlanProgress {
  const totalStages = stages.length;
  const activeStages = stages.filter((s) => s.status !== 'cancelada');
  const activeStagesCount = activeStages.length;
  const completedCount = activeStages.filter((s) => s.status === 'realizada').length;
  const scheduledCount = activeStages.filter((s) => s.status === 'agendada').length;
  const percent =
    activeStagesCount === 0 ? 0 : Math.round((completedCount / activeStagesCount) * 100);

  return {
    totalStages,
    activeStagesCount,
    completedCount,
    scheduledCount,
    percent,
  };
}

export function normalizeTreatmentAlternatives(
  alternatives?: TreatmentPlanAlternativeInput[]
): TreatmentPlanAlternative[] | undefined {
  if (!alternatives || alternatives.length === 0) return undefined;
  return alternatives.map((alt) => ({
    id: alt.id,
    code: alt.code?.trim() || undefined,
    label: alt.label.trim(),
    description: alt.description?.trim() || undefined,
    isRecommendedByClinician: Boolean(alt.isRecommendedByClinician),
    status: alt.status ?? 'ativa',
    notes: alt.notes?.trim() || undefined,
  }));
}
