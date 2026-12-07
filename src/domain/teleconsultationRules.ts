// ============================================================================
// CLINORBE — REGRAS DE TELECONSULTA BÁSICA (I015 — v0.12.29)
// ============================================================================
// Escopo estrito de teleconsulta básica (sem vídeo embarcado, gravação,
// transcrição, APIs externas, disparo automático ou afirmação de conformidade).

import { classifyPatientAge } from '@/src/domain/patientValidation';
import { formatIsoDatePtBr } from '@/src/lib/date';
import type {
  Appointment,
  AppointmentModality,
  Patient,
  Professional,
  TeleconsultationDetails,
} from '@/src/types/models';

export const TELECONSULTATION_URL_MAX_LENGTH = 500;

export const TELECONSULTATION_SCOPE_DISCLAIMER =
  'Teleconsulta básica: o Clinorbe registra o link HTTPS externo informado manualmente, sem infraestrutura própria de vídeo, gravação, transcrição ou envio automático de mensagens. A adequação clínica, ética e regulatória é de responsabilidade exclusiva do profissional assistente.';

export const TELECONSULTATION_LINK_OPEN_NOTICE =
  'Abrir o link externo não altera o status do agendamento nem registra comparecimento automaticamente.';

export interface TeleconsultationInput {
  meetingUrl?: string;
  platformLabel?: string;
  patientConsentRecorded?: boolean;
  patientConsentRecordedAt?: string;
  patientConsentNotes?: string;
  guardianParticipation?: boolean;
  guardianName?: string;
  guardianRelationship?: string;
  notes?: string;
}

export interface TeleconsultationUrlValidationResult {
  valid: boolean;
  normalizedUrl?: string;
  error?: string;
}

export interface TeleconsultationValidationResult {
  errors: Record<string, string>;
  normalizedModality: AppointmentModality;
  normalizedDetails?: TeleconsultationDetails;
  requiresGuardianAttention: boolean;
}

export function resolveAppointmentModality(input: {
  modality?: AppointmentModality;
  type?: string;
  teleconsultation?: { meetingUrl?: string } | null;
}): AppointmentModality {
  if (input.modality === 'teleconsulta') return 'teleconsulta';
  if (input.modality === 'presencial') return 'presencial';
  if (input.type === 'teleconsulta') return 'teleconsulta';
  if (input.teleconsultation?.meetingUrl?.trim()) return 'teleconsulta';
  return 'presencial';
}

export function isTeleconsultationAppointment(
  appt?: Pick<Appointment, 'modality' | 'type' | 'teleconsultation'> | null
): boolean {
  if (!appt) return false;
  return resolveAppointmentModality(appt) === 'teleconsulta';
}

/**
 * Valida estritamente URLs HTTPS para teleconsulta externa manual:
 * - Aceita apenas protocolo `https:`
 * - Rejeita `http:`, `javascript:`, `data:`, `file:`, credenciais embutidas,
 *   caracteres de controle/espaços internos, hosts inválidos ou URL acima do limite.
 */
