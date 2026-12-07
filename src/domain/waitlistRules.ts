import { isValidIsoDate } from '@/src/lib/date';
import {
  AppointmentType,
  EntityId,
  WaitlistPriority,
  WaitlistShift,
  WaitlistStatus,
} from '@/src/types/models';

export interface WaitlistEntryInput {
  patientId: EntityId;
  preferredProfessionalId?: EntityId;
  preferredAppointmentType: AppointmentType;
  preferredShift: WaitlistShift;
  preferredDateStart?: string;
  preferredDateEnd?: string;
  priority: WaitlistPriority;
  status: WaitlistStatus;
  notes: string;
}

export function validateWaitlistEntryInput(
  input: WaitlistEntryInput
): Record<string, string> {
  const errors: Record<string, string> = {};

  if (!input.patientId) {
    errors.patientId = 'Selecione o paciente.';
  }

  if (input.preferredDateStart && !isValidIsoDate(input.preferredDateStart)) {
    errors.preferredDateStart = 'Data inicial de preferência inválida.';
  }

  if (input.preferredDateEnd && !isValidIsoDate(input.preferredDateEnd)) {
    errors.preferredDateEnd = 'Data final de preferência inválida.';
  }

  if (
    input.preferredDateStart &&
    input.preferredDateEnd &&
    isValidIsoDate(input.preferredDateStart) &&
    isValidIsoDate(input.preferredDateEnd) &&
    input.preferredDateEnd < input.preferredDateStart
  ) {
    errors.preferredDateEnd = 'A data final não pode ser anterior à data inicial.';
  }

  return errors;
}
