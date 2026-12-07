import { validateClinicalDateTime } from '@/src/domain/clinicalRecordRules';
import {
  CLINICAL_ALERT_CATEGORY_LABELS,
  CLINICAL_ALERT_STATUS_LABELS,
} from '@/src/lib/locale';
import {
  ClinicalAlertCategory,
  ClinicalAlertStatus,
  ClinicalFormRecord,
  ClinicalFormResponseItem,
  ClinicalNoteStatus,
  ClinicalTemplate,
  ClinicalTemplateCategory,
  ClinicalTemplateField,
  ClinicalTemplateSection,
  ClinicalTemplateTargetKind,
  EntityId,
  ImplantTraceabilityPrep,
  MedicalHistory,
  PatientClinicalAlertEntry,
  PatientClinicalAlertsRecord,
  Professional,
} from '@/src/types/models';

export interface ClinicalTemplateInput {
  code: string;
  name: string;
  category: ClinicalTemplateCategory;
  targetKind: ClinicalTemplateTargetKind;
  specialtyHint?: string;
  description?: string;
  active: boolean;
  sections: ClinicalTemplateSection[];
}

export interface ClinicalFormRecordInput {
  patientId: EntityId;
  professionalId: EntityId;
  appointmentId?: EntityId;
  attendedAt: string;
  templateId: EntityId;
  responses: ClinicalFormResponseItem[];
  generalNotes?: string;
  implantTraceabilityPrep?: ImplantTraceabilityPrep;
}

export function normalizeFieldKey(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
}

export function validateClinicalTemplateInput(
  input: ClinicalTemplateInput,
  existingTemplates: ClinicalTemplate[],
  editingTemplateId?: EntityId
): Record<string, string> {
  const errors: Record<string, string> = {};

  const code = input.code.trim().toUpperCase();
  if (!code) {
    errors.code = 'Informe o código identificador do modelo (ex.: ANAM-CUSTOM-01).';
  } else if (code.length < 3 || code.length > 32) {
    errors.code = 'O código do modelo deve ter entre 3 e 32 caracteres.';
  } else {
    const dupCode = existingTemplates.find(
      (t) => t.id !== editingTemplateId && t.code.trim().toUpperCase() === code
    );
    if (dupCode) {
      errors.code = `Já existe um modelo cadastrado com o código "${code}".`;
    }
  }

  if (!input.name.trim()) {
    errors.name = 'Informe o nome do modelo clínico.';
  }

  if (!input.sections || input.sections.length === 0) {
    errors.sections = 'O modelo deve conter ao menos uma seção.';
    return errors;
  }

  const seenKeys = new Set<string>();
  let totalFields = 0;

  input.sections.forEach((sec, sIdx) => {
    if (!sec.title.trim()) {
      errors[`section_${sIdx}`] = `Informe o título da seção ${sIdx + 1}.`;
    }
    if (!sec.fields || sec.fields.length === 0) {
      errors[`section_fields_${sIdx}`] = `A seção "${sec.title || sIdx + 1}" deve possuir ao menos um campo.`;
      return;
    }

    sec.fields.forEach((field, fIdx) => {
      totalFields += 1;
      if (!field.label.trim()) {
        errors[`field_label_${sIdx}_${fIdx}`] = `Informe o rótulo do campo ${fIdx + 1} na seção "${sec.title || sIdx + 1}".`;
      }
      const key = normalizeFieldKey(field.key || field.label);
      if (!key) {
        errors[`field_key_${sIdx}_${fIdx}`] = `Informe uma chave válida para o campo "${field.label || fIdx + 1}".`;
      } else if (seenKeys.has(key)) {
        errors[`field_key_${sIdx}_${fIdx}`] = `Chave de campo duplicada ("${key}") dentro do mesmo modelo.`;
      } else {
        seenKeys.add(key);
      }

      if (field.type === 'single_select' || field.type === 'multi_select') {
        const validOpts = (field.options ?? []).map((o) => o.trim()).filter(Boolean);
        if (validOpts.length === 0) {
          errors[`field_options_${sIdx}_${fIdx}`] = `O campo "${field.label || key}" exige ao menos uma opção de escolha.`;
        }
      }
    });
  });

  if (totalFields === 0 && !errors.sections) {
    errors.sections = 'Adicione ao menos um campo ao modelo clínico.';
  }

  return errors;
}

export function isClinicalTemplateReferenced(
  templateId: EntityId,
  records: ClinicalFormRecord[]
): { referenced: boolean; count: number } {
  const count = records.filter((r) => r.templateId === templateId).length;
  return { referenced: count > 0, count };
}

