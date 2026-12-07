import { validateClinicalDateTime } from '@/src/domain/clinicalRecordRules';
import { isValidEntityId } from '@/src/domain/validation/centralValidationRules';
import { ODONTOGRAM_ENTRY_KIND_META } from '@/src/lib/locale';
import {
  DentitionMode,
  EntityId,
  OdontogramEntryCategory,
  OdontogramEntryKind,
  OdontogramRecord,
  ToothSurface,
} from '@/src/types/models';

export const PERMANENT_Q1_UPPER_RIGHT = ['18', '17', '16', '15', '14', '13', '12', '11'] as const;
export const PERMANENT_Q2_UPPER_LEFT = ['21', '22', '23', '24', '25', '26', '27', '28'] as const;
export const PERMANENT_Q4_LOWER_RIGHT = ['48', '47', '46', '45', '44', '43', '42', '41'] as const;
export const PERMANENT_Q3_LOWER_LEFT = ['31', '32', '33', '34', '35', '36', '37', '38'] as const;

export const DECIDUOUS_Q5_UPPER_RIGHT = ['55', '54', '53', '52', '51'] as const;
export const DECIDUOUS_Q6_UPPER_LEFT = ['61', '62', '63', '64', '65'] as const;
export const DECIDUOUS_Q8_LOWER_RIGHT = ['85', '84', '83', '82', '81'] as const;
export const DECIDUOUS_Q7_LOWER_LEFT = ['71', '72', '73', '74', '75'] as const;

export const PERMANENT_FDI_TEETH = new Set<string>([
  ...PERMANENT_Q1_UPPER_RIGHT,
  ...PERMANENT_Q2_UPPER_LEFT,
  ...PERMANENT_Q4_LOWER_RIGHT,
  ...PERMANENT_Q3_LOWER_LEFT,
]);

export const DECIDUOUS_FDI_TEETH = new Set<string>([
  ...DECIDUOUS_Q5_UPPER_RIGHT,
  ...DECIDUOUS_Q6_UPPER_LEFT,
  ...DECIDUOUS_Q8_LOWER_RIGHT,
  ...DECIDUOUS_Q7_LOWER_LEFT,
]);

export const ALL_VALID_FDI_TEETH = new Set<string>([
  ...PERMANENT_FDI_TEETH,
  ...DECIDUOUS_FDI_TEETH,
]);

export const ALL_DENTITION_MODES: DentitionMode[] = ['permanent', 'deciduous', 'mixed'];

export const ALL_ODONTOGRAM_CATEGORIES: OdontogramEntryCategory[] = [
  'condicao',
  'procedimento_planejado',
  'procedimento_realizado',
];

export const ALL_ODONTOGRAM_KINDS: OdontogramEntryKind[] = [
  'sem_alteracao',
  'carie',
  'restauracao',
  'fratura',
  'ausencia',
  'implante',
  'coroa',
  'protese',
  'tratamento_endodontico',
  'lesao',
  'mobilidade',
  'procedimento_planejado',
  'procedimento_realizado',
  'outra_condicao',
];

export const ALL_TOOTH_SURFACES: ToothSurface[] = ['M', 'D', 'V', 'L', 'O', 'whole'];
export const VALID_TOOTH_SURFACES_SET = new Set<string>(ALL_TOOTH_SURFACES);

/**
 * HT-DEV-CZ-I006: Explicit lifecycle distinction across odontogram entries:
 * - current_finding: active clinical finding/condition (non-superseded)
 * - planned_procedure: planned dental intervention linked or unlinked to a treatment plan
 * - completed_treatment: performed/completed treatment
 * - historical_record: explicitly marked historical OR superseded by a finalized rectification
 */
export type OdontogramLifecycleState =
  | 'current_finding'
  | 'planned_procedure'
  | 'completed_treatment'
  | 'historical_record';

export const ODONTOGRAM_LIFECYCLE_LABELS: Record<OdontogramLifecycleState, string> = {
  current_finding: 'Achado atual',
  planned_procedure: 'Procedimento planejado',
  completed_treatment: 'Tratamento realizado',
  historical_record: 'Registro histórico',
};

export interface OdontogramArchLayout {
  mode: DentitionMode;
  showPermanent: boolean;
  showDeciduous: boolean;
  upperRightPermanent: readonly string[];
  upperLeftPermanent: readonly string[];
  lowerRightPermanent: readonly string[];
  lowerLeftPermanent: readonly string[];
  upperRightDeciduous: readonly string[];
  upperLeftDeciduous: readonly string[];
  lowerRightDeciduous: readonly string[];
  lowerLeftDeciduous: readonly string[];
}

