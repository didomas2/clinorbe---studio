// ============================================================================
// HEALTHTECH — REGRAS DE CAMPOS DINÂMICOS, CONTRATOS, PRESCRIÇÃO E CONSENTIMENTOS
// Pacote 019 — Parte 1/2 (v0.12.1–v0.12.4)
// Salvaguardas clínicas, éticas e financeiras obrigatórias:
// - Nunca recomenda automaticamente medicamentos, doses, diagnósticos ou afastamentos.
// - Nunca copia automaticamente prontuários completos ou diagnósticos sem revisão.
// - Nunca gera contas a receber automaticamente ao criar/finalizar um contrato.
// - Nunca mistura consentimento clínico, contrato, uso de imagem e comunicação.
// - Nunca inventa riscos clínicos ou protocolos validados.
// ============================================================================

import { calculateAgeFromBirthDate, formatIsoDatePtBr, getTodayIsoDate } from '@/src/lib/date';
import { formatCentsBRL } from '@/src/domain/financialMath';
import { escapeHtmlText, sanitizeDocumentHtml } from '@/src/domain/documentSanitizer';
import type {
  Appointment,
  AuthorizationScopeKind,
  Budget,
  Clinic,
  ConsentDocumentSnapshot,
  ConsentStructuredSections,
  DocumentCategory,
  DocumentDynamicFieldKey,
  DocumentSubtype,
  ImageUseAuthorizationDetails,
  Organization,
  Patient,
  PrescriptionItem,
  Professional,
  ServiceAgreementInstallmentPlanItem,
  ServiceAgreementProcedureSnapshot,
  ServiceAgreementSnapshot,
  ServiceLocation,
  TreatmentPlan,
} from '@/src/types/models';

export interface DynamicFieldDefinition {
  key: DocumentDynamicFieldKey;
  label: string;
  group:
    | 'Paciente'
    | 'Responsáveis'
    | 'Profissional'
    | 'Organização e Local'
    | 'Atendimento e Datas'
    | 'Tratamento, Orçamento e Contrato';
  description: string;
}

export const DOCUMENT_DYNAMIC_FIELDS: readonly DynamicFieldDefinition[] = [
  // Paciente
  { key: 'paciente.nome', label: 'Nome do paciente', group: 'Paciente', description: 'Nome completo cadastrado do paciente.' },
  { key: 'paciente.codigo', label: 'Código interno do paciente', group: 'Paciente', description: 'Identificador interno (ex.: PAC-0001).' },
  { key: 'paciente.data_nascimento', label: 'Data de nascimento', group: 'Paciente', description: 'Data de nascimento formatada (DD/MM/AAAA).' },
  { key: 'paciente.idade', label: 'Idade calculada', group: 'Paciente', description: 'Idade calculada dinamicamente a partir da data de nascimento.' },
  { key: 'paciente.telefone', label: 'Telefone do paciente', group: 'Paciente', description: 'Telefone principal cadastrado.' },
  { key: 'paciente.email', label: 'E-mail do paciente', group: 'Paciente', description: 'E-mail fictício cadastrado.' },
  { key: 'paciente.cpf_demo', label: 'Documento fictício (CPF demo)', group: 'Paciente', description: 'Documento cadastral demonstrativo do paciente.' },
  { key: 'paciente.endereco', label: 'Endereço do paciente', group: 'Paciente', description: 'Endereço cadastrado do paciente.' },
  // Responsáveis
  { key: 'responsavel_legal.nome', label: 'Responsável legal (nome)', group: 'Responsáveis', description: 'Nome do responsável legal do paciente.' },
  { key: 'responsavel_legal.contato', label: 'Responsável legal (contato)', group: 'Responsáveis', description: 'Telefone ou contato do responsável legal.' },
  { key: 'responsavel_financeiro.nome', label: 'Responsável financeiro (nome)', group: 'Responsáveis', description: 'Nome do responsável financeiro (pode diferir do paciente/responsável legal).' },
  { key: 'responsavel_financeiro.contato', label: 'Responsável financeiro (contato)', group: 'Responsáveis', description: 'Contato do responsável financeiro.' },
  { key: 'responsavel_financeiro.documento_demo', label: 'Responsável financeiro (doc. demo)', group: 'Responsáveis', description: 'Documento demonstrativo do responsável financeiro.' },
  // Profissional
  { key: 'profissional.nome', label: 'Nome do profissional', group: 'Profissional', description: 'Nome do profissional emissor.' },
  { key: 'profissional.especialidade', label: 'Especialidade', group: 'Profissional', description: 'Especialidade cadastrada do profissional.' },
  { key: 'profissional.conselho', label: 'Conselho profissional', group: 'Profissional', description: 'Sigla do conselho (ex.: CRO, CRM).' },
  { key: 'profissional.registro', label: 'Registro profissional (demo)', group: 'Profissional', description: 'Número de registro demonstrativo no conselho.' },
  // Organização e Local
  { key: 'organizacao.nome', label: 'Nome da organização', group: 'Organização e Local', description: 'Razão social / nome da organização.' },
  { key: 'clinica.nome', label: 'Nome da clínica / unidade', group: 'Organização e Local', description: 'Nome fantasia ou nome da clínica.' },
  { key: 'clinica.endereco', label: 'Endereço da clínica', group: 'Organização e Local', description: 'Endereço da unidade cadastrada.' },
  { key: 'clinica.telefone', label: 'Telefone da clínica', group: 'Organização e Local', description: 'Telefone institucional da clínica.' },
  { key: 'local_atendimento.nome', label: 'Local físico de atendimento', group: 'Organização e Local', description: 'Unidade ou sala onde ocorrerá o atendimento.' },
  { key: 'local_atendimento.proprietario', label: 'Titular do local de atendimento', group: 'Organização e Local', description: 'Proprietário/gestor do espaço físico (distinto do prestador quando autônomo).' },
  { key: 'prestador.nome', label: 'Prestador de serviços', group: 'Organização e Local', description: 'Profissional autônomo ou clínica contratada.' },
  // Atendimento e Datas
  { key: 'atendimento.data', label: 'Data do atendimento', group: 'Atendimento e Datas', description: 'Data do agendamento vinculado.' },
  { key: 'atendimento.horario', label: 'Horário do atendimento', group: 'Atendimento e Datas', description: 'Faixa horária do atendimento vinculado.' },
  { key: 'data.hoje', label: 'Data atual (emissão)', group: 'Atendimento e Datas', description: 'Data corrente formatada em pt-BR.' },
  // Tratamento, Orçamento e Contrato
  { key: 'plano.titulo', label: 'Título do plano de tratamento', group: 'Tratamento, Orçamento e Contrato', description: 'Título do plano de tratamento vinculado.' },
  { key: 'procedimentos.lista', label: 'Lista de procedimentos', group: 'Tratamento, Orçamento e Contrato', description: 'Procedimentos vinculados ao plano ou orçamento aceito.' },
  { key: 'orcamento.codigo', label: 'Código do orçamento aceito', group: 'Tratamento, Orçamento e Contrato', description: 'Código interno do orçamento aceito.' },
  { key: 'orcamento.titulo', label: 'Título do orçamento aceito', group: 'Tratamento, Orçamento e Contrato', description: 'Descrição/título do orçamento aceito.' },
  { key: 'contrato.valor_total', label: 'Valor total contratado', group: 'Tratamento, Orçamento e Contrato', description: 'Valor líquido contratado em BRL.' },
  { key: 'contrato.desconto', label: 'Desconto aplicado', group: 'Tratamento, Orçamento e Contrato', description: 'Desconto total concedido no contrato.' },
  { key: 'contrato.entrada', label: 'Valor de entrada', group: 'Tratamento, Orçamento e Contrato', description: 'Parcela inicial/entrada acordada.' },
  { key: 'contrato.parcelas', label: 'Parcelamento contratado', group: 'Tratamento, Orçamento e Contrato', description: 'Quantidade e resumo das parcelas.' },
  { key: 'contrato.condicoes_pagamento', label: 'Condições de pagamento', group: 'Tratamento, Orçamento e Contrato', description: 'Resumo estruturado das condições de pagamento.' },
  { key: 'contrato.vigencia', label: 'Vigência do contrato', group: 'Tratamento, Orçamento e Contrato', description: 'Período de vigência contratual.' },
];