export function isResponseValueFilled(
  field: Pick<ClinicalTemplateField, 'type'>,
  item?: ClinicalFormResponseItem
): boolean {
  if (!item) return false;
  const val = item.value;
  if (val === null || val === undefined) return false;

  switch (field.type) {
    case 'short_text':
    case 'long_text':
    case 'observations':
    case 'date':
    case 'single_select':
      return typeof val === 'string' && val.trim().length > 0;
    case 'number':
      return typeof val === 'number' ? Number.isFinite(val) : typeof val === 'string' && val.trim() !== '' && Number.isFinite(Number(val));
    case 'yes_no':
      return typeof val === 'boolean';
    case 'yes_no_unknown':
      return val === 'yes' || val === 'no' || val === 'unknown';
    case 'multi_select':
      return Array.isArray(val) && val.length > 0;
    default:
      return false;
  }
}

export function validateClinicalFormRecordInput(
  input: ClinicalFormRecordInput,
  template: ClinicalTemplate | undefined,
  finalize: boolean
): Record<string, string> {
  const errors: Record<string, string> = {};

  if (!input.patientId) {
    errors.patientId = 'Selecione o paciente.';
  }
  if (!input.professionalId) {
    errors.professionalId = 'Selecione o profissional responsável.';
  }
  const dtCheck = validateClinicalDateTime(input.attendedAt);
  if (!dtCheck.valid && dtCheck.error) {
    errors.attendedAt = dtCheck.error;
  }
  if (!input.templateId || !template) {
    errors.templateId = 'Selecione um modelo clínico válido.';
    return errors;
  }

  if (finalize) {
    const responseMap = new Map(input.responses.map((r) => [r.fieldKey, r]));
    template.sections.forEach((sec) => {
      sec.fields.forEach((field) => {
        if (!field.required) return;
        const resp = responseMap.get(field.key);
        if (!isResponseValueFilled(field, resp)) {
          errors[`resp_${field.key}`] = `O campo obrigatório "${field.label}" (${sec.title}) deve ser preenchido antes da finalização.`;
        }
      });
    });
  }

  return errors;
}

export function canEditClinicalFormRecord(record: Pick<ClinicalFormRecord, 'status'>): boolean {
  return record.status === 'draft';
}

export function buildInitialResponsesForTemplate(
  template: ClinicalTemplate
): ClinicalFormResponseItem[] {
  const items: ClinicalFormResponseItem[] = [];
  const sortedSections = [...template.sections].sort((a, b) => a.order - b.order);
  sortedSections.forEach((sec) => {
    const sortedFields = [...sec.fields].sort((a, b) => a.order - b.order);
    sortedFields.forEach((field) => {
      items.push({
        fieldId: field.id,
        fieldKey: field.key,
        fieldLabelSnapshot: field.label,
        fieldTypeSnapshot: field.type,
        sectionTitleSnapshot: sec.title,
        value: field.type === 'multi_select' ? [] : null,
        details: '',
      });
    });
  });
  return items;
}

export function resolveDefaultTemplateForProfessional(
  professional: Pick<Professional, 'category' | 'specialty'> | undefined,
  templates: ClinicalTemplate[],
  preferredTargetKind?: ClinicalTemplateTargetKind
): ClinicalTemplate | undefined {
  const activeTemplates = templates.filter((t) => t.active);
  const pool =
    preferredTargetKind
      ? activeTemplates.filter((t) => t.targetKind === preferredTargetKind)
      : activeTemplates;
  const searchPool = pool.length > 0 ? pool : activeTemplates;
  if (searchPool.length === 0) return templates[0];

  if (!professional) return searchPool[0];

  const text = `${professional.category} ${professional.specialty}`.toLowerCase();

  let targetCategory: ClinicalTemplateCategory = 'geral';
  if (text.includes('bucomaxilo') || text.includes('buco-maxilo')) {
    targetCategory = 'bucomaxilofacial';
  } else if (text.includes('implant')) {
    targetCategory = 'implantodontia';
  } else if (
    text.includes('dtm') ||
    text.includes('orofacial') ||
    text.includes('temporomandibular')
  ) {
    targetCategory = 'dtm';
  } else if (text.includes('pediatr')) {
    targetCategory = 'pediatria';
  } else if (text.includes('dentist') || text.includes('odonto') || text.includes('cirurgia oral')) {
    targetCategory = 'odontologia';
  } else if (text.includes('médic') || text.includes('medic')) {
    targetCategory = 'medica';
  }

  return (
    searchPool.find((t) => t.category === targetCategory) ??
    searchPool.find((t) => t.category === 'geral') ??
    searchPool[0]
  );
}

