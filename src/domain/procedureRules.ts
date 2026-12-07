import {
  Appointment,
  EntityId,
  ProcedureCatalogItem,
  ProcedureClassification,
  TreatmentPlan,
} from '@/src/types/models';

export interface ProcedureCatalogItemInput {
  code?: string;
  name: string;
  category: string;
  specialty: string;
  classification: ProcedureClassification;
  defaultDurationMinutes: number;
  description?: string;
  observations?: string;
  active: boolean;
  financialPrep?: {
    referenceNote?: string;
    eligibleForInsuranceFuture?: boolean;
  };
}

const VALID_CLASSIFICATIONS = new Set<ProcedureClassification>([
  'consulta',
  'procedimento',
  'cirurgia',
]);

export function validateProcedureInput(
  input: ProcedureCatalogItemInput,
  existingProcedures: ProcedureCatalogItem[],
  editingId?: EntityId,
  organizationId?: EntityId,
  clinicId?: EntityId
): Record<string, string> {
  const errors: Record<string, string> = {};

  if (!input.name.trim()) {
    errors.name = 'Informe o nome do procedimento.';
  }
  if (!input.category.trim()) {
    errors.category = 'Informe a categoria do procedimento.';
  }
  if (!input.specialty.trim()) {
    errors.specialty = 'Informe a especialidade relacionada.';
  }
  if (!VALID_CLASSIFICATIONS.has(input.classification)) {
    errors.classification = 'Selecione uma classificação válida.';
  }

  const dur = Number(input.defaultDurationMinutes);
  if (!Number.isFinite(dur) || !Number.isInteger(dur) || dur < 5 || dur > 480) {
    errors.defaultDurationMinutes =
      'Informe uma duração padrão inteira entre 5 e 480 minutos.';
  }

  const normalizedCode = (input.code ?? '').trim().toLowerCase();
  if (normalizedCode) {
    const duplicateCode = existingProcedures.find((p) => {
      if (editingId && p.id === editingId) return false;
      if (organizationId && p.organizationId !== organizationId) return false;
      if (clinicId && p.clinicId !== clinicId) return false;
      return (p.code ?? '').trim().toLowerCase() === normalizedCode;
    });
    if (duplicateCode) {
      errors.code = `O código "${input.code?.trim()}" já está em uso no catálogo (${duplicateCode.name}).`;
    }
  }

  return errors;
}

export function isProcedureReferenced(
  procedureId: EntityId,
  appointments: Appointment[],
  treatmentPlans: TreatmentPlan[] = []
): { referenced: boolean; appointmentCount: number; treatmentStageCount: number } {
  const appointmentCount = appointments.filter((a) => a.procedureId === procedureId).length;
  const treatmentStageCount = treatmentPlans.reduce(
    (sum, plan) => sum + plan.stages.filter((s) => s.procedureId === procedureId).length,
    0
  );
  return {
    referenced: appointmentCount > 0 || treatmentStageCount > 0,
    appointmentCount,
    treatmentStageCount,
  };
}
