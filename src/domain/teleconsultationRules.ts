// ============================================================================
// CLINORBE — REGRAS DE TELECONSULTA BÁSICA E SEGURANÇA DE URL (I015 / EST-001)
// ============================================================================
// Escopo estrito de teleconsulta básica (sem vídeo embarcado, gravação,
// transcrição, APIs externas, disparo automático ou afirmação de conformidade).

import { classifyPatientAge } from '@/src/domain/patientValidation';
import { formatIsoDatePtBr } from '@/src/lib/date';
import type {
  Appointment,
  AppointmentModality,
  AppointmentStatus,
  Patient,
  TeleconsultationDetails,
} from '@/src/types/models';

export const TELECONSULTATION_URL_MAX_LENGTH = 500;

export const TELECONSULTATION_SCOPE_DISCLAIMER =
  'Teleconsulta básica: o Clinorbe registra o link HTTPS externo informado manualmente, sem infraestrutura própria de vídeo, gravação, transcrição ou envio automático de mensagens. A adequação clínica, ética e regulatória é de responsabilidade exclusiva do profissional assistente.';

export const TELECONSULTATION_LINK_OPEN_NOTICE =
  'Abrir o link externo não altera o status do agendamento nem registra comparecimento automaticamente.';

export const TELECONSULTATION_HTTPS_TRUST_NOTICE =
  'Atenção: o protocolo HTTPS protege a comunicação em trânsito, mas não garante por si só a autenticidade ou confiabilidade do domínio de destino. Confira sempre o domínio real exibido antes de abrir ou compartilhar o link.';

export const ACTIVE_TELECONSULTATION_STATUSES: ReadonlySet<AppointmentStatus> = new Set([
  'agendado',
  'confirmado',
  'em_atendimento',
]);

export const HISTORICAL_OR_TERMINAL_APPOINTMENT_STATUSES: ReadonlySet<AppointmentStatus> = new Set([
  'concluido',
  'cancelado',
  'nao_compareceu',
]);

export const INCOMPATIBLE_TELECONSULTATION_APPOINTMENT_TYPES: ReadonlySet<string> = new Set([
  'cirurgia',
]);

const BLOCKED_EXACT_HOSTS: ReadonlySet<string> = new Set([
  'localhost',
  'localdomain',
  'broadcasthost',
  'metadata',
  'metadata.google.internal',
  'instance-data',
  'wpad',
]);

const BLOCKED_LOCAL_HOST_SUFFIXES: readonly string[] = [
  '.localhost',
  '.local',
  '.localdomain',
  '.internal',
  '.lan',
  '.home',
  '.home.arpa',
  '.corp',
  '.intranet',
  '.invalid',
  '.arpa',
];

const IPV4_DECIMAL_REGEX = /^\d{1,3}(\.\d{1,3}){3}$/;
const NUMERIC_OR_OBFUSCATED_IP_HOST_REGEX =
  /^(?:0x[0-9a-f]+|0[0-7]+|\d+)(?:\.(?:0x[0-9a-f]+|0[0-7]+|\d+))*$/i;
const DNS_LABEL_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const ALPHA_TLD_REGEX = /^[a-z]{2,63}$/;
const INVISIBLE_OR_BIDI_REGEX = /[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/;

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
  hostname?: string;
  error?: string;
}

export interface InspectedTeleconsultationUrl {
  url: string;
  hostname: string;
}

export interface TeleconsultationValidationResult {
  errors: Record<string, string>;
  normalizedModality: AppointmentModality;
  normalizedDetails?: TeleconsultationDetails;
  requiresGuardianAttention: boolean;
}

export function isActiveTeleconsultationStatus(status?: AppointmentStatus | string): boolean {
  if (!status) return true;
  return ACTIVE_TELECONSULTATION_STATUSES.has(status as AppointmentStatus);
}

export function hasTeleconsultationMetadata(
  teleconsultation?: TeleconsultationInput | null
): boolean {
  if (!teleconsultation || typeof teleconsultation !== 'object') return false;
  return Boolean(
    teleconsultation.meetingUrl?.trim() ||
      teleconsultation.platformLabel?.trim() ||
      teleconsultation.patientConsentRecorded ||
      teleconsultation.patientConsentRecordedAt?.trim() ||
      teleconsultation.patientConsentNotes?.trim() ||
      teleconsultation.guardianParticipation ||
      teleconsultation.guardianName?.trim() ||
      teleconsultation.guardianRelationship?.trim() ||
      teleconsultation.notes?.trim()
  );
}

