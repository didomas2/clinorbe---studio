import { PermissionCode } from '@/shared/authContracts';
import {
  CLINICAL_ALERT_CATEGORY_LABELS,
  CLINICAL_ALERT_STATUS_LABELS,
  CLINICAL_FIELD_STATUS_LABELS,
} from '@/src/lib/locale';
import {
  ClinicalAlertCategory,
  ClinicalAlertContradictionResolution,
  ClinicalAlertStatus,
  ClinicalFieldStatus,
  ClinicalFormRecord,
  ClinicalFormResponseItem,
  EntityId,
  MedicalHistory,
  MedicalHistoryFieldChange,
  MedicalHistorySnapshotPayload,
  PatientClinicalAlertEntry,
  PatientClinicalAlertsRecord,
  Professional,
} from '@/src/types/models';
import { STANDARD_CLINICAL_ALERT_CATEGORIES } from './clinicalTemplateRules';

export const MEDICAL_HISTORY_FIELD_LABELS: Record<
  keyof Omit<MedicalHistorySnapshotPayload, 'clinicalObservations'>,
  string
> = {
  chiefComplaint: 'Queixa principal',
  medicalHistory: 'História médica',
  preexistingConditions: 'Doenças e condições preexistentes',
  allergies: 'Alergias conhecidas',
  currentMedications: 'Medicamentos em uso',
  surgicalHistory: 'Histórico cirúrgico',
};

export function extractMedicalHistorySnapshot(
  source: Pick<
    MedicalHistory,
    | 'chiefComplaint'
    | 'medicalHistory'
    | 'preexistingConditions'
    | 'allergies'
    | 'currentMedications'
    | 'surgicalHistory'
    | 'clinicalObservations'
  >
): MedicalHistorySnapshotPayload {
  return {
    chiefComplaint: {
      status: source.chiefComplaint.status,
      details: (source.chiefComplaint.details ?? '').trim(),
    },
    medicalHistory: {
      status: source.medicalHistory.status,
      details: (source.medicalHistory.details ?? '').trim(),
    },
    preexistingConditions: {
      status: source.preexistingConditions.status,
      details: (source.preexistingConditions.details ?? '').trim(),
    },
    allergies: {
      status: source.allergies.status,
      details: (source.allergies.details ?? '').trim(),
    },
    currentMedications: {
      status: source.currentMedications.status,
      details: (source.currentMedications.details ?? '').trim(),
    },
    surgicalHistory: {
      status: source.surgicalHistory.status,
      details: (source.surgicalHistory.details ?? '').trim(),
    },
    clinicalObservations: (source.clinicalObservations ?? '').trim(),
  };
}

export function diffMedicalHistorySnapshots(
  previous: MedicalHistorySnapshotPayload,
  current: MedicalHistorySnapshotPayload
): MedicalHistoryFieldChange[] {
  const changes: MedicalHistoryFieldChange[] = [];
  const structuredKeys: Array<keyof Omit<MedicalHistorySnapshotPayload, 'clinicalObservations'>> = [
    'chiefComplaint',
    'medicalHistory',
    'preexistingConditions',
    'allergies',
    'currentMedications',
    'surgicalHistory',
  ];

  for (const key of structuredKeys) {
    const prevField = previous[key];
    const nextField = current[key];
    if (
      prevField.status !== nextField.status ||
      prevField.details.trim() !== nextField.details.trim()
    ) {
      changes.push({
        fieldKey: key,
        label: MEDICAL_HISTORY_FIELD_LABELS[key],
        previousStatus: prevField.status,
        previousDetails: prevField.details.trim(),
        currentStatus: nextField.status,
        currentDetails: nextField.details.trim(),
      });
    }
  }

  if (previous.clinicalObservations.trim() !== current.clinicalObservations.trim()) {
    changes.push({
      fieldKey: 'clinicalObservations',
      label: 'Observações clínicas complementares',
      previousDetails: previous.clinicalObservations.trim(),
      currentDetails: current.clinicalObservations.trim(),
    });
  }

  return changes;
}

export function formatMedicalHistoryFieldValueSummary(
  status: ClinicalFieldStatus | undefined,
  details: string
): string {
  if (!status) {
    return details || '—';
  }
  const label = CLINICAL_FIELD_STATUS_LABELS[status] ?? status;
  if (status === 'informed') {
    return details ? `${label}: ${details}` : label;
  }
  return label;
}