const DYNAMIC_FIELD_KEY_SET = new Set<string>(DOCUMENT_DYNAMIC_FIELDS.map((f) => f.key));

export interface DynamicFieldResolutionContext {
  organization?: Organization;
  clinic?: Clinic;
  patient?: Patient;
  professional?: Professional;
  appointment?: Appointment;
  treatmentPlan?: TreatmentPlan;
  budget?: Budget;
  serviceLocation?: ServiceLocation;
  serviceAgreement?: Partial<ServiceAgreementSnapshot>;
  legalGuardianOverride?: { name?: string; contact?: string };
  financialGuardianOverride?: { name?: string; contact?: string; documentDemo?: string };
  referenceDateIso?: string;
}

export interface DynamicFieldResolutionResult {
  values: Partial<Record<DocumentDynamicFieldKey, string>>;
  referencedFields: DocumentDynamicFieldKey[];
  missingReferencedFields: DocumentDynamicFieldKey[];
  missingRequiredFields: DocumentDynamicFieldKey[];
  resolvedHeaderHtml: string;
  resolvedBodyHtml: string;
  resolvedFooterHtml: string;
}

export function extractPlaceholderKeys(html: string): DocumentDynamicFieldKey[] {
  if (!html) return [];
  const found = new Set<DocumentDynamicFieldKey>();
  const regex = /\{\{\s*([a-z0-9_.]+)\s*\}\}/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) !== null) {
    const key = match[1].toLowerCase();
    if (DYNAMIC_FIELD_KEY_SET.has(key)) {
      found.add(key as DocumentDynamicFieldKey);
    }
  }
  return Array.from(found);
}

/**
 * Resolve variáveis dinâmicas exclusivamente a partir de registros cadastrais/estruturados.
 * Nunca copia automaticamente anamnese, evoluções clínicas ou diagnósticos.
 */
