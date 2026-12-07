import { calculateAgeFromBirthDate, isFutureIsoDate, isValidIsoDate } from '@/src/lib/date';
import {
  ContactPreference,
  EntityId,
  Patient,
  PatientAgeStatus,
  PatientContactGuardian,
  PatientRegistrationCompleteness,
  PatientSex,
  PatientStatus,
} from '@/src/types/models';

export type PatientRegistrationMode = 'full' | 'quick';

export interface PatientInput {
  fullName: string;
  socialName?: string;
  /** Opcional para suportar cadastro rápido e cadastros incompletos sem datas fictícias. */
  birthDate?: string;
  sex: PatientSex;
  phone: string;
  secondaryPhone?: string;
  email: string;
  cpf?: string;
  additionalDocument?: string;
  address?: string;
  emergencyContact?: string;
  contactPreference?: ContactPreference;
  /** Motivo inicial de contato (opcional). */
  contactReason?: string;
  /** Vínculo opcional ao canal de aquisição existente no CRM da organização ativa. */
  acquisitionChannelId?: EntityId;
  origin?: string;
  referral?: string;
  referenceProfessionalId?: EntityId;
  insuranceName?: string;
  guardianName?: string;
  guardianContact?: string;
  contactsGuardians?: PatientContactGuardian[];
  administrativeNotes?: string;
  status: PatientStatus;
  registrationMode?: PatientRegistrationMode;
}

export interface QuickPatientInput {
  fullName: string;
  phone: string;
  contactReason?: string;
  acquisitionChannelId?: EntityId;
  origin?: string;
  referral?: string;
  cpf?: string;
  birthDate?: string;
  guardianName?: string;
  guardianContact?: string;
  contactsGuardians?: PatientContactGuardian[];
  administrativeNotes?: string;
}

export interface ValidationErrors {
  [field: string]: string;
}

export interface DuplicatePatientMatch {
  patient: Patient;
  reasons: string[];
  sharedPhoneWarning: boolean;
  cpfMatch: boolean;
}

export interface DuplicateCpfConflict {
  conflictPatient: Patient;
  normalizedCpf: string;
  isLegacyUnchangedConflict: boolean;
  blocking: boolean;
}

export interface PatientAgeClassification {
  status: PatientAgeStatus;
  age: ReturnType<typeof calculateAgeFromBirthDate>;
  isKnownAdult: boolean;
  isKnownMinor: boolean;
  isAgeUnknown: boolean;
  label: string;
}