/**
 * RBAC guard for clinical alerts and sensitive anamnesis summaries.
 * Strictly requires `clinical_records.view` (deny-by-default for reception, financial,
 * commercial, inventory, auditor, tech admin, and admins without clinical link).
 */
export function canViewClinicalAlerts(
  effectivePermissions: ReadonlySet<PermissionCode> | readonly PermissionCode[]
): boolean {
  const permSet =
    effectivePermissions instanceof Set ? effectivePermissions : new Set(effectivePermissions);
  return permSet.has('clinical_records.view');
}

export function canEditClinicalAlerts(
  effectivePermissions: ReadonlySet<PermissionCode> | readonly PermissionCode[]
): boolean {
  const permSet =
    effectivePermissions instanceof Set ? effectivePermissions : new Set(effectivePermissions);
  return permSet.has('clinical_records.view') && permSet.has('clinical_records.create');
}

export type ClinicalAlertSourceKind =
  | 'alerts_record'
  | 'legacy_anamnesis'
  | 'template_form'
  | 'unfilled';

export interface ClinicalAlertSourceContribution {
  sourceId: string;
  sourceKind: ClinicalAlertSourceKind;
  sourceLabel: string;
  status: ClinicalAlertStatus;
  details: string;
  recordedAt?: string;
  authorName?: string;
}

export interface UnifiedClinicalAlertItem {
  category: ClinicalAlertCategory;
  label: string;
  status: ClinicalAlertStatus;
  statusLabel: string;
  details: string;
  primarySource: ClinicalAlertSourceKind;
  primarySourceLabel: string;
  reviewDate?: string;
  reviewerName?: string;
  contributingSources: ClinicalAlertSourceContribution[];
  hasUnresolvedContradiction: boolean;
  contradictionSources: ClinicalAlertSourceContribution[];
  contradictionSignature: string;
  activeResolution?: ClinicalAlertContradictionResolution;
}

function mapLegacyFieldStatusToAlertStatus(status: ClinicalFieldStatus): ClinicalAlertStatus {
  if (status === 'informed') return 'present';
  if (status === 'denied') return 'denied';
  if (status === 'unknown') return 'unknown';
  return 'unfilled';
}

function normalizeForComparison(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function classifyResponseAlertCategory(
  resp: ClinicalFormResponseItem
): ClinicalAlertCategory | null {
  const hay = normalizeForComparison(`${resp.fieldKey} ${resp.fieldLabelSnapshot}`);
  if (hay.includes('anticoagulant') || hay.includes('hemorrag') || hay.includes('coagulac')) {
    return 'anticoagulants';
  }
  if (hay.includes('alerg')) {
    return 'allergies';
  }
  if (hay.includes('medicament')) {
    return 'medications';
  }
  if (
    hay.includes('condicoes_sistemicas') ||
    hay.includes('condicao_sistemica') ||
    hay.includes('condicoes sistemicas') ||
    hay.includes('doencas_preexistentes') ||
    hay.includes('doencas preexistentes') ||
    hay.includes('comorbidad')
  ) {
    return 'systemic_conditions';
  }
  if (hay.includes('necessidades_especiais') || hay.includes('precaucoes')) {
    return 'special_needs';
  }
  return null;
}

function extractStatusAndDetailsFromResponse(
  resp: ClinicalFormResponseItem
): { status: ClinicalAlertStatus; details: string } {
  const val = resp.value;
  const extraDetails = (resp.details ?? '').trim();

  if (val === null || val === undefined || val === '') {
    return { status: 'unfilled', details: '' };
  }

  if (resp.fieldTypeSnapshot === 'yes_no_unknown') {
    if (val === 'yes') {
      return {
        status: 'present',
        details: extraDetails || `${resp.fieldLabelSnapshot}: informado como presente.`,
      };
    }
    if (val === 'no') {
      return { status: 'denied', details: '' };
    }
    if (val === 'unknown') {
      return { status: 'unknown', details: '' };
    }
    return { status: 'unfilled', details: '' };
  }

  if (resp.fieldTypeSnapshot === 'yes_no') {
    if (val === true) {
      return {
        status: 'present',
        details: extraDetails || `${resp.fieldLabelSnapshot}: informado como presente.`,
      };
    }
    if (val === false) {
      return { status: 'denied', details: '' };
    }
    return { status: 'unfilled', details: '' };
  }

  if (Array.isArray(val)) {
    const cleaned = val.map((v) => String(v).trim()).filter(Boolean);
    if (cleaned.length === 0) {
      return { status: 'unfilled', details: '' };
    }
    const onlyNone = cleaned.every((v) =>
      normalizeForComparison(v).startsWith('nenhum')
    );
    if (onlyNone) {
      return { status: 'denied', details: '' };
    }
    const positive = cleaned.filter((v) => !normalizeForComparison(v).startsWith('nenhum'));
    const joined = positive.join(', ');
    return {
      status: 'present',
      details: extraDetails ? `${joined} — ${extraDetails}` : joined,
    };
  }

  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return { status: 'unfilled', details: '' };
    const norm = normalizeForComparison(trimmed);
    if (norm === 'nega' || norm === 'nao' || norm === 'nenhuma' || norm === 'nenhum') {
      return { status: 'denied', details: '' };
    }
    if (norm === 'desconhecido' || norm === 'nao sabe informar') {
      return { status: 'unknown', details: '' };
    }
    return { status: 'present', details: extraDetails ? `${trimmed} — ${extraDetails}` : trimmed };
  }

  return { status: 'unfilled', details: '' };
}