export function resolveDocumentDynamicFields(input: {
  headerHtml: string;
  bodyHtml: string;
  footerHtml: string;
  requiredFields?: DocumentDynamicFieldKey[];
  context: DynamicFieldResolutionContext;
}): DynamicFieldResolutionResult {
  const { organization, clinic, patient, professional, appointment, treatmentPlan, budget, serviceLocation, serviceAgreement } =
    input.context;

  const todayIso = input.context.referenceDateIso ?? getTodayIsoDate();

  const legalGuardianName =
    input.context.legalGuardianOverride?.name?.trim() ||
    serviceAgreement?.legalGuardianName?.trim() ||
    patient?.guardianName?.trim() ||
    '';
  const legalGuardianContact =
    input.context.legalGuardianOverride?.contact?.trim() ||
    serviceAgreement?.legalGuardianContact?.trim() ||
    patient?.guardianContact?.trim() ||
    '';

  const financialGuardianName =
    input.context.financialGuardianOverride?.name?.trim() ||
    serviceAgreement?.financialGuardianName?.trim() ||
    '';
  const financialGuardianContact =
    input.context.financialGuardianOverride?.contact?.trim() ||
    serviceAgreement?.financialGuardianContact?.trim() ||
    '';
  const financialGuardianDoc =
    input.context.financialGuardianOverride?.documentDemo?.trim() ||
    serviceAgreement?.financialGuardianDocumentDemo?.trim() ||
    '';

  const proceduresList = (() => {
    if (serviceAgreement?.acceptedProcedureSnapshots && serviceAgreement.acceptedProcedureSnapshots.length > 0) {
      return serviceAgreement.acceptedProcedureSnapshots
        .map((item) => `${item.name} (qtd: ${item.quantity} — ${formatCentsBRL(item.totalCents)})`)
        .join('; ');
    }
    if (budget && budget.items.length > 0) {
      return budget.items
        .map((item) => `${item.nameSnapshot} (qtd: ${item.quantity} — ${formatCentsBRL(item.totalCents)})`)
        .join('; ');
    }
    if (treatmentPlan && treatmentPlan.stages.length > 0) {
      return treatmentPlan.stages.map((stage) => stage.title).join('; ');
    }
    return '';
  })();

  const providerName =
    serviceAgreement?.serviceProviderName?.trim() ||
    (professional ? `${professional.name} (${professional.council} ${professional.registrationNumber})` : '') ||
    clinic?.tradeName ||
    clinic?.name ||
    '';

  const locationName =
    serviceAgreement?.attendanceLocationName?.trim() ||
    serviceLocation?.name ||
    clinic?.tradeName ||
    clinic?.name ||
    '';

  const locationOwner =
    serviceAgreement?.attendanceLocationOwnerName?.trim() ||
    organization?.name ||
    clinic?.name ||
    '';

  const contractedTotalCents =
    serviceAgreement?.contractedTotalCents ?? budget?.netTotalCents;
  const discountCents =
    serviceAgreement?.discountCents ??
    (budget ? budget.itemDiscountsTotalCents + budget.globalDiscountCents : undefined);

  const vigenciaLabel = (() => {
    if (!serviceAgreement?.effectiveStartDate) return '';
    const start = formatIsoDatePtBr(serviceAgreement.effectiveStartDate);
    if (serviceAgreement.effectiveEndDate) {
      return `${start} até ${formatIsoDatePtBr(serviceAgreement.effectiveEndDate)}`;
    }
    return `A partir de ${start}`;
  })();

  const values: Partial<Record<DocumentDynamicFieldKey, string>> = {
    'paciente.nome': patient?.fullName?.trim() || '',
    'paciente.codigo': patient?.internalCode?.trim() || '',
    'paciente.data_nascimento': patient?.birthDate ? formatIsoDatePtBr(patient.birthDate) : '',
    'paciente.idade': patient?.birthDate ? (calculateAgeFromBirthDate(patient.birthDate)?.label ?? '') : '',
    'paciente.telefone': patient?.phone?.trim() || '',
    'paciente.email': patient?.email?.trim() || '',
    'paciente.cpf_demo': patient?.cpf?.trim() || '',
    'paciente.endereco': patient?.address?.trim() || '',
    'responsavel_legal.nome': legalGuardianName,
    'responsavel_legal.contato': legalGuardianContact,
    'responsavel_financeiro.nome': financialGuardianName,
    'responsavel_financeiro.contato': financialGuardianContact,
    'responsavel_financeiro.documento_demo': financialGuardianDoc,
    'profissional.nome': professional?.name?.trim() || '',
    'profissional.especialidade': professional?.specialty?.trim() || '',
    'profissional.conselho': professional?.council?.trim() || '',
    'profissional.registro': professional?.registrationNumber?.trim() || '',
    'organizacao.nome': organization?.name?.trim() || '',
    'clinica.nome': clinic?.tradeName?.trim() || clinic?.name?.trim() || '',
    'clinica.endereco': clinic?.address?.trim() || '',
    'clinica.telefone': clinic?.phone?.trim() || '',
    'local_atendimento.nome': locationName,
    'local_atendimento.proprietario': locationOwner,
    'prestador.nome': providerName,
    'atendimento.data': appointment?.date ? formatIsoDatePtBr(appointment.date) : '',
    'atendimento.horario': appointment ? `${appointment.startTime} às ${appointment.endTime}` : '',
    'data.hoje': formatIsoDatePtBr(todayIso),
    'plano.titulo': treatmentPlan?.title?.trim() || serviceAgreement?.sourceTreatmentPlanTitleSnapshot || '',
    'procedimentos.lista': proceduresList,
    'orcamento.codigo': budget?.code?.trim() || serviceAgreement?.sourceBudgetCodeSnapshot || '',
    'orcamento.titulo': budget?.title?.trim() || '',
    'contrato.valor_total':
      typeof contractedTotalCents === 'number' ? formatCentsBRL(contractedTotalCents) : '',
    'contrato.desconto':
      typeof discountCents === 'number' ? formatCentsBRL(discountCents) : '',
    'contrato.entrada':
      typeof serviceAgreement?.initialPaymentCents === 'number'
        ? formatCentsBRL(serviceAgreement.initialPaymentCents)
        : '',
    'contrato.parcelas':
      serviceAgreement &&
      typeof serviceAgreement.installmentCount === 'number' &&
      serviceAgreement.installmentCount > 0
        ? `${serviceAgreement.installmentCount} parcela(s)`
        : '',
    'contrato.condicoes_pagamento': serviceAgreement?.paymentConditionsSummary?.trim() || '',
    'contrato.vigencia': vigenciaLabel,
  };

  const combined = `${input.headerHtml ?? ''}\n${input.bodyHtml ?? ''}\n${input.footerHtml ?? ''}`;
  const referencedFields = extractPlaceholderKeys(combined);

  const missingReferencedFields = referencedFields.filter((key) => !values[key]?.trim());
  const requiredSet = new Set<DocumentDynamicFieldKey>(input.requiredFields ?? []);
  const missingRequiredFields = Array.from(requiredSet).filter((key) => !values[key]?.trim());

  const replacePlaceholders = (rawHtml: string): string => {
    const substituted = (rawHtml ?? '').replace(/\{\{\s*([a-z0-9_.]+)\s*\}\}/gi, (full, rawKey: string) => {
      const key = rawKey.toLowerCase();
      if (!DYNAMIC_FIELD_KEY_SET.has(key)) return full;
      const val = values[key as DocumentDynamicFieldKey]?.trim();
      if (!val) {
        return `[PENDENTE: ${key}]`;
      }
      return escapeHtmlText(val);
    });
    return sanitizeDocumentHtml(substituted);
  };

  return {
    values,
    referencedFields,
    missingReferencedFields,
    missingRequiredFields,
    resolvedHeaderHtml: replacePlaceholders(input.headerHtml),
    resolvedBodyHtml: replacePlaceholders(input.bodyHtml),
    resolvedFooterHtml: replacePlaceholders(input.footerHtml),
  };
}