export function resolveAppointmentModality(input: {
  modality?: AppointmentModality;
  type?: string;
  teleconsultation?: TeleconsultationInput | null;
}): AppointmentModality {
  if (input.modality === 'teleconsulta') return 'teleconsulta';
  if (input.modality === 'presencial') return 'presencial';
  if (input.type === 'teleconsulta') return 'teleconsulta';
  if (hasTeleconsultationMetadata(input.teleconsultation)) return 'teleconsulta';
  return 'presencial';
}

export function isTeleconsultationAppointment(
  appt?: Pick<Appointment, 'modality' | 'type' | 'teleconsultation'> | null
): boolean {
  if (!appt) return false;
  return resolveAppointmentModality(appt) === 'teleconsulta';
}

/**
 * Valida estritamente URLs HTTPS externas para teleconsulta manual (HT-TEC-CZ-002):
 * - Aceita exclusivamente protocolo `https://` com domínio público externo válido.
 * - Rejeita URLs malformadas, protocolos inseguros (`http:`, `javascript:`, `data:`, `file:`, etc.),
 *   credenciais embutidas (`user:pass@`, `@`), endereços IP literais (IPv4, IPv6, inteiro/octal/hex),
 *   hosts locais/internos (`localhost`, `.local`, `.internal`, `.lan`, `.home.arpa`, etc.) e
 *   representações ambíguas (barras invertidas `\`, codificação `%` no host, ponto final,
 *   caracteres invisíveis/bidi, homógrafos não-ASCII ou Punycode `xn--`).
 * - Jamais realiza requisições de rede, prefetch ou abertura automática.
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
  if (/[\s\u0000-\u001f\u007f-\u009f]/.test(trimmed) || INVISIBLE_OR_BIDI_REGEX.test(trimmed)) {
    return {
      valid: false,
      error: 'O link da teleconsulta não pode conter espaços ou caracteres inválidos.',
    };
  }
  if (trimmed.includes('\\')) {
    return {
      valid: false,
      error:
        'O link da teleconsulta contém representação ambígua (barra invertida) e foi rejeitado por segurança.',
    };
  }

  // Requer prefixo explícito `https://` seguido de autoridade (rejeita `https:host`, `https:///host`, `//host`)
  const schemeMatch = /^([a-z][a-z0-9+.-]*):/i.exec(trimmed);
  if (!schemeMatch) {
    return {
      valid: false,
      error: 'Informe uma URL HTTPS válida (ex.: https://meet.exemplo.com/sala).',
    };
  }
  if (schemeMatch[1].toLowerCase() !== 'https') {
    return {
      valid: false,
      error: 'Por segurança, o link da teleconsulta deve utilizar obrigatoriamente o protocolo HTTPS.',
    };
  }
  if (!/^https:\/\/[^/?#]/i.test(trimmed)) {
    return {
      valid: false,
      error:
        'Formato de URL HTTPS inválido ou ambíguo. Utilize o padrão https://dominio.exemplo/sala.',
    };
  }

  const afterScheme = trimmed.slice('https://'.length);
  const rawAuthority = afterScheme.split(/[/?#]/, 1)[0] ?? '';
  if (!rawAuthority) {
    return {
      valid: false,
      error: 'Informe um domínio externo válido no link HTTPS da teleconsulta.',
    };
  }
  if (rawAuthority.includes('@')) {
    return {
      valid: false,
      error: 'O link da teleconsulta não pode conter usuário, senha ou "@" incorporados na autoridade da URL.',
    };
  }
  if (rawAuthority.includes('%')) {
    return {
      valid: false,
      error: 'O domínio do link da teleconsulta não pode conter codificação percentual ambígua.',
    };
  }
  if (/[^\x21-\x7e]/.test(rawAuthority)) {
    return {
      valid: false,
      error:
        'O domínio do link da teleconsulta deve utilizar apenas caracteres ASCII padrão (sem caracteres ambíguos ou homógrafos).',
    };
  }
  if (rawAuthority.includes('[') || rawAuthority.includes(']')) {
    return {
      valid: false,
      error: 'Endereços IP literais (IPv6) não são permitidos em links de teleconsulta.',
    };
  }

  const authorityParts = rawAuthority.split(':');
  if (authorityParts.length > 2) {
    return {
      valid: false,
      error: 'Autoridade da URL inválida ou endereço IP literal não permitido.',
    };
  }
  const rawHost = authorityParts[0] ?? '';
  const rawPort = authorityParts[1];
  if (rawPort !== undefined) {
    if (!/^\d{1,5}$/.test(rawPort)) {
      return {
        valid: false,
        error: 'Porta informada na URL da teleconsulta é inválida.',
      };
    }
    const portNum = Number(rawPort);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      return {
        valid: false,
        error: 'Porta informada na URL da teleconsulta está fora do intervalo válido.',
      };
    }
  }

  if (!rawHost || rawHost.startsWith('.') || rawHost.endsWith('.') || rawHost.includes('..')) {
    return {
      valid: false,
      error: 'Informe um domínio externo válido sem pontos iniciais, finais ou duplicados.',
    };
  }

  if (NUMERIC_OR_OBFUSCATED_IP_HOST_REGEX.test(rawHost)) {
    return {
      valid: false,
      error: 'Endereços IP literais ou representações numéricas de host não são permitidos.',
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

  const hostname = parsed.hostname.toLowerCase();
  if (hostname !== rawHost.toLowerCase()) {
    return {
      valid: false,
      error: 'O link informado possui representação de domínio ambígua e foi rejeitado por segurança.',
    };
  }

  if (!hostname || hostname.length > 253) {
    return {
      valid: false,
      error: 'Informe um domínio válido no link HTTPS da teleconsulta.',
    };
  }

  if (hostname.startsWith('[') || hostname.includes(':') || IPV4_DECIMAL_REGEX.test(hostname)) {
    return {
      valid: false,
      error: 'Endereços IP literais não são permitidos em links de teleconsulta.',
    };
  }

  if (
    BLOCKED_EXACT_HOSTS.has(hostname) ||
    BLOCKED_LOCAL_HOST_SUFFIXES.some((suffix) => hostname.endsWith(suffix))
  ) {
    return {
      valid: false,
      error: 'Hosts locais ou internos não são permitidos em links de teleconsulta.',
    };
  }

  const labels = hostname.split('.');
  if (labels.length < 2) {
    return {
      valid: false,
      error: 'Informe um domínio externo completo (ex.: https://meet.exemplo.com/sala).',
    };
  }

  for (const label of labels) {
    if (!DNS_LABEL_REGEX.test(label)) {
      return {
        valid: false,
        error: 'Informe um domínio externo válido no link HTTPS da teleconsulta.',
      };
    }
    if (label.startsWith('xn--')) {
      return {
        valid: false,
        error:
          'Domínios codificados em Punycode (xn--) não são aceitos por risco de ambiguidade visual.',
      };
    }
  }

  const tld = labels[labels.length - 1];
  if (!ALPHA_TLD_REGEX.test(tld)) {
    return {
      valid: false,
      error: 'Informe um domínio externo válido com extensão (TLD) alfabética.',
    };
  }

  return {
    valid: true,
    normalizedUrl: parsed.toString(),
    hostname,
  };
}

/**
 * Inspeciona e retorna URL normalizada + hostname real somente se passar integralmente
 * pela validação HTTPS estrita (nunca efetua requisições de rede).
 */