/**
 * Extracts normalized alert signals from a patient's structured clinical forms
 * (finalized or draft, sorted newest-first, strictly scoped to patientId).
 * Never treats unanswered/null fields as absence of disease or clinical risk.
 */
export function extractTemplateAlertSignals(
  patientId: EntityId,
  formRecords: ClinicalFormRecord[],
  professionals: Pick<Professional, 'id' | 'name'>[] = []
): Map<ClinicalAlertCategory, ClinicalAlertSourceContribution[]> {
  const profMap = new Map(professionals.map((p) => [p.id, p.name]));
  const map = new Map<ClinicalAlertCategory, ClinicalAlertSourceContribution[]>();

  const patientForms = formRecords
    .filter((r) => r.patientId === patientId)
    .sort((a, b) => b.attendedAt.localeCompare(a.attendedAt));

  // Keep only the latest record per template+category to avoid duplicate historical clutter
  const seenTemplateCategory = new Set<string>();

  for (const form of patientForms) {
    const authorName = profMap.get(form.professionalId);
    const statusSuffix = form.status === 'draft' ? ' (rascunho)' : '';
    const sourceLabel = `Ficha: ${form.templateNameSnapshot} v${form.templateVersion}${statusSuffix}`;

    for (const resp of form.responses) {
      const category = classifyResponseAlertCategory(resp);
      if (!category) continue;

      const dedupKey = `${form.templateId}::${category}`;
      if (seenTemplateCategory.has(dedupKey)) continue;

      const extracted = extractStatusAndDetailsFromResponse(resp);
      if (extracted.status === 'unfilled') continue;

      seenTemplateCategory.add(dedupKey);
      const list = map.get(category) ?? [];
      list.push({
        sourceId: `form:${form.id}:${resp.fieldKey}`,
        sourceKind: 'template_form',
        sourceLabel,
        status: extracted.status,
        details: extracted.details,
        recordedAt: form.finalizedAt ?? form.updatedAt ?? form.attendedAt,
        authorName,
      });
      map.set(category, list);
    }
  }

  return map;
}

function buildContradictionSignature(
  category: ClinicalAlertCategory,
  sources: ClinicalAlertSourceContribution[]
): string {
  const parts = sources
    .map((s) => `${s.sourceKind}:${s.sourceId}:${s.status}:${s.recordedAt ?? ''}`)
    .sort();
  return `${category}|${parts.join('|')}`;
}

function deduplicateContributions(
  contributions: ClinicalAlertSourceContribution[]
): ClinicalAlertSourceContribution[] {
  const seen = new Set<string>();
  const result: ClinicalAlertSourceContribution[] = [];
  for (const item of contributions) {
    const sig = `${item.status}::${normalizeForComparison(item.details)}`;
    if (seen.has(sig)) continue;
    seen.add(sig);
    result.push(item);
  }
  return result;
}