export function validateTeleconsultationUrl(rawUrl: unknown): TeleconsultationUrlValidationResult {
  if (typeof rawUrl !== 'string') {
    return { valid: false, error: 'Informe o link HTTPS da reunião para a teleconsulta.' };
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, error: 'Informe o link HTTPS da reunião para a teleconsulta.' };
  }
  if (trimmed.length > TELECONSULTATION_URL_MAX_LENGTH) {
    return {
      valid: false,
      error: `O link da teleconsulta deve ter no máximo ${TELECONSULTATION_URL_MAX_LENGTH} caracteres.`,
    };
  }
  // Reject control characters or internal whitespace
  if (/[\s\u0000-\u001f\u007f]/.test(trimmed)) {
    return {
      valid: false,
      error: 'O link da teleconsulta não pode conter espaços ou caracteres inválidos.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      error: 'Informe uma URL HTTPS válida (ex.: https://meet.exemplo.com/sala).',
    };
  }

  if (parsed.protocol !== 'https:') {
    return {
      valid: false,
      error: 'Por segurança, o link da teleconsulta deve utilizar obrigatoriamente o protocolo HTTPS.',
    };
  }

  if (parsed.username || parsed.password) {
    return {
      valid: false,
      error: 'O link da teleconsulta não pode conter usuário ou senha incorporados na URL.',
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (!host || !host.includes('.') || host.startsWith('.') || host.endsWith('.')) {
    return {
      valid: false,
      error: 'Informe um domínio válido no link HTTPS da teleconsulta.',
    };
  }

  return {
    valid: true,
    normalizedUrl: parsed.toString(),
  };
}

/**
 * Retorna uma URL segura apenas se passar integralmente pela validação HTTPS estrita.
 */
export function isSafeExternalHttpsHref(rawUrl?: string | null): string | null {
  if (!rawUrl) return null;
  const check = validateTeleconsultationUrl(rawUrl);
  return check.valid && check.normalizedUrl ? check.normalizedUrl : null;
}

export function validateTeleconsultationInput(params: {
  modality?: AppointmentModality;
  appointmentType?: string;
  teleconsultation?: TeleconsultationInput;
  patient?: Pick<Patient, 'birthDate' | 'guardianName' | 'contactsGuardians'> | null;
  nowIso?: string;
}): TeleconsultationValidationResult {
  const normalizedModality = resolveAppointmentModality({
    modality: params.modality,
    type: params.appointmentType,
    teleconsultation: params.teleconsultation,
  });

  if (normalizedModality !== 'teleconsulta') {
    return {
      errors: {},
      normalizedModality: 'presencial',
      normalizedDetails: undefined,
      requiresGuardianAttention: false,
    };
  }

  const errors: Record<string, string> = {};
  const details = params.teleconsultation;

  const urlResult = validateTeleconsultationUrl(details?.meetingUrl);
  if (!urlResult.valid) {
    errors.teleconsultationUrl =
      urlResult.error ?? 'Informe uma URL HTTPS válida para a teleconsulta.';
  }

  const ageStatus = params.patient ? classifyPatientAge(params.patient.birthDate).status : 'unknown';
  const isKnownMinor = ageStatus === 'known_minor';
  const guardianParticipation = Boolean(details?.guardianParticipation);
  const guardianName = details?.guardianName?.trim() || '';
  const guardianRelationship = details?.guardianRelationship?.trim() || '';

  if (guardianParticipation && !guardianName) {
    errors.teleconsultationGuardianName =
      'Informe o nome do responsável participante na teleconsulta.';
  }

  const requiresGuardianAttention =
    isKnownMinor && !guardianParticipation;

  const patientConsentRecorded = Boolean(details?.patientConsentRecorded);
  const nowIso = params.nowIso ?? new Date().toISOString();
  const patientConsentRecordedAt = patientConsentRecorded
    ? details?.patientConsentRecordedAt?.trim() || nowIso
    : undefined;

  const normalizedDetails: TeleconsultationDetails = {
    meetingUrl: urlResult.normalizedUrl ?? (details?.meetingUrl?.trim() || ''),
    platformLabel: details?.platformLabel?.trim() || undefined,
    patientConsentRecorded,
    patientConsentRecordedAt,
    patientConsentNotes: details?.patientConsentNotes?.trim() || undefined,
    guardianParticipation,
    guardianName: guardianParticipation ? guardianName || undefined : undefined,
    guardianRelationship: guardianParticipation ? guardianRelationship || undefined : undefined,
    notes: details?.notes?.trim() || undefined,
  };

  return {
    errors,
    normalizedModality: 'teleconsulta',
    normalizedDetails,
    requiresGuardianAttention,
  };
}

/**
 * Monta o texto plano pronto para cópia manual dos detalhes da teleconsulta.
 * Jamais envia mensagens automaticamente.
 */
export function buildTeleconsultationCopyText(params: {
  appointment: Pick<
    Appointment,
    'date' | 'startTime' | 'endTime' | 'modality' | 'type' | 'teleconsultation'
  >;
  patientName?: string;
  professionalName?: string;
  clinicName?: string;
}): string {
  const { appointment, patientName, professionalName, clinicName } = params;
  const safeUrl = isSafeExternalHttpsHref(appointment.teleconsultation?.meetingUrl);
  const lines: string[] = [
    `Teleconsulta${clinicName ? ` — ${clinicName}` : ''}`,
    `Paciente: ${patientName || 'Não informado'}`,
    `Profissional responsável: ${professionalName || 'Não informado'}`,
    `Data: ${formatIsoDatePtBr(appointment.date)}`,
    `Horário: ${appointment.startTime} às ${appointment.endTime}`,
    `Link de acesso (HTTPS): ${safeUrl ?? 'Link indisponível ou inválido'}`,
  ];

  if (appointment.teleconsultation?.platformLabel) {
    lines.push(`Plataforma informada: ${appointment.teleconsultation.platformLabel}`);
  }
  if (appointment.teleconsultation?.guardianParticipation && appointment.teleconsultation.guardianName) {
    const rel = appointment.teleconsultation.guardianRelationship
      ? ` (${appointment.teleconsultation.guardianRelationship})`
      : '';
    lines.push(`Responsável participante: ${appointment.teleconsultation.guardianName}${rel}`);
  }
  lines.push(
    `Consentimento para teleconsulta: ${
      appointment.teleconsultation?.patientConsentRecorded
        ? 'Registrado no agendamento'
        : 'Pendente de registro'
    }`
  );
  if (appointment.teleconsultation?.notes) {
    lines.push(`Orientações: ${appointment.teleconsultation.notes}`);
  }
  lines.push('Aviso: compartilhe manualmente com o paciente. O acesso ao link não confirma comparecimento automaticamente.');

  return lines.join('\n');
}