/**
 * Gera tabela HTML sanitizada para prescrição manual.
 * Regra obrigatória (v0.12.2): usa exclusivamente os dados informados manualmente
 * pelo profissional — nunca sugere medicamentos, doses, frequências ou durações.
 */
export function buildManualPrescriptionHtml(items: PrescriptionItem[]): string {
  if (!items || items.length === 0) {
    return '<p><em>Nenhum item de prescrição informado manualmente até o momento.</em></p>';
  }

  const rows = items
    .map((item, idx) => {
      const med = escapeHtmlText(item.medication.trim());
      const form = escapeHtmlText(item.formulation.trim() || '—');
      const conc = escapeHtmlText(item.concentration.trim() || '—');
      const dose = escapeHtmlText(item.dose.trim() || '—');
      const route = escapeHtmlText(item.route.trim() || '—');
      const freq = escapeHtmlText(item.frequency.trim() || '—');
      const dur = escapeHtmlText(item.duration.trim() || '—');
      const qty = escapeHtmlText(item.quantity.trim() || '—');
      const instr = escapeHtmlText(item.instructions.trim() || '—');
      return `<tr><td>${idx + 1}</td><td><strong>${med}</strong><br />Forma: ${form} | Conc.: ${conc}</td><td>Dose: ${dose}<br />Via: ${route}<br />Freq.: ${freq}</td><td>Duração: ${dur}<br />Qtd.: ${qty}</td><td>${instr}</td></tr>`;
    })
    .join('');

  return sanitizeDocumentHtml(
    `<h3>Itens da Prescrição Manual (Preenchimento Exclusivo do Profissional)</h3><table><thead><tr><th>#</th><th>Medicamento / Forma / Concentração</th><th>Posologia (Dose / Via / Frequência)</th><th>Duração / Quantidade</th><th>Orientações ao Paciente</th></tr></thead><tbody>${rows}</tbody></table>`
  );
}

/**
 * Monta o corpo HTML estruturado de um Termo de Consentimento Informado ou
 * Autorização Independente a partir das seções preenchidas/revisadas pelo profissional.
 */
