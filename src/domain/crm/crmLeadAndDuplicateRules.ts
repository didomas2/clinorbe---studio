import type {
  CrmAcquisitionChannel,
  CrmAttributionSnapshot,
  CrmLead,
  CrmPatientContactPreference,
} from '@/src/types/crm';
import type { EntityId, Patient } from '@/src/types/models';

export function normalizeCrmPhone(phone: string): string {
  const digits = phone.replace(/\D+/g, '');
  if (digits.length > 11 && digits.startsWith('55')) {
    return digits.slice(2);
  }
  return digits;
}

export function normalizeCrmEmail(email?: string): string {
  return (email ?? '').trim().toLowerCase();
}

export function normalizeNameTokens(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface CrmDuplicateCandidate {
  kind: 'lead' | 'patient';
  id: EntityId;
  code: string;
  name: string;
  phone: string;
  email?: string;
  reasons: string[];
  /** True quando apenas o telefone coincide, mas o nome normalizado é diferente (possível telefone familiar compartilhado — nunca mesclar automaticamente). */
  sharedFamilyPhoneWarning?: boolean;
}

/**
 * Identifica possíveis duplicidades de leads e pacientes por telefone normalizado,
 * e-mail ou nome associado a telefone/e-mail/prefixo comum.
 * Nunca mescla registros automaticamente — retorna apenas candidatos para decisão explícita.
 */
export function findCrmDuplicateCandidates(params: {
  name: string;
  phone: string;
  email?: string;
  excludeLeadId?: EntityId;
  existingLeads: CrmLead[];
  existingPatients: Patient[];
}): CrmDuplicateCandidate[] {
  const normPhone = normalizeCrmPhone(params.phone);
  const normEmail = normalizeCrmEmail(params.email);
  const normName = normalizeNameTokens(params.name);
  const candidates: CrmDuplicateCandidate[] = [];

  for (const lead of params.existingLeads) {
    if (params.excludeLeadId && lead.id === params.excludeLeadId) continue;
    const reasons: string[] = [];
    const leadPhone = lead.normalizedPhone || normalizeCrmPhone(lead.phone);
    const leadEmail = normalizeCrmEmail(lead.email);
    const leadName = normalizeNameTokens(lead.name);

    if (normPhone.length >= 8 && leadPhone === normPhone) {
      reasons.push('Telefone normalizado idêntico');
    }
    if (normEmail && leadEmail && normEmail === leadEmail) {
      reasons.push('E-mail idêntico');
    }
    if (
      normName.length >= 5 &&
      leadName === normName &&
      (reasons.length > 0 ||
        (normPhone.length >= 4 && leadPhone.endsWith(normPhone.slice(-4))) ||
        (normEmail && leadEmail && normEmail.split('@')[0] === leadEmail.split('@')[0]))
    ) {
      reasons.push('Nome idêntico associado a dados de contato semelhantes');
    }

    if (reasons.length > 0) {
      const phoneMatched = normPhone.length >= 8 && leadPhone === normPhone;
      const emailMatched = Boolean(normEmail && leadEmail && normEmail === leadEmail);
      const nameMatched = Boolean(normName.length >= 5 && leadName === normName);
      const sharedFamilyPhoneWarning = phoneMatched && !nameMatched && !emailMatched;
      if (sharedFamilyPhoneWarning) {
        reasons.push(
          'Possível telefone familiar compartilhado (nomes distintos) — não mesclar automaticamente'
        );
      }
      candidates.push({
        kind: 'lead',
        id: lead.id,
        code: lead.internalCode,
        name: lead.name,
        phone: lead.phone,
        email: lead.email,
        reasons,
        sharedFamilyPhoneWarning,
      });
    }
  }

  for (const patient of params.existingPatients) {
    const reasons: string[] = [];
    const patPhone = normalizeCrmPhone(patient.phone);
    const patSecPhone = patient.secondaryPhone ? normalizeCrmPhone(patient.secondaryPhone) : '';
    const patEmail = normalizeCrmEmail(patient.email);
    const patName = normalizeNameTokens(patient.fullName);

    if (normPhone.length >= 8 && (patPhone === normPhone || patSecPhone === normPhone)) {
      reasons.push('Telefone normalizado idêntico ao cadastro de paciente');
    }
    if (normEmail && patEmail && normEmail === patEmail) {
      reasons.push('E-mail idêntico ao cadastro de paciente');
    }
    if (
      normName.length >= 5 &&
      patName === normName &&
      (reasons.length > 0 || (normPhone.length >= 4 && patPhone.endsWith(normPhone.slice(-4))))
    ) {
      reasons.push('Nome idêntico associado a contato de paciente existente');
    }

    if (reasons.length > 0) {
      const phoneMatched =
        normPhone.length >= 8 && (patPhone === normPhone || patSecPhone === normPhone);
      const emailMatched = Boolean(normEmail && patEmail && normEmail === patEmail);
      const nameMatched = Boolean(normName.length >= 5 && patName === normName);
      const sharedFamilyPhoneWarning = phoneMatched && !nameMatched && !emailMatched;
      if (sharedFamilyPhoneWarning) {
        reasons.push(
          'Possível telefone familiar compartilhado com paciente existente (nomes distintos) — não mesclar automaticamente'
        );
      }
      candidates.push({
        kind: 'patient',
        id: patient.id,
        code: patient.internalCode,
        name: patient.fullName,
        phone: patient.phone,
        email: patient.email,
        reasons,
        sharedFamilyPhoneWarning,
      });
    }
  }

  return candidates;
}

export function buildInitialAttributionSnapshot(params: {
  acquisitionChannelId?: EntityId;
  channels: CrmAcquisitionChannel[];
  campaignId?: EntityId;
  campaignName?: string;
  medium?: string;
  adIdentifier?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  declaredOriginByPatient?: string;
  referringProfessionalId?: EntityId;
  referringProfessionalName?: string;
  referralNotes?: string;
  notes?: string;
}): CrmAttributionSnapshot {
  const ch = params.acquisitionChannelId
    ? params.channels.find((c) => c.id === params.acquisitionChannelId)
    : undefined;

  return {
    firstOriginChannelId: ch?.id,
    firstOriginChannelNameSnapshot: ch?.name,
    latestOriginChannelId: ch?.id,
    latestOriginChannelNameSnapshot: ch?.name,
    campaignId: params.campaignId || undefined,
    campaignNameSnapshot: params.campaignName || undefined,
    medium: params.medium?.trim() || undefined,
    adIdentifier: params.adIdentifier?.trim() || undefined,
    utmSource: params.utmSource?.trim() || undefined,
    utmMedium: params.utmMedium?.trim() || undefined,
    utmCampaign: params.utmCampaign?.trim() || undefined,
    utmContent: params.utmContent?.trim() || undefined,
    utmTerm: params.utmTerm?.trim() || undefined,
    declaredOriginByPatient: params.declaredOriginByPatient?.trim() || undefined,
    referringProfessionalId: params.referringProfessionalId || undefined,
    referringProfessionalName: params.referringProfessionalName?.trim() || undefined,
    referralNotes: params.referralNotes?.trim() || undefined,
    notes: params.notes?.trim() || undefined,
  };
}

export interface PromotionalEligibilityResult {
  allowed: boolean;
  reason: string;
}

/**
 * Avalia se um paciente/lead pode entrar em fluxos demonstrativos de contato promocional.
 * Diferencia comunicações assistenciais (sempre permitidas na agenda/prontuário) de promocionais.
 * Nunca presume que possuir telefone autoriza marketing.
 * Respeita estritamente a solicitação de interrupção (opt-out) — Teste 13.
 */
export function checkPromotionalContactEligibility(params: {
  lead?: CrmLead;
  patientPreference?: CrmPatientContactPreference;
}): PromotionalEligibilityResult {
  if (params.patientPreference?.optOutPromotional) {
    return {
      allowed: false,
      reason:
        'Bloqueado: paciente solicitou interrupção de comunicações promocionais (mantidas apenas comunicações assistenciais).',
    };
  }
  if (params.lead?.optedOutPromotional) {
    return {
      allowed: false,
      reason:
        'Bloqueado: lead solicitou interrupção de comunicações promocionais.',
    };
  }
  if (params.patientPreference?.promotionalPermission === 'nao_autorizado') {
    return {
      allowed: false,
      reason: 'Bloqueado: paciente registrou não autorização para contatos promocionais.',
    };
  }
  if (params.lead?.promotionalContactPermission === 'nao_autorizado') {
    return {
      allowed: false,
      reason: 'Bloqueado: lead registrou não autorização para contatos promocionais.',
    };
  }
  if (
    params.patientPreference?.promotionalPermission === 'autorizado' ||
    params.lead?.promotionalContactPermission === 'autorizado'
  ) {
    return {
      allowed: true,
      reason: 'Permissão promocional declarada (ambiente demonstrativo — sem homologação LGPD).',
    };
  }

  return {
    allowed: false,
    reason:
      'Permissão promocional não informada: possuir telefone/e-mail não presume autorização para campanhas promocionais.',
  };
}

export function generateNextLeadInternalCode(existingLeads: CrmLead[]): string {
  let maxNum = 0;
  for (const lead of existingLeads) {
    const match = /LEAD-(\d+)/i.exec(lead.internalCode);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  return `LEAD-${String(maxNum + 1).padStart(4, '0')}`;
}

export function generateNextOpportunityCode(existingCodes: string[]): string {
  let maxNum = 0;
  for (const code of existingCodes) {
    const match = /OPP-(\d+)/i.exec(code);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  return `OPP-${String(maxNum + 1).padStart(4, '0')}`;
}

export function generateNextCampaignCode(existingCodes: string[]): string {
  let maxNum = 0;
  for (const code of existingCodes) {
    const match = /CAMP-(\d+)/i.exec(code);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  return `CAMP-${String(maxNum + 1).padStart(3, '0')}`;
}