export function isValidFdiTooth(tooth: string): boolean {
  return typeof tooth === 'string' && ALL_VALID_FDI_TEETH.has(tooth.trim());
}

export function isValidToothSurface(surface: string): surface is ToothSurface {
  return typeof surface === 'string' && VALID_TOOTH_SURFACES_SET.has(surface);
}

/**
 * Validates whether an FDI tooth number is compatible with the declared dentition mode:
 * - permanent: 11–48 only
 * - deciduous: 51–85 only
 * - mixed: 11–48 and 51–85
 */
export function isToothCompatibleWithDentitionMode(
  tooth: string,
  dentitionMode: DentitionMode
): boolean {
  if (!isValidFdiTooth(tooth)) return false;
  if (dentitionMode === 'permanent') return PERMANENT_FDI_TEETH.has(tooth);
  if (dentitionMode === 'deciduous') return DECIDUOUS_FDI_TEETH.has(tooth);
  if (dentitionMode === 'mixed') return ALL_VALID_FDI_TEETH.has(tooth);
  return false;
}

/**
 * Returns the FDI quadrant rows for a chosen dentition mode.
 * Does NOT auto-infer tooth presence or eruption from patient birthDate.
 */
export function getVisibleOdontogramTeeth(mode: DentitionMode): OdontogramArchLayout {
  const showPermanent = mode === 'permanent' || mode === 'mixed';
  const showDeciduous = mode === 'deciduous' || mode === 'mixed';
  return {
    mode,
    showPermanent,
    showDeciduous,
    upperRightPermanent: showPermanent ? PERMANENT_Q1_UPPER_RIGHT : [],
    upperLeftPermanent: showPermanent ? PERMANENT_Q2_UPPER_LEFT : [],
    lowerRightPermanent: showPermanent ? PERMANENT_Q4_LOWER_RIGHT : [],
    lowerLeftPermanent: showPermanent ? PERMANENT_Q3_LOWER_LEFT : [],
    upperRightDeciduous: showDeciduous ? DECIDUOUS_Q5_UPPER_RIGHT : [],
    upperLeftDeciduous: showDeciduous ? DECIDUOUS_Q6_UPPER_LEFT : [],
    lowerRightDeciduous: showDeciduous ? DECIDUOUS_Q8_LOWER_RIGHT : [],
    lowerLeftDeciduous: showDeciduous ? DECIDUOUS_Q7_LOWER_LEFT : [],
  };
}

export function getDefaultCategoryForKind(kind: OdontogramEntryKind): OdontogramEntryCategory {
  if (kind === 'procedimento_planejado') return 'procedimento_planejado';
  if (kind === 'procedimento_realizado') return 'procedimento_realizado';
  return 'condicao';
}

export function isAnteriorToothFdi(toothNumber: string): boolean {
  const unit = Number(toothNumber.slice(-1));
  return unit >= 1 && unit <= 3;
}

export function validateTeethAndSurfaces(params: {
  dentitionMode: DentitionMode;
  teeth: string[];
  surfaces: ToothSurface[];
}): { teethError?: string; surfacesError?: string; dentitionError?: string } {
  const result: { teethError?: string; surfacesError?: string; dentitionError?: string } = {};

  if (!ALL_DENTITION_MODES.includes(params.dentitionMode)) {
    result.dentitionError = 'Modo de dentição inválido (use permanente, decídua ou mista).';
  }

  if (!Array.isArray(params.teeth) || params.teeth.length === 0) {
    result.teethError = 'Selecione ao menos um elemento dentário (notação FDI).';
  } else {
    const invalidTooth = params.teeth.find((t) => !isValidFdiTooth(t));
    if (invalidTooth !== undefined) {
      result.teethError = `Elemento dentário inválido na notação FDI: ${invalidTooth || '(vazio)'}.`;
    } else if (!result.dentitionError) {
      const incompatibleTooth = params.teeth.find(
        (t) => !isToothCompatibleWithDentitionMode(t, params.dentitionMode)
      );
      if (incompatibleTooth) {
        const expectedLabel =
          params.dentitionMode === 'permanent'
            ? 'permanente (11–48)'
            : 'decídua (51–85)';
        result.teethError = `Elemento FDI ${incompatibleTooth} é incompatível com a dentição ${expectedLabel}. Altere para dentição compatível ou mista.`;
      }
    }
  }

  if (!Array.isArray(params.surfaces) || params.surfaces.length === 0) {
    result.surfacesError = 'Selecione ao menos uma face dentária ou "Todo o elemento".';
  } else {
    const invalidSurface = params.surfaces.find((s) => !isValidToothSurface(s));
    if (invalidSurface !== undefined) {
      result.surfacesError = `Face anatômica inválida: ${String(invalidSurface)}.`;
    } else if (params.surfaces.includes('whole') && params.surfaces.length > 1) {
      result.surfacesError =
        'Não combine "Todo o elemento" com faces individuais (M, D, V, L, O) no mesmo registro.';
    }
  }

  return result;
}