export function buildConsentDocumentHtml(input: {
  title: string;
  scope: AuthorizationScopeKind;
  sections: ConsentStructuredSections;
  imageUseDetails?: ImageUseAuthorizationDetails;
}): string {
  const s = input.sections;
  const sectionBlock = (heading: string, content: string): string => {
    const clean = content.trim();
    return `<h3>${escapeHtmlText(heading)}</h3><p>${escapeHtmlText(
      clean || '[A ser preenchido e revisado manualmente pelo profissional]'
    )}</p>`;
  };

  const parts: string[] = [
    `<h2>${escapeHtmlText(input.title)}</h2>`,
    `<p><strong>Escopo independente:</strong> ${escapeHtmlText(describeAuthorizationScope(input.scope))}</p>`,
    `<p><strong>Paciente:</strong> {{paciente.nome}} (Código: {{paciente.codigo}}) | <strong>Responsável legal:</strong> {{responsavel_legal.nome}}</p>`,
    `<p><strong>Profissional responsável:</strong> {{profissional.nome}} — {{profissional.conselho}} {{profissional.registro}} | <strong>Unidade:</strong> {{clinica.nome}}</p>`,
  ];

  if (input.scope === 'image_use_authorization' && input.imageUseDetails) {
    const d = input.imageUseDetails;
    parts.push(
      `<h3>Finalidades Independentes de Uso de Imagem (Sem Vínculo Obrigatório ao Atendimento)</h3>`,
      `<ul>`,
      `<li>Registro clínico interno no prontuário: <strong>${d.internalClinicalRecord ? 'Autorizado' : 'Não autorizado'}</strong></li>`,
      `<li>Uso científico / ensino acadêmico: <strong>${d.scientificEducation ? 'Autorizado' : 'Não autorizado'}</strong></li>`,
      `<li>Comunicação institucional / divulgação: <strong>${d.institutionalCommunication ? 'Autorizado' : 'Não autorizado'}</strong></li>`,
      `<li>Restrição de anonimização obrigatória: <strong>${d.anonymizedOnly ? 'Sim (somente sem identificação)' : 'Conforme descrito nas observações'}</strong></li>`,
      `</ul>`
    );
    if (d.notes?.trim()) {
      parts.push(`<p><strong>Observações específicas:</strong> ${escapeHtmlText(d.notes.trim())}</p>`);
    }
  }

  parts.push(
    sectionBlock('1. Procedimento ou finalidade proposta', s.proposedProcedure),
    sectionBlock('2. Objetivos', s.objectives),
    sectionBlock('3. Benefícios esperados', s.expectedBenefits),
    sectionBlock('4. Riscos, desconfortos e intercorrências esclarecidos', s.disclosedRisks),
    sectionBlock('5. Alternativas discutidas', s.alternatives),
    sectionBlock('6. Limitações e condições de acompanhamento', s.limitations),
    sectionBlock('7. Orientações e direito de revogação', s.instructions),
    sectionBlock('8. Campos de ciência e assinatura (uso impresso / demonstrativo)', s.signaturePlaceholders),
    `<p><em>Nota operacional: a existência deste documento demonstrativo não implica aptidão cirúrgica, compreensão validada do paciente nem assinatura eletrônica com validade jurídica.</em></p>`
  );

  return sanitizeDocumentHtml(parts.join(''));
}

export function describeAuthorizationScope(scope: AuthorizationScopeKind): string {
  switch (scope) {
    case 'clinical_informed_consent':
      return 'Consentimento informado clínico (exclusivo para o procedimento/tratamento descrito)';
    case 'service_agreement':
      return 'Contrato de prestação de serviços (condições assistenciais e comerciais)';
    case 'administrative_authorization':
      return 'Autorização administrativa independente';
    case 'image_use_authorization':
      return 'Autorização independente de uso de imagem (opcional e revogável separadamente)';
    case 'communication_preference':
      return 'Preferência independente de comunicação do paciente';
    case 'data_processing_authorization':
      return 'Autorização independente de tratamento de dados (ambiente demonstrativo)';
  }
}

/**
 * Mapeia categoria + subtipo para o campo legado `documentType` mantendo total
 * retrocompatibilidade com Package 019-A e filtros anteriores.
 */
export function inferLegacyDocumentType(
  category: DocumentCategory,
  subtype?: DocumentSubtype
): 'atestado_demo' | 'declaracao_demo' | 'relatorio_demo' | 'termo_demo' | 'outro' {
  if (category === 'service_agreement') return 'termo_demo';
  if (
    category === 'informed_consent' ||
    category === 'image_use_authorization' ||
    category === 'administrative_authorization' ||
    category === 'communication_preference' ||
    category === 'data_processing_authorization'
  ) {
    return 'termo_demo';
  }
  switch (subtype) {
    case 'atestado_medico':
    case 'atestado_odontologico':
      return 'atestado_demo';
    case 'declaracao_comparecimento':
      return 'declaracao_demo';
    case 'relatorio_clinico':
    case 'relatorio_cirurgico':
    case 'resumo_clinico':
      return 'relatorio_demo';
    default:
      return 'outro';
  }
}

/**
 * Mapeia categoria de documento para escopo de autorização independente,
 * garantindo que escopos distintos jamais sejam fundidos em um único consentimento.
 */
export function resolveAuthorizationScopeForCategory(
  category: DocumentCategory
): AuthorizationScopeKind | null {
  switch (category) {
    case 'informed_consent':
      return 'clinical_informed_consent';
    case 'service_agreement':
      return 'service_agreement';
    case 'administrative_authorization':
      return 'administrative_authorization';
    case 'image_use_authorization':
      return 'image_use_authorization';
    case 'communication_preference':
      return 'communication_preference';
    case 'data_processing_authorization':
      return 'data_processing_authorization';
    default:
      return null;
  }
}

/**
 * Valida a separação estrita entre consentimento clínico, contrato e autorizações independentes.
 */
export function validateConsentAndAuthorizationSeparation(input: {
  category: DocumentCategory;
  consentSections?: ConsentDocumentSnapshot;
}): { ok: boolean; error?: string } {
  const expectedScope = resolveAuthorizationScopeForCategory(input.category);
  if (!expectedScope || input.category === 'service_agreement') {
    return { ok: true };
  }
  if (!input.consentSections) {
    return {
      ok: false,
      error: 'Consentimentos e autorizações exigem estrutura separada com revisão profissional.',
    };
  }
  if (input.consentSections.authorizationScope !== expectedScope) {
    return {
      ok: false,
      error: `Escopo incompatível: a categoria "${input.category}" exige escopo "${expectedScope}" separado e não pode ser mesclada a outro consentimento.`,
    };
  }
  if (input.category === 'informed_consent' && input.consentSections.imageUseDetails) {
    return {
      ok: false,
      error:
        'Autorização de uso de imagem não pode ser mesclada ao termo de consentimento clínico. Crie um documento independente de uso de imagem.',
    };
  }
  return { ok: true };
}