export const STANDARD_CLINICAL_ALERT_CATEGORIES: ClinicalAlertCategory[] = [
  'allergies',
  'medications',
  'systemic_conditions',
  'anticoagulants',
  'special_needs',
  'other',
];

export interface ResolvedClinicalAlertSummaryItem {
  category: ClinicalAlertCategory;
  label: string;
  status: ClinicalAlertStatus;
  statusLabel: string;
  details: string;
  source: 'alerts_record' | 'legacy_anamnesis' | 'unfilled';
}

export function computePatientClinicalAlertsSummary(
  patientId: EntityId,
  alertsRecord: PatientClinicalAlertsRecord | undefined,
  legacyMedicalHistory: MedicalHistory | undefined
): ResolvedClinicalAlertSummaryItem[] {
  const entryMap = new Map<ClinicalAlertCategory, PatientClinicalAlertEntry>();
  if (alertsRecord && alertsRecord.patientId === patientId) {
    alertsRecord.entries.forEach((e) => entryMap.set(e.category, e));
  }

  const mapLegacyStatus = (
    status: MedicalHistory['allergies']['status']
  ): ClinicalAlertStatus => {
    if (status === 'informed') return 'present';
    if (status === 'denied') return 'denied';
    if (status === 'unknown') return 'unknown';
    return 'unfilled';
  };

  return STANDARD_CLINICAL_ALERT_CATEGORIES.map((category) => {
    const explicit = entryMap.get(category);
    if (explicit && explicit.status !== 'unfilled') {
      return {
        category,
        label: CLINICAL_ALERT_CATEGORY_LABELS[category],
        status: explicit.status,
        statusLabel: CLINICAL_ALERT_STATUS_LABELS[explicit.status],
        details: explicit.details,
        source: 'alerts_record',
      };
    }

    // Fallback read from legacy MedicalHistory only when explicit alerts entry isn't set
    if (legacyMedicalHistory && legacyMedicalHistory.patientId === patientId) {
      if (category === 'allergies') {
        const mapped = mapLegacyStatus(legacyMedicalHistory.allergies.status);
        return {
          category,
          label: CLINICAL_ALERT_CATEGORY_LABELS[category],
          status: mapped,
          statusLabel: CLINICAL_ALERT_STATUS_LABELS[mapped],
          details: legacyMedicalHistory.allergies.details,
          source: 'legacy_anamnesis',
        };
      }
      if (category === 'medications') {
        const mapped = mapLegacyStatus(legacyMedicalHistory.currentMedications.status);
        return {
          category,
          label: CLINICAL_ALERT_CATEGORY_LABELS[category],
          status: mapped,
          statusLabel: CLINICAL_ALERT_STATUS_LABELS[mapped],
          details: legacyMedicalHistory.currentMedications.details,
          source: 'legacy_anamnesis',
        };
      }
      if (category === 'systemic_conditions') {
        const mapped = mapLegacyStatus(legacyMedicalHistory.preexistingConditions.status);
        return {
          category,
          label: CLINICAL_ALERT_CATEGORY_LABELS[category],
          status: mapped,
          statusLabel: CLINICAL_ALERT_STATUS_LABELS[mapped],
          details: legacyMedicalHistory.preexistingConditions.details,
          source: 'legacy_anamnesis',
        };
      }
    }

    return {
      category,
      label: CLINICAL_ALERT_CATEGORY_LABELS[category],
      status: 'unfilled',
      statusLabel: CLINICAL_ALERT_STATUS_LABELS.unfilled,
      details: '',
      source: 'unfilled',
    };
  });
}

export function formatClinicalResponseValue(item: ClinicalFormResponseItem): string {
  const val = item.value;
  if (val === null || val === undefined || val === '') {
    return 'Não preenchido';
  }
  if (item.fieldTypeSnapshot === 'yes_no') {
    return val === true ? 'Sim' : 'Não';
  }
  if (item.fieldTypeSnapshot === 'yes_no_unknown') {
    if (val === 'yes') return 'Sim';
    if (val === 'no') return 'Não';
    return 'Desconhecido';
  }
  if (Array.isArray(val)) {
    return val.length > 0 ? val.join(', ') : 'Nenhuma opção selecionada';
  }
  return String(val);
}

export function getFormRecordStatusLabel(status: ClinicalNoteStatus): string {
  return status === 'finalized' ? 'Finalizado (Demonstrativo)' : 'Rascunho';
}