export interface PatientCompletenessEvaluation {
  status: PatientRegistrationCompleteness;
  isIncomplete: boolean;
  missingRequiredForComplete: string[];
  recommendedPendingFields: string[];
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeDigits(value?: string): string {
  return (value ?? '').replace(/\D/g, '');
}

/**
 * Retorna os 11 dígitos normalizados de um CPF informado, descartando sequências
 * vazias, incompletas ou compostas por um único dígito repetido (ex.: 00000000000).
 */
export function isValidNormalizedCpfDigits(cpf?: string | null): string | null {
  const digits = normalizeDigits(cpf ?? '');
  if (digits.length !== 11) return null;
  if (/^(\d)\1{10}$/.test(digits)) return null;
  return digits;
}

export function normalizeTextForSearch(value?: string): string {
  return (value ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Classifica explicitamente a faixa etária do paciente.
 * Idade desconhecida (data de nascimento ausente ou inválida) NUNCA é tratada como maioridade.
 */
export function classifyPatientAge(
  birthDate?: string | null,
  referenceIsoDate?: string
): PatientAgeClassification {
  const cleanBirth = typeof birthDate === 'string' ? birthDate.trim() : '';
  if (!cleanBirth || !isValidIsoDate(cleanBirth) || isFutureIsoDate(cleanBirth, referenceIsoDate)) {
    return {
      status: 'unknown',
      age: null,
      isKnownAdult: false,
      isKnownMinor: false,
      isAgeUnknown: true,
      label: 'Idade não informada',
    };
  }
  const age = calculateAgeFromBirthDate(cleanBirth, referenceIsoDate);
  if (!age) {
    return {
      status: 'unknown',
      age: null,
      isKnownAdult: false,
      isKnownMinor: false,
      isAgeUnknown: true,
      label: 'Idade não informada',
    };
  }
  if (age.years < 18) {
    return {
      status: 'known_minor',
      age,
      isKnownAdult: false,
      isKnownMinor: true,
      isAgeUnknown: false,
      label: age.label,
    };
  }
  return {
    status: 'known_adult',
    age,
    isKnownAdult: true,
    isKnownMinor: false,
    isAgeUnknown: false,
    label: age.label,
  };
}

/**
 * Avalia o estado de completude do cadastro separadamente da situação ativo/inativo.
 * Um cadastro sem data de nascimento válida (ou menor de 18 anos sem responsável legal)
 * é sempre classificado como 'incomplete'.
 */
export function evaluatePatientRegistrationCompleteness(
  patient: Pick<
    Patient,
    'birthDate' | 'email' | 'cpf' | 'address' | 'guardianName' | 'guardianContact' | 'contactsGuardians'
  >
): PatientCompletenessEvaluation {
  const missingRequiredForComplete: string[] = [];
  const recommendedPendingFields: string[] = [];

  const ageInfo = classifyPatientAge(patient.birthDate);
  if (ageInfo.isAgeUnknown) {
    missingRequiredForComplete.push('Data de nascimento');
  } else if (ageInfo.isKnownMinor) {
    const contacts = patient.contactsGuardians ?? [];
    const hasStructuredLegal = contacts.some(
      (c) => c.isLegalGuardian && c.name.trim() && normalizeDigits(c.phone).length >= 10
    );
    const hasLegacyLegal = Boolean(patient.guardianName?.trim() && patient.guardianContact?.trim());
    if (!hasStructuredLegal && !hasLegacyLegal) {
      missingRequiredForComplete.push('Responsável legal');
    }
  }

  if (!patient.email?.trim()) {
    recommendedPendingFields.push('E-mail');
  }
  if (!patient.cpf?.trim()) {
    recommendedPendingFields.push('CPF fictício');
  }
  if (!patient.address?.trim()) {
    recommendedPendingFields.push('Endereço');
  }

  const isIncomplete = missingRequiredForComplete.length > 0;
  return {
    status: isIncomplete ? 'incomplete' : 'complete',
    isIncomplete,
    missingRequiredForComplete,
    recommendedPendingFields,
  };
}

export function buildPatientInputFromQuickInput(input: QuickPatientInput): PatientInput {
  return {
    fullName: input.fullName,
    birthDate: input.birthDate?.trim() || undefined,
    sex: 'nao_informar',
    phone: input.phone,
    email: '',
    cpf: input.cpf?.trim() || '',
    address: '',
    contactPreference: 'nao_informado',
    contactReason: input.contactReason?.trim() || undefined,
    acquisitionChannelId: input.acquisitionChannelId || undefined,
    origin: input.origin?.trim() || undefined,
    referral: input.referral?.trim() || undefined,
    guardianName: input.guardianName?.trim() || '',
    guardianContact: input.guardianContact?.trim() || '',
    contactsGuardians: input.contactsGuardians ?? [],
    administrativeNotes: input.administrativeNotes?.trim() || '',
    status: 'active',
    registrationMode: 'quick',
  };
}

export function validatePatientInput(input: PatientInput): ValidationErrors {
  const errors: ValidationErrors = {};

  const trimmedName = (input.fullName ?? '').trim();
  if (!trimmedName || trimmedName.length < 3) {
    errors.fullName = 'Informe o nome completo (mínimo 3 caracteres).';
  }

  const trimmedBirthDate = (input.birthDate ?? '').trim();
  if (trimmedBirthDate) {
    if (!isValidIsoDate(trimmedBirthDate)) {
      errors.birthDate = 'Data de nascimento inválida.';
    } else if (isFutureIsoDate(trimmedBirthDate)) {
      errors.birthDate = 'A data de nascimento não pode ser futura.';
    }
  }

  const digitsPhone = normalizeDigits(input.phone);
  if (!(input.phone ?? '').trim()) {
    errors.phone = 'Informe um telefone de contato.';
  } else if (digitsPhone.length < 10 || digitsPhone.length > 13) {
    errors.phone = 'Telefone inválido. Informe DDD e número (10 a 11 dígitos).';
  }

  if (input.secondaryPhone && input.secondaryPhone.trim()) {
    const secDigits = normalizeDigits(input.secondaryPhone);
    if (secDigits.length < 10 || secDigits.length > 13) {
      errors.secondaryPhone =
        'Telefone secundário inválido. Informe DDD e número (10 a 11 dígitos).';
    }
  }

  const trimmedEmail = (input.email ?? '').trim();
  if (trimmedEmail && !EMAIL_REGEX.test(trimmedEmail)) {
    errors.email = 'Formato de e-mail inválido.';
  }

  if (input.cpf && input.cpf.trim()) {
    const cpfDigits = normalizeDigits(input.cpf);
    if (cpfDigits.length !== 11) {
      errors.cpf = 'CPF opcional deve conter 11 dígitos numéricos (apenas dados fictícios).';
    }
  }

  // Validate structured contacts/guardians if provided
  const contacts = input.contactsGuardians ?? [];
  contacts.forEach((contact, index) => {
    if (!contact.name.trim()) {
      errors[`contact_${index}_name`] = `Informe o nome do contato/responsável #${index + 1}.`;
    }
    const cDigits = normalizeDigits(contact.phone);
    if (!contact.phone.trim() || cDigits.length < 10 || cDigits.length > 13) {
      errors[`contact_${index}_phone`] =
        `Informe um telefone válido para o contato #${index + 1}.`;
    }
    if (contact.email && contact.email.trim() && !EMAIL_REGEX.test(contact.email.trim())) {
      errors[`contact_${index}_email`] = `E-mail inválido no contato #${index + 1}.`;
    }
  });

  // Pediatric check: if birthDate is informed and age < 18, require legal guardian
  if (trimmedBirthDate && isValidIsoDate(trimmedBirthDate) && !isFutureIsoDate(trimmedBirthDate)) {
    const ageInfo = classifyPatientAge(trimmedBirthDate);
    if (ageInfo.isKnownMinor) {
      const hasStructuredLegalGuardian = contacts.some(
        (c) => c.isLegalGuardian && c.name.trim() && normalizeDigits(c.phone).length >= 10
      );
      const hasLegacyGuardian = Boolean(
        input.guardianName?.trim() && input.guardianContact?.trim()
      );

      if (!hasStructuredLegalGuardian && !hasLegacyGuardian) {
        if (!input.guardianName?.trim()) {
          errors.guardianName =
            'Para menores de 18 anos, informe um responsável legal abaixo ou preencha os campos de responsável.';
        }
        if (!input.guardianContact?.trim()) {
          errors.guardianContact = 'Informe o contato do responsável legal.';
        }
      }
    }
  }

  return errors;
}

export function getMinorLegalGuardianNotice(
  birthDate?: string | null,
  contactsGuardians: PatientContactGuardian[] = [],
  legacyGuardianName?: string
): string | null {
  const ageInfo = classifyPatientAge(birthDate);

  if (ageInfo.isAgeUnknown) {
    return 'Data de nascimento não informada: a idade permanece desconhecida e não é presumida como maioridade. Se o paciente for menor de 18 anos, vincule um responsável legal ao completar o cadastro.';
  }

  if (!ageInfo.isKnownMinor) return null;

  const hasLegal =
    contactsGuardians.some((c) => c.isLegalGuardian && c.name.trim()) ||
    Boolean(legacyGuardianName?.trim());

  if (!hasLegal) {
    return 'Paciente menor de 18 anos: recomenda-se vincular ao menos um contato marcado explicitamente como Responsável Legal (papéis financeiro e contato principal são independentes da tutela legal).';
  }
  return 'Paciente menor de 18 anos: lembrete informativo de manter o vínculo de Responsável Legal atualizado. Responsável financeiro e capacidade jurídica civil são atributos distintos.';
}

/**
 * Verifica duplicidade de CPF dentro da mesma organização.
 * - Impede novo cadastro ou alteração de CPF para um CPF já vinculado a outro paciente da mesma organização.
 * - Permite o mesmo CPF em organizações distintas (isolamento multi-tenant).
 * - Se um registro legado já possuía o mesmo CPF antes da regra e o usuário não alterou o CPF,
 *   retorna alerta informativo não bloqueante (`blocking: false`) para evitar perda de edição
 *   ou mesclagem automática indevida.
 */
export function findDuplicateCpfConflict(
  cpf: string | undefined | null,
  existingPatients: Patient[],
  organizationId: EntityId,
  editingPatientId?: EntityId
): DuplicateCpfConflict | null {
  const normalizedCpf = isValidNormalizedCpfDigits(cpf);
  if (!normalizedCpf) return null;

  const editingPatient = editingPatientId
    ? existingPatients.find(
        (p) => p.id === editingPatientId && p.organizationId === organizationId
      )
    : undefined;
  const editingOriginalCpf = isValidNormalizedCpfDigits(editingPatient?.cpf);

  const conflictPatient = existingPatients.find((patient) => {
    if (patient.organizationId !== organizationId) return false;
    if (editingPatientId && patient.id === editingPatientId) return false;
    return isValidNormalizedCpfDigits(patient.cpf) === normalizedCpf;
  });

  if (!conflictPatient) return null;

  const isLegacyUnchangedConflict = Boolean(
    editingPatient && editingOriginalCpf === normalizedCpf
  );

  return {
    conflictPatient,
    normalizedCpf,
    isLegacyUnchangedConflict,
    blocking: !isLegacyUnchangedConflict,
  };
}

/**
 * Detecção de possíveis duplicidades usando nome normalizado, telefone e CPF quando disponível.
 * - Telefones compartilhados entre familiares NUNCA são bloqueados nem mesclados automaticamente.
 * - CPF duplicado na mesma organização é sinalizado (`cpfMatch: true`) e validado por
 *   `findDuplicateCpfConflict` para impedir novo cadastro duplicado na mesma organização.
 */
export function findPossibleDuplicatePatients(
  input: Pick<PatientInput, 'fullName' | 'birthDate' | 'phone' | 'secondaryPhone' | 'cpf'>,
  existingPatients: Patient[],
  editingPatientId?: EntityId,
  scope?: { organizationId: EntityId; clinicId?: EntityId }
): DuplicatePatientMatch[] {
  const inputCpf = isValidNormalizedCpfDigits(input.cpf);
  const inputPhones = new Set(
    [normalizeDigits(input.phone), normalizeDigits(input.secondaryPhone)].filter(
      (p) => p.length >= 10
    )
  );
  const inputName = normalizeTextForSearch(input.fullName);
  const inputBirth = (input.birthDate ?? '').trim();

  const matches: DuplicatePatientMatch[] = [];

  for (const patient of existingPatients) {
    if (editingPatientId && patient.id === editingPatientId) continue;
    if (scope && patient.organizationId !== scope.organizationId) continue;

    const sameClinic = !scope?.clinicId || patient.clinicId === scope.clinicId;

    const reasons: string[] = [];
    let sharedPhoneWarning = false;
    let cpfMatch = false;

    const pCpf = isValidNormalizedCpfDigits(patient.cpf);
    if (inputCpf && pCpf && inputCpf === pCpf) {
      cpfMatch = true;
      reasons.push('Mesmo CPF informado (bloqueado na mesma organização)');
    }

    if (sameClinic) {
      const pPhones = [
        normalizeDigits(patient.phone),
        normalizeDigits(patient.secondaryPhone),
      ].filter((p) => p.length >= 10);
      if (pPhones.some((p) => inputPhones.has(p))) {
        sharedPhoneWarning = true;
        reasons.push(
          'Mesmo telefone de contato (pode ser telefone compartilhado entre familiares — sem mesclagem automática)'
        );
      }

      if (inputName.length >= 3 && normalizeTextForSearch(patient.fullName) === inputName) {
        if (inputBirth && patient.birthDate && patient.birthDate === inputBirth) {
          reasons.push('Mesmo nome completo e data de nascimento');
        } else {
          reasons.push('Mesmo nome completo (normalizado)');
        }
      }
    }

    if (reasons.length > 0) {
      matches.push({ patient, reasons, sharedPhoneWarning, cpfMatch });
    }
  }

  return matches;
}

export function matchesPatientSearch(patient: Patient, query: string): boolean {
  const rawTerm = query.trim().toLowerCase();
  if (!rawTerm) return true;

  const normalizedTerm = normalizeTextForSearch(query);
  const digitsTerm = normalizeDigits(query);

  const textCandidates = [
    patient.fullName,
    patient.socialName ?? '',
    patient.internalCode,
    patient.phone,
    patient.secondaryPhone ?? '',
    patient.cpf ?? '',
    patient.contactReason ?? '',
    patient.origin ?? '',
    patient.referral ?? '',
    patient.guardianName ?? '',
    ...(patient.contactsGuardians ?? []).map((c) => `${c.name} ${c.phone}`),
  ];

  if (
    textCandidates.some(
      (val) =>
        val.toLowerCase().includes(rawTerm) ||
        normalizeTextForSearch(val).includes(normalizedTerm)
    )
  ) {
    return true;
  }

  if (digitsTerm.length >= 3) {
    const digitCandidates = [
      patient.phone,
      patient.secondaryPhone ?? '',
      patient.cpf ?? '',
      patient.guardianContact ?? '',
      ...(patient.contactsGuardians ?? []).map((c) => c.phone),
    ];
    if (digitCandidates.some((val) => normalizeDigits(val).includes(digitsTerm))) {
      return true;
    }
  }

  return false;
}

export function generateNextPatientInternalCode(existingPatients: Patient[]): string {
  const maxNumber = existingPatients.reduce((max, patient) => {
    const match = patient.internalCode.match(/PAC-(\d+)/);
    if (!match) return max;
    const num = Number(match[1]);
    return Number.isNaN(num) ? max : Math.max(max, num);
  }, 0);
  return `PAC-${String(maxNumber + 1).padStart(4, '0')}`;
}