/**
 * Builds the unified, deduplicated, provenance-aware clinical alerts view across:
 * 1. Dedicated PatientClinicalAlertsRecord
 * 2. Legacy MedicalHistory (Anamnese básica)
 * 3. Structured ClinicalFormRecords (specialty templates)
 *
 * Guarantees:
 * - Never treats missing / unanswered fields as absence of disease or clinical risk.
 * - Detects contradictions (e.g. "present" in one source vs "denied" in another)
 *   and flags them for explicit professional review without silently overwriting sources.
 * - Deduplicates identical warnings across sources to prevent alert clutter.
 * - Never generates automatic diagnoses, risk scores, or AI recommendations.
 */
export function buildUnifiedClinicalAlertsView(params: {
  patientId: EntityId;
  alertsRecord?: PatientClinicalAlertsRecord;
  legacyMedicalHistory?: MedicalHistory;
  formRecords?: ClinicalFormRecord[];
  professionals?: Pick<Professional, 'id' | 'name'>[];
}): UnifiedClinicalAlertItem[] {
  const {
    patientId,
    alertsRecord,
    legacyMedicalHistory,
    formRecords = [],
    professionals = [],
  } = params;
  const profMap = new Map(professionals.map((p) => [p.id, p.name]));

  const explicitEntryMap = new Map<ClinicalAlertCategory, PatientClinicalAlertEntry>();
  if (alertsRecord && alertsRecord.patientId === patientId) {
    alertsRecord.entries.forEach((e) => explicitEntryMap.set(e.category, e));
  }

  const templateSignalsByCategory = extractTemplateAlertSignals(
    patientId,
    formRecords,
    professionals
  );

  const resolutions =
    alertsRecord && alertsRecord.patientId === patientId
      ? alertsRecord.contradictionResolutions ?? []
      : [];

  return STANDARD_CLINICAL_ALERT_CATEGORIES.map((category): UnifiedClinicalAlertItem => {
    const rawSources: ClinicalAlertSourceContribution[] = [];

    // 1. Dedicated clinical alerts entry
    const explicit = explicitEntryMap.get(category);
    if (explicit && explicit.status !== 'unfilled') {
      rawSources.push({
        sourceId: `alerts:${alertsRecord!.id}:${category}`,
        sourceKind: 'alerts_record',
        sourceLabel: 'Alerta clínico dedicado',
        status: explicit.status,
        details: explicit.details.trim(),
        recordedAt: alertsRecord!.updatedAt,
        authorName: profMap.get(alertsRecord!.updatedByProfessionalId),
      });
    }

    // 2. Legacy MedicalHistory
    if (legacyMedicalHistory && legacyMedicalHistory.patientId === patientId) {
      let legacyField: MedicalHistory['allergies'] | undefined;
      if (category === 'allergies') legacyField = legacyMedicalHistory.allergies;
      if (category === 'medications') legacyField = legacyMedicalHistory.currentMedications;
      if (category === 'systemic_conditions') legacyField = legacyMedicalHistory.preexistingConditions;

      if (legacyField) {
        const mapped = mapLegacyFieldStatusToAlertStatus(legacyField.status);
        if (mapped !== 'unfilled') {
          const ver = legacyMedicalHistory.versionNumber ?? 1;
          rawSources.push({
            sourceId: `legacy:${legacyMedicalHistory.id}:${category}`,
            sourceKind: 'legacy_anamnesis',
            sourceLabel: `Anamnese básica (v${ver})`,
            status: mapped,
            details: legacyField.details.trim(),
            recordedAt: legacyMedicalHistory.updatedAt,
            authorName: profMap.get(legacyMedicalHistory.updatedByProfessionalId),
          });
        }
      }
    }

    // 3. Structured specialty template forms
    const formSignals = templateSignalsByCategory.get(category) ?? [];
    for (const sig of formSignals) {
      rawSources.push(sig);
    }

    if (rawSources.length === 0) {
      return {
        category,
        label: CLINICAL_ALERT_CATEGORY_LABELS[category],
        status: 'unfilled',
        statusLabel: CLINICAL_ALERT_STATUS_LABELS.unfilled,
        details: '',
        primarySource: 'unfilled',
        primarySourceLabel: 'Ainda não registrado',
        contributingSources: [],
        hasUnresolvedContradiction: false,
        contradictionSources: [],
        contradictionSignature: '',
      };
    }

    // Contradiction check: explicit disagreement between "present" and "denied" across sources
    const hasPresent = rawSources.some((s) => s.status === 'present');
    const hasDenied = rawSources.some((s) => s.status === 'denied');
    const hasRawContradiction = hasPresent && hasDenied;

    const contradictionSources = hasRawContradiction
      ? rawSources.filter((s) => s.status === 'present' || s.status === 'denied')
      : [];
    const contradictionSignature = hasRawContradiction
      ? buildContradictionSignature(category, contradictionSources)
      : '';

    const activeResolution = hasRawContradiction
      ? [...resolutions].reverse().find((r) => {
          if (r.category !== category) return false;
          if (r.sourceSignature === contradictionSignature) return true;
          // When resolution itself updated alerts_record at r.resolvedAt, compare signature excluding that resolution's own alerts_record entry
          const sourcesWithoutOwnResolutionAlert = contradictionSources.filter(
            (s) => !(s.sourceKind === 'alerts_record' && s.recordedAt === r.resolvedAt)
          );
          return (
            buildContradictionSignature(category, sourcesWithoutOwnResolutionAlert) ===
            r.sourceSignature
          );
        })
      : undefined;

    const hasUnresolvedContradiction = hasRawContradiction && !activeResolution;

    // Determine primary resolved display without silently hiding reported risks:
    // - If an explicit clinician resolution matches the current contradiction signature, use it.
    // - Else if there is an unresolved contradiction, surface 'present' details prominently with contradiction warning.
    // - Else prefer dedicated alerts_record -> most recent present -> most recent source.
    let primary: ClinicalAlertSourceContribution;
    let resolvedStatus: ClinicalAlertStatus;
    let resolvedDetails: string;
    let primarySource: ClinicalAlertSourceKind;
    let primarySourceLabel: string;
    let reviewDate: string | undefined;
    let reviewerName: string | undefined;

    if (activeResolution) {
      resolvedStatus = activeResolution.chosenStatus;
      resolvedDetails = activeResolution.chosenDetails;
      primarySource = 'alerts_record';
      primarySourceLabel = 'Revisão profissional de divergência';
      reviewDate = activeResolution.resolvedAt;
      reviewerName = activeResolution.resolvedByName;
    } else if (hasUnresolvedContradiction) {
      const presentSources = rawSources.filter((s) => s.status === 'present');
      primary = presentSources[0];
      resolvedStatus = 'present';
      resolvedDetails = deduplicateContributions(presentSources)
        .map((s) => s.details)
        .filter(Boolean)
        .join(' | ');
      primarySource = primary.sourceKind;
      primarySourceLabel = primary.sourceLabel;
      reviewDate = primary.recordedAt;
      reviewerName = primary.authorName;
    } else {
      const dedicated = rawSources.find((s) => s.sourceKind === 'alerts_record');
      const presentList = rawSources.filter((s) => s.status === 'present');
      primary = dedicated ?? presentList[0] ?? rawSources[0];
      resolvedStatus = primary.status;

      if (resolvedStatus === 'present') {
        const dedupedPresent = deduplicateContributions(presentList);
        resolvedDetails = dedupedPresent
          .map((s) => s.details)
          .filter(Boolean)
          .join(' · ');
      } else {
        resolvedDetails = primary.details;
      }

      primarySource = primary.sourceKind;
      primarySourceLabel = primary.sourceLabel;
      reviewDate = primary.recordedAt;
      reviewerName = primary.authorName;
    }

    return {
      category,
      label: CLINICAL_ALERT_CATEGORY_LABELS[category],
      status: resolvedStatus,
      statusLabel: CLINICAL_ALERT_STATUS_LABELS[resolvedStatus],
      details: resolvedDetails,
      primarySource,
      primarySourceLabel,
      reviewDate,
      reviewerName,
      contributingSources: deduplicateContributions(rawSources),
      hasUnresolvedContradiction,
      contradictionSources,
      contradictionSignature,
      activeResolution,
    };
  });
}