export interface BuildServiceAgreementSnapshotInput {
  providerKind: 'independent_professional' | 'clinic_organization';
  professional: Professional;
  clinic: Clinic;
  organization: Organization;
  patient: Patient;
  serviceLocation?: ServiceLocation;
  attendanceLocationNameOverride?: string;
  attendanceLocationOwnerOverride?: string;
  legalGuardianName?: string;
  legalGuardianDocumentDemo?: string;
  legalGuardianContact?: string;
  financialGuardianName?: string;
  financialGuardianDocumentDemo?: string;
  financialGuardianContact?: string;
  financialGuardianRelation?: string;
  budget?: Budget;
  treatmentPlan?: TreatmentPlan;
  /** Permite aceite parcial selecionando apenas itens específicos do orçamento aceito. */
  selectedBudgetItemIds?: string[];
  manualProcedures?: ServiceAgreementProcedureSnapshot[];
  extraDiscountCents?: number;
  initialPaymentCents?: number;
  installmentCount?: number;
  firstDueDate?: string;
  paymentConditionsSummary?: string;
  customClauses?: string;
  effectiveStartDate?: string;
  effectiveEndDate?: string;
}

/**
 * Constrói um snapshot histórico completo e imutável de contrato de prestação de serviços
 * a partir de um orçamento aceito (total ou parcial) e/ou plano de tratamento.
 * Nunca cria contas a receber nem altera movimentações financeiras.
 */