export interface OdontogramRecordInput {
  patientId: EntityId;
  dentitionMode: DentitionMode;
  teeth: string[];
  surfaces: ToothSurface[];
  kind: OdontogramEntryKind;
  category?: OdontogramEntryCategory;
  description: string;
  professionalId: EntityId;
  recordedAt: string;
  appointmentId?: EntityId;
  treatmentPlanId?: EntityId;
  treatmentStageId?: EntityId;
  procedureId?: EntityId;
  surgicalCaseId?: EntityId;
  anatomicalRegion?: string;
  isHistorical?: boolean;
}

export function validateOdontogramRecordInput(
  input: OdontogramRecordInput,
  finalize: boolean
): Record<string, string> {
  const errors: Record<string, string> = {};

  if (!input.patientId || !isValidEntityId(input.patientId)) {
    errors.patientId = 'Paciente não identificado ou identificador inválido.';
  }
  if (!input.professionalId || !isValidEntityId(input.professionalId)) {
    errors.professionalId = 'Selecione o profissional responsável com identificador válido.';
  }

  const dtCheck = validateClinicalDateTime(input.recordedAt);
  if (!dtCheck.valid) {
    errors.recordedAt = dtCheck.error ?? 'Data e horário do registro inválidos.';
  }

  const anatomyCheck = validateTeethAndSurfaces({
    dentitionMode: input.dentitionMode,
    teeth: input.teeth,
    surfaces: input.surfaces,
  });
  if (anatomyCheck.dentitionError) {
    errors.dentitionMode = anatomyCheck.dentitionError;
  }
  if (anatomyCheck.teethError) {
    errors.teeth = anatomyCheck.teethError;
  }
  if (anatomyCheck.surfacesError) {
    errors.surfaces = anatomyCheck.surfacesError;
  }

  if (!ALL_ODONTOGRAM_KINDS.includes(input.kind)) {
    errors.kind = 'Selecione o tipo de achado ou procedimento.';
  }

  if (input.category !== undefined) {
    if (!ALL_ODONTOGRAM_CATEGORIES.includes(input.category)) {
      errors.category = 'Categoria do registro odontológico inválida.';
    } else if (
      input.kind === 'procedimento_planejado' &&
      input.category === 'procedimento_realizado'
    ) {
      errors.category =
        'Um registro do tipo "Procedimento planejado" não pode ser classificado como "Procedimento realizado".';
    } else if (
      input.kind === 'procedimento_realizado' &&
      input.category === 'procedimento_planejado'
    ) {
      errors.category =
        'Um registro do tipo "Procedimento realizado" não pode ser classificado como "Procedimento planejado".';
    }
  }

  if (input.anatomicalRegion && input.anatomicalRegion.trim().length > 120) {
    errors.anatomicalRegion = 'Região anatômica deve ter no máximo 120 caracteres.';
  }

  if (
    (input.kind === 'outra_condicao' ||
      (finalize && input.kind !== 'sem_alteracao' && !input.procedureId)) &&
    !input.description.trim()
  ) {
    errors.description = 'Informe uma descrição clínica para este registro odontológico.';
  }

  return errors;
}

/**
 * Classifies an odontogram record into one of the 4 explicit lifecycle states:
 * current_finding | planned_procedure | completed_treatment | historical_record.
 * Any record explicitly flagged as historical OR superseded by a finalized rectification
 * is classified as historical_record while remaining preserved in full.
 */