export function inspectSafeTeleconsultationUrl(
  rawUrl?: string | null
): InspectedTeleconsultationUrl | null {
  if (!rawUrl) return null;
  const check = validateTeleconsultationUrl(rawUrl);
  if (!check.valid || !check.normalizedUrl || !check.hostname) return null;
  return {
    url: check.normalizedUrl,
    hostname: check.hostname,
  };
}

/**
 * Retorna uma URL segura apenas se passar integralmente pela validação HTTPS estrita.
 */
export function isSafeExternalHttpsHref(rawUrl?: string | null): string | null {
  return inspectSafeTeleconsultationUrl(rawUrl)?.url ?? null;
}

export function validateTeleconsultationInput(params: {
  modality?: AppointmentModality;
  appointmentType?: string;
  appointmentStatus?: AppointmentStatus;
  teleconsultation?: TeleconsultationInput | null;
  patient?: Pick<Patient, 'birthDate' | 'guardianName' | 'contactsGuardians'> | null;
  nowIso?: string;
  /** True apenas ao preservar registros históricos/cancelados preexistentes sem metadados legados. */
  isHistoricalLegacy?: boolean;
}): TeleconsultationValidationResult {
  const errors: Record<string, string> = {};
  const details = params.teleconsultation ?? undefined;
  const hasMetadata = hasTeleconsultationMetadata(details);

  // 1. Validação de consistência entre tipo, modalidade e metadados (HT-TEC-CZ-001)
  if (
    params.modality !== undefined &&
    params.modality !== 'presencial' &&
    params.modality !== 'teleconsulta'
  ) {
    errors.modality = 'Modalidade de atendimento inválida. Selecione Presencial ou Teleconsulta.';
  }

  if (params.appointmentType === 'teleconsulta' && params.modality === 'presencial') {
    errors.modality =
      'Inconsistência: agendamentos do tipo "Teleconsulta" exigem a modalidade "Teleconsulta" e não podem ser salvos como presenciais.';
  }

  if (
    params.appointmentType &&
    INCOMPATIBLE_TELECONSULTATION_APPOINTMENT_TYPES.has(params.appointmentType) &&
    (params.modality === 'teleconsulta' || hasMetadata)
  ) {
    errors.modality =
      'Inconsistência: atendimentos do tipo "Cirurgia" são presenciais e não podem ser registrados como teleconsulta.';
  }

  if (params.modality === 'presencial' && hasMetadata) {
    errors.modality =
      'Inconsistência: atendimentos presenciais não podem conter link ou metadados de teleconsulta.';
  }

  const normalizedModality = resolveAppointmentModality({
    modality: params.modality,
    type: params.appointmentType,
    teleconsultation: details,
  });

  if (normalizedModality !== 'teleconsulta') {
    return {
      errors,
      normalizedModality: 'presencial',
      normalizedDetails: undefined,
      requiresGuardianAttention: false,
    };
  }

  const status = params.appointmentStatus ?? 'agendado';
  const isActiveStatus = isActiveTeleconsultationStatus(status);
  const allowMissingLegacyMetadata =
    Boolean(params.isHistoricalLegacy) &&
    HISTORICAL_OR_TERMINAL_APPOINTMENT_STATUSES.has(status) &&
    !hasMetadata;

  // 2. Exigência de metadados e validação estrita da URL HTTPS
  const rawMeetingUrl = details?.meetingUrl?.trim() ?? '';
  if (isActiveStatus) {
    const urlResult = validateTeleconsultationUrl(details?.meetingUrl);
    if (!urlResult.valid) {
      errors.teleconsultationUrl =
        urlResult.error ?? 'Informe uma URL HTTPS externa válida para a teleconsulta.';
    }
  } else if (status !== 'cancelado' && !allowMissingLegacyMetadata) {
    const urlResult = validateTeleconsultationUrl(details?.meetingUrl);
    if (!urlResult.valid) {
      errors.teleconsultationUrl =
        urlResult.error ?? 'Informe uma URL HTTPS externa válida para a teleconsulta.';
    }
  } else if (rawMeetingUrl) {
    // Mesmo em registros cancelados ou históricos, nunca permitir persistir URL insegura
    const urlResult = validateTeleconsultationUrl(rawMeetingUrl);
    if (!urlResult.valid) {
      errors.teleconsultationUrl =
        urlResult.error ?? 'Link de teleconsulta inseguro ou inválido.';
    }
  }

  const ageStatus = params.patient ? classifyPatientAge(params.patient.birthDate).status : 'unknown';
  const isKnownMinor = ageStatus === 'known_minor';
  const guardianParticipation = Boolean(details?.guardianParticipation);
  const guardianName = details?.guardianName?.trim() || '';
  const guardianRelationship = details?.guardianRelationship?.trim() || '';

  if (guardianParticipation && !guardianName && status !== 'cancelado') {
    errors.teleconsultationGuardianName =
      'Informe o nome do responsável participante na teleconsulta.';
  }

  const requiresGuardianAttention = isKnownMinor && !guardianParticipation;

  if (allowMissingLegacyMetadata) {
    return {
      errors,
      normalizedModality: 'teleconsulta',
      normalizedDetails: undefined,
      requiresGuardianAttention,
    };
  }

  if (status === 'cancelado' && !hasMetadata) {
    return {
      errors,
      normalizedModality: 'teleconsulta',
      normalizedDetails: undefined,
      requiresGuardianAttention: false,
    };
  }

  const urlCheck = rawMeetingUrl ? validateTeleconsultationUrl(rawMeetingUrl) : undefined;
  const patientConsentRecorded = Boolean(details?.patientConsentRecorded);
  const nowIso = params.nowIso ?? new Date().toISOString();
  const patientConsentRecordedAt = patientConsentRecorded
    ? details?.patientConsentRecordedAt?.trim() || nowIso
    : undefined;

  const normalizedDetails: TeleconsultationDetails = {
    meetingUrl: urlCheck?.normalizedUrl ?? rawMeetingUrl,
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
  const inspected = inspectSafeTeleconsultationUrl(appointment.teleconsultation?.meetingUrl);
  const lines: string[] = [
    `Teleconsulta${clinicName ? ` — ${clinicName}` : ''}`,
    `Paciente: ${patientName || 'Não informado'}`,
    `Profissional responsável: ${professionalName || 'Não informado'}`,
    `Data: ${formatIsoDatePtBr(appointment.date)}`,
    `Horário: ${appointment.startTime} às ${appointment.endTime}`,
    `Link de acesso (HTTPS): ${inspected?.url ?? 'Link indisponível ou inválido'}`,
  ];

  if (inspected?.hostname) {
    lines.push(`Domínio real de destino: ${inspected.hostname}`);
  }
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
  lines.push(
    'Aviso: compartilhe manualmente com o paciente. Confira o domínio real do link antes de abrir — HTTPS protege o tráfego, mas não garante a confiabilidade do destino. O acesso ao link não confirma comparecimento automaticamente.'
  );

  return lines.join('\n');
}