export function buildServiceAgreementSnapshotFromBudget(
  input: BuildServiceAgreementSnapshotInput
): { ok: boolean; snapshot?: ServiceAgreementSnapshot; error?: string } {
  if (input.budget && input.budget.supersededByBudgetId) {
    return {
      ok: false,
      error:
        'Esta versão histórica do orçamento foi substituída por uma revisão posterior e não pode originar contrato.',
    };
  }
  if (input.budget && input.budget.status !== 'aceito') {
    return {
      ok: false,
      error: 'Apenas orçamentos com situação "aceito" podem originar um contrato de prestação de serviços.',
    };
  }

  let procedures: ServiceAgreementProcedureSnapshot[] = [];
  let isPartialAcceptance = false;
  let frozenPartialGlobalDiscountCents = 0;

  if (input.budget) {
    const allItems = input.budget.items;
    const budgetAcceptedSet =
      input.budget.acceptedItemIds && input.budget.acceptedItemIds.length > 0
        ? new Set(input.budget.acceptedItemIds)
        : null;

    if (
      budgetAcceptedSet &&
      input.selectedBudgetItemIds &&
      input.selectedBudgetItemIds.length > 0
    ) {
      const unacceptedId = input.selectedBudgetItemIds.find((id) => !budgetAcceptedSet.has(id));
      if (unacceptedId) {
        return {
          ok: false,
          error:
            'Não é permitido incluir no contrato itens que não constam no aceite registrado do orçamento.',
        };
      }
    }

    const effectiveSelectedSet =
      input.selectedBudgetItemIds && input.selectedBudgetItemIds.length > 0
        ? new Set(input.selectedBudgetItemIds)
        : budgetAcceptedSet;

    const chosenItems = effectiveSelectedSet
      ? allItems.filter((item) => effectiveSelectedSet.has(item.id))
      : allItems;

    if (chosenItems.length === 0) {
      return {
        ok: false,
        error: 'Selecione ao menos um procedimento aceito do orçamento para compor o contrato.',
      };
    }

    isPartialAcceptance =
      Boolean(input.budget.partialAcceptance) || chosenItems.length < allItems.length;
    procedures = chosenItems.map((item) => ({
      itemId: item.id,
      procedureId: item.procedureId,
      name: item.nameSnapshot,
      quantity: item.quantity,
      unitPriceCents: item.unitPriceCents,
      discountCents: item.discountCents,
      totalCents: item.totalCents,
    }));

    // When generating from the exact frozen partial acceptance set, preserve its exact proportional global discount
    const matchesExactAcceptedSet =
      Boolean(budgetAcceptedSet) &&
      chosenItems.length === budgetAcceptedSet!.size &&
      chosenItems.every((it) => budgetAcceptedSet!.has(it.id));
    if (
      matchesExactAcceptedSet &&
      input.budget.acceptedSubtotalCents !== undefined &&
      input.budget.acceptedTotalCents !== undefined
    ) {
      const itemsDisc = chosenItems.reduce((sum, it) => sum + it.discountCents, 0);
      const totalAcceptedDisc =
        input.budget.acceptedDiscountCents ??
        Math.max(0, input.budget.acceptedSubtotalCents - input.budget.acceptedTotalCents);
      frozenPartialGlobalDiscountCents = Math.max(0, totalAcceptedDisc - itemsDisc);
    }
  } else if (input.manualProcedures && input.manualProcedures.length > 0) {
    procedures = input.manualProcedures.map((item) => ({ ...item }));
  } else if (input.treatmentPlan && input.treatmentPlan.stages.length > 0) {
    procedures = input.treatmentPlan.stages.map((stage) => ({
      itemId: stage.id,
      procedureId: stage.procedureId,
      name: stage.procedureNameSnapshot || stage.title,
      stageTitle: stage.title,
      quantity: 1,
      unitPriceCents: 0,
      discountCents: 0,
      totalCents: 0,
    }));
  }

  const subtotalCents = procedures.reduce((acc, item) => acc + item.unitPriceCents * item.quantity, 0);
  const itemsDiscountCents = procedures.reduce((acc, item) => acc + item.discountCents, 0);
  const budgetGlobalDiscount =
    input.budget && !isPartialAcceptance
      ? input.budget.globalDiscountCents
      : frozenPartialGlobalDiscountCents;
  const extraDiscountCents = Math.max(0, Math.round(input.extraDiscountCents ?? 0));
  const totalDiscountCents = Math.min(
    subtotalCents,
    itemsDiscountCents + budgetGlobalDiscount + extraDiscountCents
  );
  const contractedTotalCents = Math.max(0, subtotalCents - totalDiscountCents);

  const initialPaymentCents = Math.min(
    contractedTotalCents,
    Math.max(0, Math.round(input.initialPaymentCents ?? 0))
  );
  const remainingCents = Math.max(0, contractedTotalCents - initialPaymentCents);
  const installmentCount = remainingCents > 0 ? Math.max(1, Math.min(36, Math.round(input.installmentCount ?? 1))) : 0;

  const installmentPlan: ServiceAgreementInstallmentPlanItem[] = [];
  const startDue = input.firstDueDate || input.effectiveStartDate || getTodayIsoDate();

  if (installmentCount > 0 && remainingCents > 0) {
    const baseAmount = Math.floor(remainingCents / installmentCount);
    const remainder = remainingCents - baseAmount * installmentCount;
    for (let idx = 0; idx < installmentCount; idx += 1) {
      installmentPlan.push({
        number: idx + 1,
        dueDate: addMonthsIso(startDue, idx),
        amountCents: baseAmount + (idx === 0 ? remainder : 0),
      });
    }
  }

  const serviceProviderName =
    input.providerKind === 'independent_professional'
      ? input.professional.name
      : input.clinic.tradeName || input.clinic.name;
  const serviceProviderRegistration =
    input.providerKind === 'independent_professional'
      ? `${input.professional.council} ${input.professional.registrationNumber}`
      : input.organization.name;

  const attendanceLocationName =
    input.attendanceLocationNameOverride?.trim() ||
    input.serviceLocation?.name ||
    input.clinic.tradeName ||
    input.clinic.name;
  const attendanceLocationOwnerName =
    input.attendanceLocationOwnerOverride?.trim() ||
    input.organization.name ||
    input.clinic.name;

  const locationDiffersFromProvider =
    input.providerKind === 'independent_professional' ||
    attendanceLocationOwnerName.toLowerCase() !== serviceProviderName.toLowerCase();

  const autoPaymentSummary = (() => {
    if (input.paymentConditionsSummary?.trim()) return input.paymentConditionsSummary.trim();
    const parts: string[] = [];
    if (initialPaymentCents > 0) {
      parts.push(`Entrada de ${formatCentsBRL(initialPaymentCents)}`);
    }
    if (installmentCount > 0 && installmentPlan.length > 0) {
      parts.push(
        `${installmentCount} parcela(s) a partir de ${formatIsoDatePtBr(installmentPlan[0].dueDate)}`
      );
    }
    if (parts.length === 0) {
      parts.push(`Valor total de ${formatCentsBRL(contractedTotalCents)} conforme acordado entre as partes`);
    }
    return parts.join(' + ');
  })();

  const snapshot: ServiceAgreementSnapshot = {
    providerKind: input.providerKind,
    serviceProviderName,
    serviceProviderRegistration,
    attendanceLocationId: input.serviceLocation?.id,
    attendanceLocationName,
    attendanceLocationOwnerName,
    locationDiffersFromProvider,
    patientName: input.patient.fullName,
    legalGuardianName:
      input.legalGuardianName?.trim() ||
      input.budget?.legalGuardianName?.trim() ||
      input.patient.guardianName?.trim() ||
      undefined,
    legalGuardianDocumentDemo:
      input.legalGuardianDocumentDemo?.trim() ||
      input.budget?.legalGuardianDocumentDemo?.trim() ||
      undefined,
    legalGuardianContact:
      input.legalGuardianContact?.trim() ||
      input.budget?.legalGuardianContact?.trim() ||
      input.patient.guardianContact?.trim() ||
      undefined,
    financialGuardianName:
      input.financialGuardianName?.trim() ||
      input.budget?.financialResponsibleName?.trim() ||
      undefined,
    financialGuardianDocumentDemo:
      input.financialGuardianDocumentDemo?.trim() ||
      input.budget?.financialResponsibleDocumentDemo?.trim() ||
      undefined,
    financialGuardianContact:
      input.financialGuardianContact?.trim() ||
      input.budget?.financialResponsibleContact?.trim() ||
      undefined,
    financialGuardianRelation:
      input.financialGuardianRelation?.trim() ||
      input.budget?.financialResponsibleRelation?.trim() ||
      undefined,
    sourceBudgetId: input.budget?.id,
    sourceBudgetCodeSnapshot: input.budget?.code,
    sourceTreatmentPlanId: input.treatmentPlan?.id ?? input.budget?.treatmentPlanId,
    sourceTreatmentPlanTitleSnapshot: input.treatmentPlan?.title,
    isPartialAcceptance,
    acceptedProcedureSnapshots: procedures,
    subtotalCents,
    discountCents: totalDiscountCents,
    contractedTotalCents,
    initialPaymentCents,
    installmentCount,
    installmentPlan,
    paymentConditionsSummary: autoPaymentSummary,
    customClauses: input.customClauses?.trim() || '',
    effectiveStartDate: input.effectiveStartDate || getTodayIsoDate(),
    effectiveEndDate: input.effectiveEndDate?.trim() || undefined,
    doesNotGenerateReceivableAutomatically: true,
  };

  return { ok: true, snapshot };
}