export function classifyOdontogramRecordState(
  record: OdontogramRecord,
  allPatientRecords: OdontogramRecord[] = []
): OdontogramLifecycleState {
  if (record.isHistorical) {
    return 'historical_record';
  }
  const hasFinalizedRectification = allPatientRecords.some(
    (other) =>
      other.id !== record.id &&
      other.parentRecordId === record.id &&
      other.status === 'finalized'
  );
  if (hasFinalizedRectification) {
    return 'historical_record';
  }
  if (record.category === 'procedimento_realizado' || record.kind === 'procedimento_realizado') {
    return 'completed_treatment';
  }
  if (record.category === 'procedimento_planejado' || record.kind === 'procedimento_planejado') {
    return 'planned_procedure';
  }
  return 'current_finding';
}

export function getOdontogramLifecycleCounts(
  records: OdontogramRecord[]
): Record<OdontogramLifecycleState, number> {
  const counts: Record<OdontogramLifecycleState, number> = {
    current_finding: 0,
    planned_procedure: 0,
    completed_treatment: 0,
    historical_record: 0,
  };
  for (const rec of records) {
    const state = classifyOdontogramRecordState(rec, records);
    counts[state] += 1;
  }
  return counts;
}

export interface ToothSummary {
  toothNumber: string;
  records: OdontogramRecord[];
  latestRecord?: OdontogramRecord;
  primaryBadgeCode?: string;
  primaryFillHex?: string;
  hasMultipleFindings: boolean;
  isAbsent: boolean;
  hasImplant: boolean;
  hasPlannedProcedure: boolean;
  hasRealizedProcedure: boolean;
  historicalCount: number;
  currentFindingsCount: number;
  surfaceColors: Partial<Record<Exclude<ToothSurface, 'whole'>, string>>;
  wholeColor?: string;
}

/**
 * Summarizes all simultaneous clinical records touching a specific FDI tooth.
 * Multiple simultaneous findings on the same tooth are preserved and exposed.
 * Superseded/historical records remain listed in `records` and counted in `historicalCount`
 * while non-historical records drive active visual state.
 */
export function summarizeToothRecords(
  toothNumber: string,
  allPatientRecords: OdontogramRecord[]
): ToothSummary {
  const records = allPatientRecords
    .filter((r) => r.teeth.includes(toothNumber))
    .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));

  if (records.length === 0) {
    return {
      toothNumber,
      records: [],
      hasMultipleFindings: false,
      isAbsent: false,
      hasImplant: false,
      hasPlannedProcedure: false,
      hasRealizedProcedure: false,
      historicalCount: 0,
      currentFindingsCount: 0,
      surfaceColors: {},
    };
  }

  const classified = records.map((rec) => ({
    rec,
    state: classifyOdontogramRecordState(rec, allPatientRecords),
  }));
  const activeEntries = classified.filter((entry) => entry.state !== 'historical_record');
  const effectiveForVisual = activeEntries.length > 0 ? activeEntries.map((e) => e.rec) : records;

  const latestRecord = effectiveForVisual[0];
  const primaryMeta = ODONTOGRAM_ENTRY_KIND_META[latestRecord.kind];
  const surfaceColors: Partial<Record<Exclude<ToothSurface, 'whole'>, string>> = {};
  let wholeColor: string | undefined;

  // Apply oldest -> newest so latest surface coloring stays visually prominent, while all records remain listed
  const chronological = [...effectiveForVisual].reverse();
  for (const rec of chronological) {
    const color = ODONTOGRAM_ENTRY_KIND_META[rec.kind]?.fillHex ?? '#24677D';
    if (rec.surfaces.includes('whole')) {
      wholeColor = color;
    }
    for (const sf of rec.surfaces) {
      if (sf !== 'whole') {
        surfaceColors[sf] = color;
      }
    }
  }

  const distinctKinds = new Set(effectiveForVisual.map((r) => r.kind));
  return {
    toothNumber,
    records,
    latestRecord,
    primaryBadgeCode: primaryMeta?.code,
    primaryFillHex: primaryMeta?.fillHex,
    hasMultipleFindings: effectiveForVisual.length > 1 || distinctKinds.size > 1,
    isAbsent: effectiveForVisual.some((r) => r.kind === 'ausencia'),
    hasImplant: effectiveForVisual.some((r) => r.kind === 'implante'),
    hasPlannedProcedure: activeEntries.some((e) => e.state === 'planned_procedure'),
    hasRealizedProcedure: activeEntries.some((e) => e.state === 'completed_treatment'),
    historicalCount: classified.filter((e) => e.state === 'historical_record').length,
    currentFindingsCount: activeEntries.filter((e) => e.state === 'current_finding').length,
    surfaceColors,
    wholeColor,
  };
}