/**
 * Gera tabela HTML sanitizada do quadro resumo financeiro/procedimentos do contrato.
 */
export function buildServiceAgreementSummaryTableHtml(snapshot: ServiceAgreementSnapshot): string {
  const rows = snapshot.acceptedProcedureSnapshots
    .map(
      (item) =>
        `<tr><td>${escapeHtmlText(item.name)}</td><td>${item.quantity}</td><td>${escapeHtmlText(
          formatCentsBRL(item.unitPriceCents)
        )}</td><td>${escapeHtmlText(formatCentsBRL(item.discountCents))}</td><td><strong>${escapeHtmlText(
          formatCentsBRL(item.totalCents)
        )}</strong></td></tr>`
    )
    .join('');

  const installmentsHtml =
    snapshot.installmentPlan.length > 0
      ? `<ul>${snapshot.installmentPlan
          .map(
            (inst) =>
              `<li>Parcela ${inst.number}/${snapshot.installmentCount}: vencimento previsto em ${escapeHtmlText(
                formatIsoDatePtBr(inst.dueDate)
              )} — ${escapeHtmlText(formatCentsBRL(inst.amountCents))}</li>`
          )
          .join('')}</ul>`
      : '<p>Sem parcelamento adicional especificado.</p>';

  const providerNote = snapshot.locationDiffersFromProvider
    ? `<p><strong>Distinção entre prestador e local físico:</strong> o prestador contratado é <strong>${escapeHtmlText(
        snapshot.serviceProviderName
      )}</strong> (${escapeHtmlText(
        snapshot.serviceProviderRegistration || 'registro demonstrativo'
      )}), enquanto o local físico de atendimento (<strong>${escapeHtmlText(
        snapshot.attendanceLocationName
      )}</strong>) pertence/é administrado por <strong>${escapeHtmlText(
        snapshot.attendanceLocationOwnerName
      )}</strong>.</p>`
    : `<p><strong>Prestador e local de atendimento:</strong> ${escapeHtmlText(
        snapshot.serviceProviderName
      )} — ${escapeHtmlText(snapshot.attendanceLocationName)}.</p>`;

  const guardiansHtml = [
    snapshot.legalGuardianName
      ? `<p><strong>Responsável legal:</strong> ${escapeHtmlText(snapshot.legalGuardianName)}${
          snapshot.legalGuardianContact ? ` — Contato: ${escapeHtmlText(snapshot.legalGuardianContact)}` : ''
        }</p>`
      : '',
    snapshot.financialGuardianName
      ? `<p><strong>Responsável financeiro:</strong> ${escapeHtmlText(snapshot.financialGuardianName)}${
          snapshot.financialGuardianRelation ? ` (${escapeHtmlText(snapshot.financialGuardianRelation)})` : ''
        }${
          snapshot.financialGuardianContact
            ? ` — Contato: ${escapeHtmlText(snapshot.financialGuardianContact)}`
            : ''
        }</p>`
      : '',
  ]
    .filter(Boolean)
    .join('');

  return sanitizeDocumentHtml(
    `${providerNote}${guardiansHtml}<h3>Procedimentos e Valores Contratados${
      snapshot.isPartialAcceptance ? ' (Aceite Parcial do Orçamento)' : ''
    }</h3><table><thead><tr><th>Procedimento / Etapa</th><th>Qtd.</th><th>Unitário</th><th>Desconto</th><th>Subtotal</th></tr></thead><tbody>${rows}</tbody></table><p><strong>Subtotal:</strong> ${escapeHtmlText(
      formatCentsBRL(snapshot.subtotalCents)
    )} | <strong>Desconto total:</strong> ${escapeHtmlText(
      formatCentsBRL(snapshot.discountCents)
    )} | <strong>Total contratado:</strong> ${escapeHtmlText(
      formatCentsBRL(snapshot.contractedTotalCents)
    )}</p><p><strong>Condições de pagamento:</strong> ${escapeHtmlText(
      snapshot.paymentConditionsSummary
    )}</p>${installmentsHtml}${
      snapshot.customClauses
        ? `<h3>Cláusulas Específicas</h3><p>${escapeHtmlText(snapshot.customClauses)}</p>`
        : ''
    }<p><em>Modelo contratual ilustrativo e substituível por minuta jurídica própria. Este documento demonstrativo não possui validade jurídica homologada e não gera lançamentos financeiros automáticos.</em></p>`
  );
}

function addMonthsIso(isoDate: string, monthsToAdd: number): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return getTodayIsoDate();
  const [year, month, day] = parts;
  const target = new Date(Date.UTC(year, month - 1 + monthsToAdd, Math.min(day, 28)));
  const y = target.getUTCFullYear();
  const m = String(target.getUTCMonth() + 1).padStart(2, '0');
  const d = String(target.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
