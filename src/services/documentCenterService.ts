import {
  canAmendClinicalDocument,
  canCancelClinicalDocument,
  canDeleteClinicalDocumentDraft,
  canEditClinicalDocumentDraft,
  canFinalizeClinicalDocumentDraft,
  validateClinicalDocumentDraftInput,
  validateDocumentGuardianAndFinancialResponsibility,
} from '@/src/domain/documentCenterRules';
import {
  extractPlainTextFromHtml,
  plainTextToSanitizedHtml,
  sanitizeDocumentHtml,
} from '@/src/domain/documentSanitizer';
import {
  buildConsentDocumentHtml,
  buildManualPrescriptionHtml,
  buildServiceAgreementSnapshotFromBudget,
  buildServiceAgreementSummaryTableHtml,
  inferLegacyDocumentType,
  resolveAuthorizationScopeForCategory,
  resolveDocumentDynamicFields,
  validateConsentAndAuthorizationSeparation,
} from '@/src/domain/documentTemplateRules';
import {
  createDocumentAuditEvent,
  invalidateSignatureRequestForDocumentAmendment,
} from '@/src/domain/documentSignatureAndControlRules';
import type { PermissionCode } from '@/shared/authContracts';
import { getIncompatibleCrossModuleWriteError } from '@/src/lib/persistenceMode';
import { generateUuid } from '@/src/lib/uuid';
import { clinicStoreRepository } from '@/src/repositories/persistenceAdapter';
import {
  DEMO_DOCUMENT_DISCLAIMER,
  type AuthorizationScopeKind,
  type ClinicalDocumentRecord,
  type ConsentDocumentSnapshot,
  type ConsentStructuredSections,
  type DocumentAuditEvent,
  type DocumentAuthorizationRevocation,
  type DocumentCategory,
  type DocumentDynamicFieldKey,
  type DocumentSubtype,
  type DocumentTemplate,
  type EntityId,
  type PrescriptionItem,
  type ProfessionalDocumentIdentificationSnapshot,
  type RepositoryResult,
  type ServiceAgreementProcedureSnapshot,
  type ServiceAgreementSnapshot,
  type StorageSchemaV1,
} from '@/src/types/models';

export interface CreateDocumentCenterInput {
  patientId: EntityId;
  professionalId: EntityId;
  appointmentId?: EntityId;
  clinicalNoteId?: EntityId;
  serviceLocationId?: EntityId;
  title: string;
  documentType?: ClinicalDocumentRecord['documentType'];
  content: string;
  finalize: boolean;
  // Pacote 019 — Parte 1/2 (opcionais, 100% retrocompatíveis)
  category?: DocumentCategory;
  subtype?: DocumentSubtype;
  templateId?: EntityId;
  headerHtml?: string;
  bodyHtml?: string;
  footerHtml?: string;
  showOrganizationLogo?: boolean;
  logoLabel?: string;
  requiredFields?: DocumentDynamicFieldKey[];
  legalGuardianNameSnapshot?: string;
  legalGuardianContactSnapshot?: string;
  financialGuardianNameSnapshot?: string;
  financialGuardianContactSnapshot?: string;
  treatmentPlanId?: EntityId;
  budgetId?: EntityId;
  surgicalCaseId?: EntityId;
  prescriptionItems?: PrescriptionItem[];
  serviceAgreement?: ServiceAgreementSnapshot;
  consentSections?: ConsentDocumentSnapshot;
  finalizedByName?: string;
  effectivePermissions?: readonly PermissionCode[];
}

export interface UpdateDocumentDraftInput {
  professionalId: EntityId;
  appointmentId?: EntityId;
  clinicalNoteId?: EntityId;
  serviceLocationId?: EntityId;
  title: string;
  documentType?: ClinicalDocumentRecord['documentType'];
  content: string;
  finalize?: boolean;
  category?: DocumentCategory;
  subtype?: DocumentSubtype;
  templateId?: EntityId;
  headerHtml?: string;
  bodyHtml?: string;
  footerHtml?: string;
  showOrganizationLogo?: boolean;
  logoLabel?: string;
  requiredFields?: DocumentDynamicFieldKey[];
  legalGuardianNameSnapshot?: string;
  legalGuardianContactSnapshot?: string;
  financialGuardianNameSnapshot?: string;
  financialGuardianContactSnapshot?: string;
  treatmentPlanId?: EntityId;
  budgetId?: EntityId;
  surgicalCaseId?: EntityId;
  prescriptionItems?: PrescriptionItem[];
  serviceAgreement?: ServiceAgreementSnapshot;
  consentSections?: ConsentDocumentSnapshot;
  finalizedByName?: string;
  effectivePermissions?: readonly PermissionCode[];
}

export interface CreateDocumentTemplateInput {
  name: string;
  category: DocumentCategory;
  subtype: DocumentSubtype;
  professionalId?: EntityId;
  specialty?: string;
  description?: string;
  isIllustrative?: boolean;
  headerHtml: string;
  bodyHtml: string;
  footerHtml: string;
  showOrganizationLogo?: boolean;
  logoLabel?: string;
  requiredFields?: DocumentDynamicFieldKey[];
  consentSections?: ConsentStructuredSections;
  createdByName?: string;
  effectivePermissions?: readonly PermissionCode[];
}

export interface UpdateDocumentTemplateInput {
  name: string;
  specialty?: string;
  professionalId?: EntityId;
  description?: string;
  headerHtml: string;
  bodyHtml: string;
  footerHtml: string;
  showOrganizationLogo?: boolean;
  logoLabel?: string;
  requiredFields?: DocumentDynamicFieldKey[];
  consentSections?: ConsentStructuredSections;
  effectivePermissions?: readonly PermissionCode[];
}

export interface CreateAmendmentInput {
  title?: string;
  amendmentReason: string;
  professionalId?: EntityId;
  headerHtml?: string;
  bodyHtml?: string;
  footerHtml?: string;
  content?: string;
  serviceAgreement?: ServiceAgreementSnapshot;
  consentSections?: ConsentDocumentSnapshot;
  finalize?: boolean;
  finalizedByName?: string;
  effectivePermissions?: readonly PermissionCode[];
}

export interface CancelDocumentInput {
  reason: string;
  canceledByName?: string;
  effectivePermissions?: readonly PermissionCode[];
}

export interface CreateServiceAgreementInput {
  patientId: EntityId;
  professionalId: EntityId;
  templateId?: EntityId;
  subtype?: DocumentSubtype;
  title: string;
  providerKind: 'independent_professional' | 'clinic_organization';
  serviceLocationId?: EntityId;
  attendanceLocationNameOverride?: string;
  attendanceLocationOwnerOverride?: string;
  legalGuardianName?: string;
  legalGuardianDocumentDemo?: string;
  legalGuardianContact?: string;
  financialGuardianName?: string;
  financialGuardianDocumentDemo?: string;
  financialGuardianContact?: string;
  financialGuardianRelation?: string;
  budgetId?: EntityId;
  treatmentPlanId?: EntityId;
  selectedBudgetItemIds?: EntityId[];
  manualProcedures?: ServiceAgreementProcedureSnapshot[];
  extraDiscountCents?: number;
  initialPaymentCents?: number;
  installmentCount?: number;
  firstDueDate?: string;
  paymentConditionsSummary?: string;
  customClauses?: string;
  effectiveStartDate?: string;
  effectiveEndDate?: string;
  headerHtml?: string;
  bodyHtml?: string;
  footerHtml?: string;
  showOrganizationLogo?: boolean;
  logoLabel?: string;
  finalize: boolean;
  finalizedByName?: string;
  effectivePermissions?: readonly PermissionCode[];
}

export interface RevokeDocumentAuthorizationInput {
  reason: string;
  revokedByName: string;
  notes?: string;
  effectivePermissions?: readonly PermissionCode[];
}

function checkDocumentPermission(
  effectivePermissions: readonly PermissionCode[] | undefined,
  requiredAny: readonly PermissionCode[],
  deniedMessage: string
): string | null {
  if (!effectivePermissions) return null;
  if (requiredAny.some((perm) => effectivePermissions.includes(perm))) {
    return null;
  }
  return deniedMessage;
}

function validateDocumentLinks(
  store: StorageSchemaV1,
  links: {
    patientId: EntityId;
    professionalId: EntityId;
    appointmentId?: EntityId;
    clinicalNoteId?: EntityId;
    serviceLocationId?: EntityId;
    treatmentPlanId?: EntityId;
    budgetId?: EntityId;
    surgicalCaseId?: EntityId;
    templateId?: EntityId;
  }
): string | null {
  const orgId = store.selectedOrganizationId;
  const clinicId = store.selectedClinicId;

  const patient = store.patients.find((p) => p.id === links.patientId);
  if (!patient) {
    return 'Paciente não encontrado.';
  }
  if (patient.organizationId !== orgId || patient.clinicId !== clinicId) {
    return 'O paciente selecionado não pertence à organização/clínica ativa.';
  }

  const professional = store.professionals.find((p) => p.id === links.professionalId);
  if (!professional) {
    return 'Profissional responsável não encontrado.';
  }
  if (professional.organizationId !== orgId || professional.clinicId !== clinicId) {
    return 'O profissional selecionado não pertence à organização/clínica ativa.';
  }

  if (links.appointmentId) {
    const appointment = store.appointments.find((a) => a.id === links.appointmentId);
    if (!appointment) {
      return 'Atendimento vinculado não encontrado.';
    }
    if (appointment.organizationId !== orgId || appointment.clinicId !== clinicId) {
      return 'O atendimento vinculado não pertence à organização/clínica ativa.';
    }
    if (appointment.patientId !== links.patientId) {
      return 'O atendimento vinculado pertence a outro paciente e não pode ser associado a este documento.';
    }
  }

  if (links.clinicalNoteId) {
    const note = (store.clinicalNotes ?? []).find((n) => n.id === links.clinicalNoteId);
    if (!note) {
      return 'Registro clínico (evolução) vinculado não encontrado.';
    }
    if (note.organizationId !== orgId || note.clinicId !== clinicId) {
      return 'O registro clínico vinculado não pertence à organização/clínica ativa.';
    }
    if (note.patientId !== links.patientId) {
      return 'O registro clínico vinculado pertence a outro paciente e não pode ser associado a este documento.';
    }
  }

  if (links.serviceLocationId) {
    const loc = (store.serviceLocations ?? []).find((l) => l.id === links.serviceLocationId);
    if (!loc) {
      return 'Local de atendimento selecionado não encontrado.';
    }
    if (loc.organizationId !== orgId) {
      return 'O local de atendimento selecionado não pertence à organização ativa.';
    }
  }

  if (links.treatmentPlanId) {
    const plan = (store.treatmentPlans ?? []).find((p) => p.id === links.treatmentPlanId);
    if (!plan) {
      return 'Plano de tratamento vinculado não encontrado.';
    }
    if (plan.organizationId !== orgId || plan.clinicId !== clinicId) {
      return 'O plano de tratamento vinculado não pertence à organização/clínica ativa.';
    }
    if (plan.patientId !== links.patientId) {
      return 'O plano de tratamento vinculado pertence a outro paciente.';
    }
  }

  if (links.budgetId) {
    const budget = (store.budgets ?? []).find((b) => b.id === links.budgetId);
    if (!budget) {
      return 'Orçamento vinculado não encontrado.';
    }
    if (budget.organizationId !== orgId || budget.clinicId !== clinicId) {
      return 'O orçamento vinculado não pertence à organização/clínica ativa.';
    }
    if (budget.patientId !== links.patientId) {
      return 'O orçamento vinculado pertence a outro paciente.';
    }
  }

  if (links.surgicalCaseId) {
    const sc = (store.surgicalCases ?? []).find((c) => c.id === links.surgicalCaseId);
    if (!sc) {
      return 'Caso cirúrgico vinculado não encontrado.';
    }
    if (sc.organizationId !== orgId || sc.clinicId !== clinicId) {
      return 'O caso cirúrgico vinculado não pertence à organização/clínica ativa.';
    }
    if (sc.patientId !== links.patientId) {
      return 'O caso cirúrgico vinculado pertence a outro paciente.';
    }
  }

  if (links.templateId) {
    const tpl = (store.documentTemplates ?? []).find((t) => t.id === links.templateId);
    if (!tpl) {
      return 'Modelo de documento selecionado não encontrado.';
    }
    if (tpl.organizationId !== orgId || tpl.clinicId !== clinicId) {
      return 'O modelo de documento selecionado não pertence à organização/clínica ativa.';
    }
  }

  return null;
}

function findDocumentReferencesError(
  store: StorageSchemaV1,
  documentId: EntityId
): string | null {
  const linkedCase = (store.surgicalCases ?? []).find((c) =>
    (c.linkedDocumentIds ?? []).includes(documentId)
  );
  if (linkedCase) {
    return `Este rascunho está vinculado ao caso cirúrgico ${linkedCase.code} e não pode ser excluído.`;
  }

  const linkedAuth = (store.authorizationRequests ?? []).find((a) =>
    (a.relatedDocumentIds ?? []).includes(documentId)
  );
  if (linkedAuth) {
    return 'Este rascunho está referenciado em uma solicitação de autorização de convênio e não pode ser excluído.';
  }

  const linkedGuide = (store.insuranceGuides ?? []).find((g) =>
    (g.relatedDocumentIds ?? []).includes(documentId)
  );
  if (linkedGuide) {
    return `Este rascunho está referenciado na guia ${linkedGuide.guideNumber} e não pode ser excluído.`;
  }

  const linkedAppeal = (store.glosaAppeals ?? []).find((a) =>
    (a.relatedDocumentIds ?? []).includes(documentId)
  );
  if (linkedAppeal) {
    return 'Este rascunho está referenciado em um recurso de glosa e não pode ser excluído.';
  }

  const linkedAmendment = (store.clinicalDocuments ?? []).find(
    (d) => d.amendedDocumentId === documentId
  );
  if (linkedAmendment) {
    return 'Este documento possui aditivos ou novas versões vinculadas e não pode ser excluído.';
  }

  const linkedRevocation = (store.documentRevocations ?? []).find(
    (r) => r.documentId === documentId
  );
  if (linkedRevocation) {
    return 'Este documento possui registro de revogação vinculado e não pode ser excluído.';
  }

  return null;
}

function buildResolvedSnapshotsForDocument(
  store: StorageSchemaV1,
  params: {
    patientId: EntityId;
    professionalId: EntityId;
    appointmentId?: EntityId;
    serviceLocationId?: EntityId;
    treatmentPlanId?: EntityId;
    budgetId?: EntityId;
    template?: DocumentTemplate;
    headerHtml: string;
    bodyHtml: string;
    footerHtml: string;
    requiredFields?: DocumentDynamicFieldKey[];
    legalGuardianName?: string;
    legalGuardianContact?: string;
    financialGuardianName?: string;
    financialGuardianContact?: string;
    serviceAgreement?: ServiceAgreementSnapshot;
  }
) {
  const organization = store.organizations.find((o) => o.id === store.selectedOrganizationId);
  const clinic = store.clinics.find((c) => c.id === store.selectedClinicId);
  const patient = store.patients.find((p) => p.id === params.patientId);
  const professional = store.professionals.find((p) => p.id === params.professionalId);
  const appointment = params.appointmentId
    ? store.appointments.find((a) => a.id === params.appointmentId)
    : undefined;
  const treatmentPlan = params.treatmentPlanId
    ? (store.treatmentPlans ?? []).find((p) => p.id === params.treatmentPlanId)
    : undefined;
  const budget = params.budgetId
    ? (store.budgets ?? []).find((b) => b.id === params.budgetId)
    : undefined;
  const resolvedLocationId =
    params.serviceLocationId ??
    params.serviceAgreement?.attendanceLocationId ??
    appointment?.serviceLocationId;
  const serviceLocation = resolvedLocationId
    ? (store.serviceLocations ?? []).find(
        (l) => l.id === resolvedLocationId && l.organizationId === store.selectedOrganizationId
      )
    : undefined;

  const resolved = resolveDocumentDynamicFields({
    headerHtml: params.headerHtml,
    bodyHtml: params.bodyHtml,
    footerHtml: params.footerHtml,
    requiredFields: params.requiredFields ?? params.template?.requiredFields ?? [],
    context: {
      organization,
      clinic,
      patient,
      professional,
      appointment,
      treatmentPlan,
      budget,
      serviceLocation,
      serviceAgreement: params.serviceAgreement,
      legalGuardianOverride: {
        name: params.legalGuardianName,
        contact: params.legalGuardianContact,
      },
      financialGuardianOverride: {
        name: params.financialGuardianName,
        contact: params.financialGuardianContact,
      },
    },
  });

  const combinedHtml = sanitizeDocumentHtml(
    [resolved.resolvedHeaderHtml, resolved.resolvedBodyHtml, resolved.resolvedFooterHtml]
      .filter(Boolean)
      .join('\n')
  );
  const combinedPlain = extractPlainTextFromHtml(combinedHtml);

  const professionalIdentificationSnapshot: ProfessionalDocumentIdentificationSnapshot | undefined =
    professional
      ? {
          professionalId: professional.id,
          name: professional.name,
          council: professional.council,
          registrationNumber: professional.registrationNumber,
          specialty: professional.specialty,
          serviceLocationId: serviceLocation?.id,
          serviceLocationName:
            serviceLocation?.name ??
            params.serviceAgreement?.attendanceLocationName ??
            clinic?.tradeName ??
            clinic?.name,
        }
      : undefined;

  return {
    resolved,
    combinedHtml,
    combinedPlain,
    patient,
    professional,
    serviceLocation,
    professionalIdentificationSnapshot,
  };
}

function validatePrescriptionItems(
  items?: PrescriptionItem[],
  subtype?: DocumentSubtype
): string | null {
  if (subtype === 'prescricao' && Array.isArray(items) && items.length === 0) {
    return 'Prescrição manual requer ao menos um item preenchido pelo profissional.';
  }
  if (!items) return null;
  for (let idx = 0; idx < items.length; idx += 1) {
    const item = items[idx];
    if (!item.medication?.trim()) {
      return `Item ${idx + 1} da prescrição manual: informe o nome do medicamento manualmente.`;
    }
    if (!item.dose?.trim() || !item.frequency?.trim()) {
      return `Item ${idx + 1} (${item.medication}): informe dose e frequência manualmente.`;
    }
  }
  return null;
}

export const documentCenterService = {
  // =========================================================================
  // LISTAGENS
  // =========================================================================
  async listDocuments(): Promise<RepositoryResult<ClinicalDocumentRecord[]>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const docs = (store.clinicalDocuments ?? []).filter(
      (d) =>
        d.organizationId === store.selectedOrganizationId &&
        d.clinicId === store.selectedClinicId
    );
    return { ok: true, data: docs };
  },

  async listTemplates(options?: {
    includeInactive?: boolean;
    category?: DocumentCategory;
    specialty?: string;
    professionalId?: EntityId;
  }): Promise<RepositoryResult<DocumentTemplate[]>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    let templates = (store.documentTemplates ?? []).filter(
      (t) =>
        t.organizationId === store.selectedOrganizationId &&
        t.clinicId === store.selectedClinicId
    );
    if (!options?.includeInactive) {
      templates = templates.filter((t) => t.active);
    }
    if (options?.category) {
      templates = templates.filter((t) => t.category === options.category);
    }
    if (options?.specialty) {
      const target = options.specialty.trim().toLowerCase();
      templates = templates.filter((t) => (t.specialty ?? '').toLowerCase() === target);
    }
    if (options?.professionalId) {
      templates = templates.filter(
        (t) => !t.professionalId || t.professionalId === options.professionalId
      );
    }
    return { ok: true, data: templates };
  },

  async listRevocations(documentId?: EntityId): Promise<RepositoryResult<DocumentAuthorizationRevocation[]>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const revocations = (store.documentRevocations ?? []).filter(
      (r) =>
        r.organizationId === store.selectedOrganizationId &&
        r.clinicId === store.selectedClinicId &&
        (!documentId || r.documentId === documentId)
    );
    return { ok: true, data: revocations };
  },

  // =========================================================================
  // MODELOS VERSIONADOS DE DOCUMENTOS (v0.12.1)
  // =========================================================================
  async createTemplate(
    input: CreateDocumentTemplateInput
  ): Promise<RepositoryResult<DocumentTemplate>> {
    const modeError = getIncompatibleCrossModuleWriteError('clinical_records');
    if (modeError) {
      return { ok: false, error: modeError };
    }
    const permError = checkDocumentPermission(
      input.effectivePermissions,
      ['documents.templates.manage'],
      'Permissão insuficiente para criar modelos de documentos.'
    );
    if (permError) {
      return { ok: false, error: permError };
    }
    const name = input.name?.trim();
    if (!name) {
      return { ok: false, error: 'Informe um nome para o modelo de documento.' };
    }
    const sanitizedHeader = sanitizeDocumentHtml(input.headerHtml ?? '');
    const sanitizedBody = sanitizeDocumentHtml(input.bodyHtml ?? '');
    const sanitizedFooter = sanitizeDocumentHtml(input.footerHtml ?? '');
    if (!sanitizedBody && !input.consentSections) {
      return { ok: false, error: 'Informe o conteúdo do modelo de documento.' };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;

    if (input.professionalId) {
      const prof = store.professionals.find((p) => p.id === input.professionalId);
      if (
        !prof ||
        prof.organizationId !== store.selectedOrganizationId ||
        prof.clinicId !== store.selectedClinicId
      ) {
        return { ok: false, error: 'Profissional associado ao modelo não pertence à clínica ativa.' };
      }
    }

    const now = new Date().toISOString();
    const created: DocumentTemplate = {
      id: generateUuid(),
      templateFamilyId: generateUuid(),
      versionNumber: 1,
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      professionalId: input.professionalId || undefined,
      specialty: input.specialty?.trim() || undefined,
      name,
      category: input.category,
      subtype: input.subtype,
      description: input.description?.trim() || undefined,
      isIllustrative: input.isIllustrative ?? true,
      active: true,
      headerHtml: sanitizedHeader,
      bodyHtml: sanitizedBody || '<p></p>',
      footerHtml: sanitizedFooter,
      showOrganizationLogo: input.showOrganizationLogo ?? true,
      logoLabel: input.logoLabel?.trim() || undefined,
      requiredFields: input.requiredFields ? [...input.requiredFields] : [],
      ...(input.consentSections ? { consentSections: { ...input.consentSections } } : {}),
      createdByName: input.createdByName?.trim() || 'Profissional Demo',
      createdAt: now,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      documentTemplates: [created, ...(store.documentTemplates ?? [])],
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: created };
  },

  async updateTemplate(
    templateId: EntityId,
    input: UpdateDocumentTemplateInput
  ): Promise<RepositoryResult<DocumentTemplate>> {
    const modeError = getIncompatibleCrossModuleWriteError('clinical_records');
    if (modeError) {
      return { ok: false, error: modeError };
    }
    const permError = checkDocumentPermission(
      input.effectivePermissions,
      ['documents.templates.manage'],
      'Permissão insuficiente para editar modelos de documentos.'
    );
    if (permError) {
      return { ok: false, error: permError };
    }
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const existing = (store.documentTemplates ?? []).find((t) => t.id === templateId);
    if (!existing) {
      return { ok: false, error: 'Modelo de documento não encontrado.' };
    }
    if (
      existing.organizationId !== store.selectedOrganizationId ||
      existing.clinicId !== store.selectedClinicId
    ) {
      return { ok: false, error: 'Modelo de documento não pertence à clínica ativa.' };
    }
    const name = input.name?.trim();
    if (!name) {
      return { ok: false, error: 'Informe um nome válido para o modelo.' };
    }

    const updated: DocumentTemplate = {
      ...existing,
      name,
      specialty: input.specialty?.trim() || undefined,
      professionalId: input.professionalId || undefined,
      description: input.description?.trim() || undefined,
      headerHtml: sanitizeDocumentHtml(input.headerHtml ?? ''),
      bodyHtml: sanitizeDocumentHtml(input.bodyHtml ?? '') || existing.bodyHtml,
      footerHtml: sanitizeDocumentHtml(input.footerHtml ?? ''),
      showOrganizationLogo: input.showOrganizationLogo ?? existing.showOrganizationLogo,
      logoLabel: input.logoLabel?.trim() || undefined,
      requiredFields: input.requiredFields ? [...input.requiredFields] : existing.requiredFields,
      consentSections: input.consentSections
        ? { ...input.consentSections }
        : existing.consentSections,
      updatedAt: new Date().toISOString(),
    };

    // IMPORTANTE: atualizar um modelo nunca altera documentos já finalizados (snapshots históricos congelados).
    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      documentTemplates: (store.documentTemplates ?? []).map((t) =>
        t.id === templateId ? updated : t
      ),
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: updated };
  },

  async createNewTemplateVersion(
    sourceTemplateId: EntityId,
    input: UpdateDocumentTemplateInput & { createdByName?: string }
  ): Promise<RepositoryResult<DocumentTemplate>> {
    const modeError = getIncompatibleCrossModuleWriteError('clinical_records');
    if (modeError) {
      return { ok: false, error: modeError };
    }
    const permError = checkDocumentPermission(
      input.effectivePermissions,
      ['documents.templates.manage'],
      'Permissão insuficiente para versionar modelos de documentos.'
    );
    if (permError) {
      return { ok: false, error: permError };
    }
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const source = (store.documentTemplates ?? []).find((t) => t.id === sourceTemplateId);
    if (!source) {
      return { ok: false, error: 'Modelo de origem não encontrado.' };
    }
    if (
      source.organizationId !== store.selectedOrganizationId ||
      source.clinicId !== store.selectedClinicId
    ) {
      return { ok: false, error: 'Modelo de origem não pertence à clínica ativa.' };
    }

    const familyVersions = (store.documentTemplates ?? []).filter(
      (t) => t.templateFamilyId === source.templateFamilyId
    );
    const nextVersion =
      familyVersions.reduce((max, t) => Math.max(max, t.versionNumber), source.versionNumber) + 1;

    const now = new Date().toISOString();
    const newVersion: DocumentTemplate = {
      ...source,
      id: generateUuid(),
      versionNumber: nextVersion,
      name: input.name?.trim() || source.name,
      specialty: input.specialty?.trim() || source.specialty,
      professionalId: input.professionalId ?? source.professionalId,
      description: input.description?.trim() ?? source.description,
      headerHtml: sanitizeDocumentHtml(input.headerHtml ?? source.headerHtml),
      bodyHtml: sanitizeDocumentHtml(input.bodyHtml ?? source.bodyHtml) || source.bodyHtml,
      footerHtml: sanitizeDocumentHtml(input.footerHtml ?? source.footerHtml),
      showOrganizationLogo: input.showOrganizationLogo ?? source.showOrganizationLogo,
      logoLabel: input.logoLabel?.trim() || source.logoLabel,
      requiredFields: input.requiredFields ? [...input.requiredFields] : source.requiredFields,
      consentSections: input.consentSections
        ? { ...input.consentSections }
        : source.consentSections,
      active: true,
      deactivatedAt: undefined,
      createdByName: input.createdByName?.trim() || source.createdByName,
      createdAt: now,
      updatedAt: now,
    };

    const nextTemplates = [
      newVersion,
      ...(store.documentTemplates ?? []).map((t) =>
        t.id === sourceTemplateId ? { ...t, active: false, deactivatedAt: now, updatedAt: now } : t
      ),
    ];

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      documentTemplates: nextTemplates,
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: newVersion };
  },

  async duplicateTemplate(
    sourceTemplateId: EntityId
  ): Promise<RepositoryResult<DocumentTemplate>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const source = (store.documentTemplates ?? []).find((t) => t.id === sourceTemplateId);
    if (!source) {
      return { ok: false, error: 'Modelo de origem não encontrado.' };
    }
    if (
      source.organizationId !== store.selectedOrganizationId ||
      source.clinicId !== store.selectedClinicId
    ) {
      return { ok: false, error: 'Modelo de origem não pertence à clínica ativa.' };
    }

    const now = new Date().toISOString();
    const copy: DocumentTemplate = {
      ...source,
      id: generateUuid(),
      templateFamilyId: generateUuid(),
      versionNumber: 1,
      name: `${source.name.replace(/\s*\(Cópia\)$/i, '')} (Cópia)`,
      active: true,
      deactivatedAt: undefined,
      createdAt: now,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      documentTemplates: [copy, ...(store.documentTemplates ?? [])],
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: copy };
  },

  async toggleTemplateActive(
    templateId: EntityId,
    active: boolean
  ): Promise<RepositoryResult<DocumentTemplate>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const existing = (store.documentTemplates ?? []).find((t) => t.id === templateId);
    if (!existing) {
      return { ok: false, error: 'Modelo de documento não encontrado.' };
    }
    if (
      existing.organizationId !== store.selectedOrganizationId ||
      existing.clinicId !== store.selectedClinicId
    ) {
      return { ok: false, error: 'Modelo de documento não pertence à clínica ativa.' };
    }

    const now = new Date().toISOString();
    const updated: DocumentTemplate = {
      ...existing,
      active,
      deactivatedAt: active ? undefined : now,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      documentTemplates: (store.documentTemplates ?? []).map((t) =>
        t.id === templateId ? updated : t
      ),
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: updated };
  },

  // =========================================================================
  // DOCUMENTOS CLÍNICOS, CONTRATOS E CONSENTIMENTOS (v0.12.1–v0.12.4)
  // =========================================================================
  async createDocument(
    input: CreateDocumentCenterInput
  ): Promise<RepositoryResult<ClinicalDocumentRecord>> {
    const modeError = getIncompatibleCrossModuleWriteError('clinical_records');
    if (modeError) {
      return { ok: false, error: modeError };
    }

    const category: DocumentCategory = input.category ?? 'clinical_document';
    const requiredCreatePerms: PermissionCode[] =
      category === 'service_agreement'
        ? ['documents.contracts.manage']
        : category === 'informed_consent' ||
            category === 'image_use_authorization' ||
            category === 'administrative_authorization' ||
            category === 'communication_preference' ||
            category === 'data_processing_authorization'
          ? ['documents.consents.manage', 'documents.generate']
          : ['documents.generate'];
    const createPermError = checkDocumentPermission(
      input.effectivePermissions,
      requiredCreatePerms,
      'Permissão insuficiente para criar este tipo de documento.'
    );
    if (createPermError) {
      return { ok: false, error: createPermError };
    }
    if (input.finalize) {
      const finPermError = checkDocumentPermission(
        input.effectivePermissions,
        ['documents.finalize'],
        'Permissão insuficiente para finalizar documentos.'
      );
      if (finPermError) {
        return { ok: false, error: finPermError };
      }
    }

    const legacyDocumentType =
      input.documentType ?? inferLegacyDocumentType(category, input.subtype);

    // Validação de separação estrita de escopos de consentimento/autorização
    const scopeCheck = validateConsentAndAuthorizationSeparation({
      category,
      consentSections: input.consentSections,
    });
    if (!scopeCheck.ok) {
      return { ok: false, error: scopeCheck.error };
    }

    // Validação de itens manuais de prescrição
    const rxError = validatePrescriptionItems(input.prescriptionItems, input.subtype);
    if (rxError) {
      return { ok: false, error: rxError };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;

    const linkError = validateDocumentLinks(store, {
      patientId: input.patientId,
      professionalId: input.professionalId,
      appointmentId: input.appointmentId || undefined,
      clinicalNoteId: input.clinicalNoteId || undefined,
      serviceLocationId: input.serviceLocationId || undefined,
      treatmentPlanId: input.treatmentPlanId || undefined,
      budgetId: input.budgetId || undefined,
      surgicalCaseId: input.surgicalCaseId || undefined,
      templateId: input.templateId || undefined,
    });
    if (linkError) {
      return { ok: false, error: linkError };
    }

    const template = input.templateId
      ? (store.documentTemplates ?? []).find((t) => t.id === input.templateId)
      : undefined;

    // Monta HTML estruturado sanitizado conforme categoria/subtipo
    const rawHeaderHtml = input.headerHtml ?? template?.headerHtml ?? '';
    const rawFooterHtml = input.footerHtml ?? template?.footerHtml ?? '';
    let rawBodyHtml =
      input.bodyHtml?.trim() ||
      (input.content?.trim() ? plainTextToSanitizedHtml(input.content) : template?.bodyHtml ?? '');

    if (input.subtype === 'prescricao' && input.prescriptionItems && input.prescriptionItems.length > 0) {
      const rxTable = buildManualPrescriptionHtml(input.prescriptionItems);
      if (!rawBodyHtml.includes('Itens da Prescrição Manual')) {
        rawBodyHtml = `${rawBodyHtml}\n${rxTable}`;
      }
    }

    if (input.consentSections && !input.bodyHtml?.trim()) {
      rawBodyHtml = buildConsentDocumentHtml({
        title: input.title.trim() || 'Termo de Consentimento Informado',
        scope: input.consentSections.authorizationScope,
        sections: input.consentSections,
        imageUseDetails: input.consentSections.imageUseDetails,
      });
    }

    const sanitizedHeader = sanitizeDocumentHtml(rawHeaderHtml);
    const sanitizedBody = sanitizeDocumentHtml(rawBodyHtml);
    const sanitizedFooter = sanitizeDocumentHtml(rawFooterHtml);

    const {
      resolved,
      combinedHtml,
      combinedPlain,
      patient,
      professional,
      serviceLocation,
      professionalIdentificationSnapshot,
    } = buildResolvedSnapshotsForDocument(store, {
      patientId: input.patientId,
      professionalId: input.professionalId,
      appointmentId: input.appointmentId,
      serviceLocationId: input.serviceLocationId,
      treatmentPlanId: input.treatmentPlanId,
      budgetId: input.budgetId,
      template,
      headerHtml: sanitizedHeader,
      bodyHtml: sanitizedBody,
      footerHtml: sanitizedFooter,
      requiredFields: input.requiredFields,
      legalGuardianName: input.legalGuardianNameSnapshot,
      legalGuardianContact: input.legalGuardianContactSnapshot,
      financialGuardianName: input.financialGuardianNameSnapshot,
      financialGuardianContact: input.financialGuardianContactSnapshot,
      serviceAgreement: input.serviceAgreement,
    });

    if (patient) {
      const guardianValidation = validateDocumentGuardianAndFinancialResponsibility({
        patient,
        category,
        finalize: input.finalize,
        legalGuardianName:
          input.legalGuardianNameSnapshot ?? input.serviceAgreement?.legalGuardianName,
        legalGuardianContact:
          input.legalGuardianContactSnapshot ?? input.serviceAgreement?.legalGuardianContact,
        financialGuardianName:
          input.financialGuardianNameSnapshot ?? input.serviceAgreement?.financialGuardianName,
        financialGuardianContact:
          input.financialGuardianContactSnapshot ??
          input.serviceAgreement?.financialGuardianContact,
      });
      if (!guardianValidation.valid) {
        return { ok: false, error: guardianValidation.error };
      }
    }

    const effectivePlainContent =
      input.content?.trim() || extractPlainTextFromHtml(sanitizedBody) || combinedPlain;

    const validation = validateClinicalDocumentDraftInput({
      patientId: input.patientId,
      professionalId: input.professionalId,
      appointmentId: input.appointmentId,
      title: input.title,
      documentType: legacyDocumentType,
      content: effectivePlainContent,
    });
    if (!validation.valid) {
      return { ok: false, error: validation.error };
    }

    // Se estiver finalizando consentimento/autorização, exige marcação explícita de revisão profissional
    if (
      input.finalize &&
      input.consentSections &&
      !input.consentSections.professionalReviewed
    ) {
      return {
        ok: false,
        error:
          'Confirme a revisão profissional manual das seções do consentimento/autorização antes de finalizar.',
      };
    }

    const now = new Date().toISOString();
    const isAdminDeclaration =
      input.subtype === 'declaracao_comparecimento' || legacyDocumentType === 'declaracao_demo';

    const created: ClinicalDocumentRecord = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      patientId: input.patientId,
      professionalId: input.professionalId,
      appointmentId: input.appointmentId || undefined,
      clinicalNoteId: input.clinicalNoteId || undefined,
      serviceLocationId: serviceLocation?.id ?? input.serviceLocationId ?? undefined,
      title: input.title.trim(),
      documentType: legacyDocumentType,
      content: input.finalize ? combinedPlain || effectivePlainContent : effectivePlainContent,
      status: input.finalize ? 'finalized' : 'draft',
      category,
      subtype: input.subtype,
      templateId: template?.id,
      templateFamilyId: template?.templateFamilyId,
      templateVersionSnapshot: template?.versionNumber,
      templateNameSnapshot: template?.name,
      headerHtml: sanitizedHeader || undefined,
      bodyHtml: sanitizedBody || undefined,
      footerHtml: sanitizedFooter || undefined,
      showOrganizationLogo: input.showOrganizationLogo ?? template?.showOrganizationLogo ?? true,
      logoLabel: input.logoLabel?.trim() || template?.logoLabel,
      renderedHtmlSnapshot: input.finalize ? combinedHtml : undefined,
      renderedPlainTextSnapshot: input.finalize ? combinedPlain : undefined,
      resolvedFieldsSnapshot: input.finalize ? { ...resolved.values } : undefined,
      missingRequiredFieldsSnapshot: [...resolved.missingRequiredFields],
      legalGuardianNameSnapshot:
        input.legalGuardianNameSnapshot?.trim() ||
        input.serviceAgreement?.legalGuardianName ||
        patient?.guardianName ||
        undefined,
      legalGuardianContactSnapshot:
        input.legalGuardianContactSnapshot?.trim() ||
        input.serviceAgreement?.legalGuardianContact ||
        patient?.guardianContact ||
        undefined,
      financialGuardianNameSnapshot:
        input.financialGuardianNameSnapshot?.trim() ||
        input.serviceAgreement?.financialGuardianName ||
        undefined,
      financialGuardianContactSnapshot:
        input.financialGuardianContactSnapshot?.trim() ||
        input.serviceAgreement?.financialGuardianContact ||
        undefined,
      treatmentPlanId: input.treatmentPlanId || input.serviceAgreement?.sourceTreatmentPlanId || undefined,
      budgetId: input.budgetId || input.serviceAgreement?.sourceBudgetId || undefined,
      surgicalCaseId: input.surgicalCaseId || undefined,
      prescriptionItems: input.prescriptionItems ? input.prescriptionItems.map((i) => ({ ...i })) : undefined,
      isAdministrativeDeclaration: isAdminDeclaration || undefined,
      serviceAgreement: input.serviceAgreement
        ? {
            ...input.serviceAgreement,
            acceptedProcedureSnapshots: input.serviceAgreement.acceptedProcedureSnapshots.map((p) => ({
              ...p,
            })),
            installmentPlan: input.serviceAgreement.installmentPlan.map((inst) => ({ ...inst })),
            doesNotGenerateReceivableAutomatically: true,
          }
        : undefined,
      consentSections: input.consentSections
        ? {
            ...input.consentSections,
            ...(input.consentSections.imageUseDetails
              ? { imageUseDetails: { ...input.consentSections.imageUseDetails } }
              : {}),
            documentAvailabilityDoesNotImplyFitness: true,
          }
        : undefined,
      versionNumber: 1,
      isAmendment: false,
      issuedAt: input.finalize ? now : undefined,
      authorProfessionalId: input.professionalId,
      authorNameSnapshot: professional?.name || input.finalizedByName?.trim() || 'Profissional Demo',
      professionalIdentificationSnapshot,
      finalizedAt: input.finalize ? now : undefined,
      finalizedByName: input.finalize
        ? input.finalizedByName?.trim() || professional?.name || 'Profissional Demo'
        : undefined,
      disclaimerLabel: DEMO_DOCUMENT_DISCLAIMER,
      createdAt: now,
      updatedAt: now,
    };

    // Se vinculado a um caso cirúrgico, sincroniza `linkedDocumentIds` sem mutar dados financeiros
    const nextSurgicalCases =
      created.surgicalCaseId && Array.isArray(store.surgicalCases)
        ? store.surgicalCases.map((sc) =>
            sc.id === created.surgicalCaseId
              ? {
                  ...sc,
                  linkedDocumentIds: Array.from(
                    new Set([...(sc.linkedDocumentIds ?? []), created.id])
                  ),
                  updatedAt: now,
                }
              : sc
          )
        : store.surgicalCases;

    const createAudit = createDocumentAuditEvent({
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      actorName: created.finalizedByName || professional?.name || 'Profissional Demonstrativo',
      action: input.finalize ? 'documento_finalizado' : 'documento_criado',
      resourceType: 'clinical_document',
      resourceId: created.id,
      patientId: created.patientId,
      technicalSummary: `Documento ${created.category ?? 'clinical_document'} v${created.versionNumber ?? 1} ${input.finalize ? 'criado e finalizado' : 'salvo como rascunho'} (sem corpo clínico no log).`,
      occurredAt: now,
    });

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      clinicalDocuments: [created, ...(store.clinicalDocuments ?? [])],
      documentAuditEvents: [createAudit, ...(store.documentAuditEvents ?? [])],
      ...(nextSurgicalCases ? { surgicalCases: nextSurgicalCases } : {}),
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: created };
  },

  async updateDraftDocument(
    documentId: EntityId,
    input: UpdateDocumentDraftInput
  ): Promise<RepositoryResult<ClinicalDocumentRecord>> {
    const modeError = getIncompatibleCrossModuleWriteError('clinical_records');
    if (modeError) {
      return { ok: false, error: modeError };
    }
    const editPermError = checkDocumentPermission(
      input.effectivePermissions,
      ['documents.generate', 'documents.contracts.manage', 'documents.consents.manage'],
      'Permissão insuficiente para editar rascunhos de documentos.'
    );
    if (editPermError) {
      return { ok: false, error: editPermError };
    }
    if (input.finalize) {
      const finPermError = checkDocumentPermission(
        input.effectivePermissions,
        ['documents.finalize'],
        'Permissão insuficiente para finalizar documentos.'
      );
      if (finPermError) {
        return { ok: false, error: finPermError };
      }
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const existing = (store.clinicalDocuments ?? []).find((d) => d.id === documentId);
    if (!existing) {
      return { ok: false, error: 'Documento demonstrativo não encontrado.' };
    }
    if (
      existing.organizationId !== store.selectedOrganizationId ||
      existing.clinicId !== store.selectedClinicId
    ) {
      return {
        ok: false,
        error: 'Documento demonstrativo não pertence à organização/clínica ativa.',
      };
    }
    if (!canEditClinicalDocumentDraft(existing)) {
      return {
        ok: false,
        error:
          existing.status === 'canceled'
            ? 'Este documento foi cancelado e é imutável no histórico.'
            : 'Este documento demonstrativo já foi finalizado e é imutável. Crie um aditivo ou nova versão vinculada para registrar correções preservando o original.',
      };
    }

    const category = input.category ?? existing.category ?? 'clinical_document';
    const subtype = input.subtype ?? existing.subtype;
    const legacyDocumentType =
      input.documentType ?? existing.documentType ?? inferLegacyDocumentType(category, subtype);

    const effectiveConsent = input.consentSections ?? existing.consentSections;
    const scopeCheck = validateConsentAndAuthorizationSeparation({
      category,
      consentSections: effectiveConsent,
    });
    if (!scopeCheck.ok) {
      return { ok: false, error: scopeCheck.error };
    }

    const rxError = validatePrescriptionItems(input.prescriptionItems);
    if (rxError) {
      return { ok: false, error: rxError };
    }

    const nextClinicalNoteId =
      input.clinicalNoteId !== undefined ? input.clinicalNoteId || undefined : existing.clinicalNoteId;
    const nextServiceLocationId =
      input.serviceLocationId !== undefined
        ? input.serviceLocationId || undefined
        : existing.serviceLocationId;

    const linkError = validateDocumentLinks(store, {
      patientId: existing.patientId,
      professionalId: input.professionalId,
      appointmentId: input.appointmentId || undefined,
      clinicalNoteId: nextClinicalNoteId,
      serviceLocationId: nextServiceLocationId,
      treatmentPlanId: input.treatmentPlanId ?? existing.treatmentPlanId,
      budgetId: input.budgetId ?? existing.budgetId,
      surgicalCaseId: input.surgicalCaseId ?? existing.surgicalCaseId,
      templateId: input.templateId ?? existing.templateId,
    });
    if (linkError) {
      return { ok: false, error: linkError };
    }

    const template = (input.templateId ?? existing.templateId)
      ? (store.documentTemplates ?? []).find(
          (t) => t.id === (input.templateId ?? existing.templateId)
        )
      : undefined;

    const sanitizedHeader = sanitizeDocumentHtml(
      input.headerHtml !== undefined ? input.headerHtml : (existing.headerHtml ?? '')
    );
    const sanitizedBody = sanitizeDocumentHtml(
      input.bodyHtml !== undefined
        ? input.bodyHtml
        : (existing.bodyHtml ?? plainTextToSanitizedHtml(input.content))
    );
    const sanitizedFooter = sanitizeDocumentHtml(
      input.footerHtml !== undefined ? input.footerHtml : (existing.footerHtml ?? '')
    );

    const effectivePlainContent =
      input.content?.trim() || extractPlainTextFromHtml(sanitizedBody);

    const validation = validateClinicalDocumentDraftInput({
      patientId: existing.patientId,
      professionalId: input.professionalId,
      appointmentId: input.appointmentId,
      title: input.title,
      documentType: legacyDocumentType,
      content: effectivePlainContent,
    });
    if (!validation.valid) {
      return { ok: false, error: validation.error };
    }

    if (input.finalize && effectiveConsent && !effectiveConsent.professionalReviewed) {
      return {
        ok: false,
        error:
          'Confirme a revisão profissional manual das seções do consentimento/autorização antes de finalizar.',
      };
    }

    const effectiveAgreement = input.serviceAgreement ?? existing.serviceAgreement;
    const {
      resolved,
      combinedHtml,
      combinedPlain,
      patient,
      professional,
      serviceLocation,
      professionalIdentificationSnapshot,
    } = buildResolvedSnapshotsForDocument(store, {
      patientId: existing.patientId,
      professionalId: input.professionalId,
      appointmentId: input.appointmentId,
      serviceLocationId: nextServiceLocationId,
      treatmentPlanId: input.treatmentPlanId ?? existing.treatmentPlanId,
      budgetId: input.budgetId ?? existing.budgetId,
      template,
      headerHtml: sanitizedHeader,
      bodyHtml: sanitizedBody,
      footerHtml: sanitizedFooter,
      requiredFields: input.requiredFields,
      legalGuardianName: input.legalGuardianNameSnapshot ?? existing.legalGuardianNameSnapshot,
      legalGuardianContact:
        input.legalGuardianContactSnapshot ?? existing.legalGuardianContactSnapshot,
      financialGuardianName:
        input.financialGuardianNameSnapshot ?? existing.financialGuardianNameSnapshot,
      financialGuardianContact:
        input.financialGuardianContactSnapshot ?? existing.financialGuardianContactSnapshot,
      serviceAgreement: effectiveAgreement,
    });

    const shouldFinalize = Boolean(input.finalize);
    if (patient) {
      const guardianValidation = validateDocumentGuardianAndFinancialResponsibility({
        patient,
        category,
        finalize: shouldFinalize,
        legalGuardianName:
          input.legalGuardianNameSnapshot ??
          existing.legalGuardianNameSnapshot ??
          effectiveAgreement?.legalGuardianName,
        legalGuardianContact:
          input.legalGuardianContactSnapshot ??
          existing.legalGuardianContactSnapshot ??
          effectiveAgreement?.legalGuardianContact,
        financialGuardianName:
          input.financialGuardianNameSnapshot ??
          existing.financialGuardianNameSnapshot ??
          effectiveAgreement?.financialGuardianName,
        financialGuardianContact:
          input.financialGuardianContactSnapshot ??
          existing.financialGuardianContactSnapshot ??
          effectiveAgreement?.financialGuardianContact,
      });
      if (!guardianValidation.valid) {
        return { ok: false, error: guardianValidation.error };
      }
    }

    const now = new Date().toISOString();

    const updated: ClinicalDocumentRecord = {
      ...existing,
      professionalId: input.professionalId,
      appointmentId: input.appointmentId || undefined,
      clinicalNoteId: nextClinicalNoteId,
      serviceLocationId: serviceLocation?.id ?? nextServiceLocationId,
      title: input.title.trim(),
      documentType: legacyDocumentType,
      content: shouldFinalize ? combinedPlain || effectivePlainContent : effectivePlainContent,
      status: shouldFinalize ? 'finalized' : 'draft',
      category,
      subtype,
      templateId: template?.id ?? existing.templateId,
      templateFamilyId: template?.templateFamilyId ?? existing.templateFamilyId,
      templateVersionSnapshot: template?.versionNumber ?? existing.templateVersionSnapshot,
      templateNameSnapshot: template?.name ?? existing.templateNameSnapshot,
      headerHtml: sanitizedHeader || undefined,
      bodyHtml: sanitizedBody || undefined,
      footerHtml: sanitizedFooter || undefined,
      showOrganizationLogo: input.showOrganizationLogo ?? existing.showOrganizationLogo,
      logoLabel: input.logoLabel ?? existing.logoLabel,
      renderedHtmlSnapshot: shouldFinalize ? combinedHtml : undefined,
      renderedPlainTextSnapshot: shouldFinalize ? combinedPlain : undefined,
      resolvedFieldsSnapshot: shouldFinalize ? { ...resolved.values } : undefined,
      missingRequiredFieldsSnapshot: [...resolved.missingRequiredFields],
      legalGuardianNameSnapshot:
        input.legalGuardianNameSnapshot ?? existing.legalGuardianNameSnapshot,
      legalGuardianContactSnapshot:
        input.legalGuardianContactSnapshot ?? existing.legalGuardianContactSnapshot,
      financialGuardianNameSnapshot:
        input.financialGuardianNameSnapshot ?? existing.financialGuardianNameSnapshot,
      financialGuardianContactSnapshot:
        input.financialGuardianContactSnapshot ?? existing.financialGuardianContactSnapshot,
      treatmentPlanId: input.treatmentPlanId ?? existing.treatmentPlanId,
      budgetId: input.budgetId ?? existing.budgetId,
      surgicalCaseId: input.surgicalCaseId ?? existing.surgicalCaseId,
      prescriptionItems: input.prescriptionItems ?? existing.prescriptionItems,
      serviceAgreement: effectiveAgreement,
      consentSections: effectiveConsent,
      issuedAt: shouldFinalize ? now : existing.issuedAt,
      authorProfessionalId: existing.authorProfessionalId ?? input.professionalId,
      authorNameSnapshot:
        existing.authorNameSnapshot ?? professional?.name ?? 'Profissional Demo',
      professionalIdentificationSnapshot:
        professionalIdentificationSnapshot ?? existing.professionalIdentificationSnapshot,
      finalizedAt: shouldFinalize ? now : undefined,
      finalizedByName: shouldFinalize
        ? input.finalizedByName?.trim() || professional?.name || 'Profissional Demo'
        : undefined,
      disclaimerLabel: DEMO_DOCUMENT_DISCLAIMER,
      updatedAt: now,
    };

    const updateAudit = createDocumentAuditEvent({
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      actorName: updated.finalizedByName || professional?.name || 'Profissional Demonstrativo',
      action: shouldFinalize ? 'documento_finalizado' : 'documento_modificado',
      resourceType: 'clinical_document',
      resourceId: updated.id,
      patientId: updated.patientId,
      technicalSummary: `Rascunho ${updated.category ?? 'clinical_document'} v${updated.versionNumber ?? 1} ${shouldFinalize ? 'finalizado (imutável)' : 'atualizado'}.`,
      occurredAt: now,
    });

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      clinicalDocuments: (store.clinicalDocuments ?? []).map((d) =>
        d.id === documentId ? updated : d
      ),
      documentAuditEvents: [updateAudit, ...(store.documentAuditEvents ?? [])],
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: updated };
  },

  async finalizeDraftDocument(
    documentId: EntityId,
    finalizedByName?: string,
    effectivePermissions?: readonly PermissionCode[]
  ): Promise<RepositoryResult<ClinicalDocumentRecord>> {
    const modeError = getIncompatibleCrossModuleWriteError('clinical_records');
    if (modeError) {
      return { ok: false, error: modeError };
    }
    const finPermError = checkDocumentPermission(
      effectivePermissions,
      ['documents.finalize'],
      'Permissão insuficiente para finalizar documentos.'
    );
    if (finPermError) {
      return { ok: false, error: finPermError };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const existing = (store.clinicalDocuments ?? []).find((d) => d.id === documentId);
    if (!existing) {
      return { ok: false, error: 'Documento demonstrativo não encontrado.' };
    }
    if (
      existing.organizationId !== store.selectedOrganizationId ||
      existing.clinicId !== store.selectedClinicId
    ) {
      return {
        ok: false,
        error: 'Documento demonstrativo não pertence à organização/clínica ativa.',
      };
    }
    if (!canFinalizeClinicalDocumentDraft(existing)) {
      return {
        ok: false,
        error:
          existing.status === 'canceled'
            ? 'Este documento demonstrativo foi cancelado e não pode ser finalizado.'
            : 'Este documento demonstrativo já foi finalizado e não pode ser sobrescrito ou refinalizado.',
      };
    }

    const validation = validateClinicalDocumentDraftInput(existing);
    if (!validation.valid) {
      return { ok: false, error: validation.error };
    }

    if (existing.consentSections && !existing.consentSections.professionalReviewed) {
      return {
        ok: false,
        error:
          'Confirme a revisão profissional manual das seções do consentimento/autorização antes de finalizar.',
      };
    }

    const linkError = validateDocumentLinks(store, {
      patientId: existing.patientId,
      professionalId: existing.professionalId,
      appointmentId: existing.appointmentId,
      clinicalNoteId: existing.clinicalNoteId,
      serviceLocationId: existing.serviceLocationId,
      treatmentPlanId: existing.treatmentPlanId,
      budgetId: existing.budgetId,
      surgicalCaseId: existing.surgicalCaseId,
      templateId: existing.templateId,
    });
    if (linkError) {
      return { ok: false, error: linkError };
    }

    const template = existing.templateId
      ? (store.documentTemplates ?? []).find((t) => t.id === existing.templateId)
      : undefined;

    const headerHtml = existing.headerHtml ?? '';
    const bodyHtml = existing.bodyHtml ?? plainTextToSanitizedHtml(existing.content);
    const footerHtml = existing.footerHtml ?? '';

    const {
      resolved,
      combinedHtml,
      combinedPlain,
      patient,
      professional,
      serviceLocation,
      professionalIdentificationSnapshot,
    } = buildResolvedSnapshotsForDocument(store, {
      patientId: existing.patientId,
      professionalId: existing.professionalId,
      appointmentId: existing.appointmentId,
      serviceLocationId: existing.serviceLocationId,
      treatmentPlanId: existing.treatmentPlanId,
      budgetId: existing.budgetId,
      template,
      headerHtml,
      bodyHtml,
      footerHtml,
      legalGuardianName: existing.legalGuardianNameSnapshot,
      legalGuardianContact: existing.legalGuardianContactSnapshot,
      financialGuardianName: existing.financialGuardianNameSnapshot,
      financialGuardianContact: existing.financialGuardianContactSnapshot,
      serviceAgreement: existing.serviceAgreement,
    });

    if (patient) {
      const guardianValidation = validateDocumentGuardianAndFinancialResponsibility({
        patient,
        category: existing.category ?? 'clinical_document',
        finalize: true,
        legalGuardianName:
          existing.legalGuardianNameSnapshot ?? existing.serviceAgreement?.legalGuardianName,
        legalGuardianContact:
          existing.legalGuardianContactSnapshot ?? existing.serviceAgreement?.legalGuardianContact,
        financialGuardianName:
          existing.financialGuardianNameSnapshot ?? existing.serviceAgreement?.financialGuardianName,
        financialGuardianContact:
          existing.financialGuardianContactSnapshot ??
          existing.serviceAgreement?.financialGuardianContact,
      });
      if (!guardianValidation.valid) {
        return { ok: false, error: guardianValidation.error };
      }
    }

    const now = new Date().toISOString();
    const updated: ClinicalDocumentRecord = {
      ...existing,
      status: 'finalized',
      serviceLocationId: serviceLocation?.id ?? existing.serviceLocationId,
      content: combinedPlain || existing.content,
      renderedHtmlSnapshot: combinedHtml,
      renderedPlainTextSnapshot: combinedPlain || existing.content,
      resolvedFieldsSnapshot: { ...resolved.values },
      missingRequiredFieldsSnapshot: [...resolved.missingRequiredFields],
      templateVersionSnapshot: template?.versionNumber ?? existing.templateVersionSnapshot,
      templateNameSnapshot: template?.name ?? existing.templateNameSnapshot,
      issuedAt: existing.issuedAt ?? now,
      authorProfessionalId: existing.authorProfessionalId ?? existing.professionalId,
      authorNameSnapshot:
        existing.authorNameSnapshot ?? professional?.name ?? 'Profissional Demo',
      professionalIdentificationSnapshot:
        professionalIdentificationSnapshot ?? existing.professionalIdentificationSnapshot,
      finalizedAt: now,
      finalizedByName: finalizedByName?.trim() || professional?.name || 'Profissional Demo',
      disclaimerLabel: DEMO_DOCUMENT_DISCLAIMER,
      updatedAt: now,
    };

    const finalizeAudit = createDocumentAuditEvent({
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      actorName: updated.finalizedByName || professional?.name || 'Profissional Demonstrativo',
      action: 'documento_finalizado',
      resourceType: 'clinical_document',
      resourceId: updated.id,
      patientId: updated.patientId,
      technicalSummary: `Documento ${updated.category ?? 'clinical_document'} v${updated.versionNumber ?? 1} finalizado de forma imutável.`,
      occurredAt: now,
    });

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      clinicalDocuments: (store.clinicalDocuments ?? []).map((d) =>
        d.id === documentId ? updated : d
      ),
      documentAuditEvents: [finalizeAudit, ...(store.documentAuditEvents ?? [])],
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: updated };
  },

  /**
   * Cancela formalmente um documento (rascunho ou finalizado) preservando 100%
   * do conteúdo, autoria e snapshots originais no histórico sem exclusão física.
   */
  async cancelDocument(
    documentId: EntityId,
    input: CancelDocumentInput
  ): Promise<RepositoryResult<ClinicalDocumentRecord>> {
    const modeError = getIncompatibleCrossModuleWriteError('clinical_records');
    if (modeError) {
      return { ok: false, error: modeError };
    }
    const permError = checkDocumentPermission(
      input.effectivePermissions,
      [
        'documents.finalize',
        'documents.generate',
        'documents.contracts.manage',
        'documents.consents.manage',
      ],
      'Permissão insuficiente para cancelar documentos.'
    );
    if (permError) {
      return { ok: false, error: permError };
    }

    const reason = input.reason?.trim();
    if (!reason || reason.length < 5) {
      return {
        ok: false,
        error: 'Informe um motivo descritivo para o cancelamento do documento (mínimo de 5 caracteres).',
      };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const existing = (store.clinicalDocuments ?? []).find((d) => d.id === documentId);
    if (!existing) {
      return { ok: false, error: 'Documento demonstrativo não encontrado.' };
    }
    if (
      existing.organizationId !== store.selectedOrganizationId ||
      existing.clinicId !== store.selectedClinicId
    ) {
      return {
        ok: false,
        error: 'Documento demonstrativo não pertence à organização/clínica ativa.',
      };
    }
    if (!canCancelClinicalDocument(existing)) {
      return {
        ok: false,
        error: 'Este documento demonstrativo já se encontra cancelado no histórico.',
      };
    }

    const professional = store.professionals.find((p) => p.id === existing.professionalId);
    const now = new Date().toISOString();
    const actorName = input.canceledByName?.trim() || professional?.name || 'Profissional Demo';

    const canceledDoc: ClinicalDocumentRecord = {
      ...existing,
      status: 'canceled',
      previousStatusBeforeCancel: existing.status === 'finalized' ? 'finalized' : 'draft',
      canceledAt: now,
      canceledByName: actorName,
      cancellationReason: reason,
      updatedAt: now,
    };

    const revokedSignatureAudits: DocumentAuditEvent[] = [];
    const nextSignatureRequests = (store.signatureRequests ?? []).map((req) => {
      if (
        req.documentId === existing.id &&
        req.organizationId === store.selectedOrganizationId &&
        req.status === 'pendente'
      ) {
        revokedSignatureAudits.push(
          createDocumentAuditEvent({
            organizationId: store.selectedOrganizationId,
            clinicId: store.selectedClinicId,
            actorName,
            action: 'assinatura_revogada',
            resourceType: 'signature_request',
            resourceId: req.id,
            patientId: existing.patientId,
            technicalSummary: `Solicitação de assinatura pendente revogada automaticamente após cancelamento do documento v${existing.versionNumber ?? 1}.`,
            occurredAt: now,
          })
        );
        return {
          ...req,
          status: 'revogada' as const,
          revokedAt: now,
          revokedByName: actorName,
          revocationReason: `Documento cancelado: ${reason}`,
          updatedAt: now,
        };
      }
      return req;
    });

    const cancelAudit = createDocumentAuditEvent({
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      actorName,
      action: 'documento_cancelado',
      resourceType: 'clinical_document',
      resourceId: existing.id,
      patientId: existing.patientId,
      technicalSummary: `Documento ${existing.category ?? 'clinical_document'} v${existing.versionNumber ?? 1} cancelado (status anterior: ${existing.status}; conteúdo histórico preservado).`,
      occurredAt: now,
    });

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      clinicalDocuments: (store.clinicalDocuments ?? []).map((d) =>
        d.id === documentId ? canceledDoc : d
      ),
      signatureRequests: nextSignatureRequests,
      documentAuditEvents: [
        cancelAudit,
        ...revokedSignatureAudits,
        ...(store.documentAuditEvents ?? []),
      ],
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: canceledDoc };
  },

  /**
   * Cria um aditivo ou nova versão vinculada a um documento já finalizado,
   * preservando integralmente e de forma imutável o documento original.
   */
  async createAmendmentDocument(
    sourceDocumentId: EntityId,
    input: CreateAmendmentInput
  ): Promise<RepositoryResult<ClinicalDocumentRecord>> {
    const modeError = getIncompatibleCrossModuleWriteError('clinical_records');
    if (modeError) {
      return { ok: false, error: modeError };
    }
    const amendPermError = checkDocumentPermission(
      input.effectivePermissions,
      ['documents.generate', 'documents.contracts.manage', 'documents.consents.manage'],
      'Permissão insuficiente para emitir aditivos de documentos.'
    );
    if (amendPermError) {
      return { ok: false, error: amendPermError };
    }
    if (input.finalize) {
      const finPermError = checkDocumentPermission(
        input.effectivePermissions,
        ['documents.finalize'],
        'Permissão insuficiente para finalizar aditivos de documentos.'
      );
      if (finPermError) {
        return { ok: false, error: finPermError };
      }
    }

    const reason = input.amendmentReason?.trim();
    if (!reason) {
      return { ok: false, error: 'Informe o motivo do aditivo ou nova versão do documento.' };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const source = (store.clinicalDocuments ?? []).find((d) => d.id === sourceDocumentId);
    if (!source) {
      return { ok: false, error: 'Documento finalizado de origem não encontrado.' };
    }
    if (
      source.organizationId !== store.selectedOrganizationId ||
      source.clinicId !== store.selectedClinicId
    ) {
      return { ok: false, error: 'Documento de origem não pertence à organização/clínica ativa.' };
    }
    if (!canAmendClinicalDocument(source)) {
      return {
        ok: false,
        error:
          source.status === 'canceled'
            ? 'Documentos cancelados não podem receber aditivos.'
            : 'Apenas documentos já finalizados exigem aditivo vinculado. Rascunhos podem ser editados diretamente.',
      };
    }

    const nextVersion = (source.versionNumber ?? 1) + 1;
    const targetProfessionalId = input.professionalId ?? source.professionalId;
    const linkError = validateDocumentLinks(store, {
      patientId: source.patientId,
      professionalId: targetProfessionalId,
      appointmentId: source.appointmentId,
      clinicalNoteId: source.clinicalNoteId,
      serviceLocationId: source.serviceLocationId,
      treatmentPlanId: source.treatmentPlanId,
      budgetId: source.budgetId,
      surgicalCaseId: source.surgicalCaseId,
    });
    if (linkError) {
      return { ok: false, error: linkError };
    }

    const headerHtml = sanitizeDocumentHtml(input.headerHtml ?? source.headerHtml ?? '');
    const footerHtml = sanitizeDocumentHtml(input.footerHtml ?? source.footerHtml ?? '');
    const bodyHtml = sanitizeDocumentHtml(
      input.bodyHtml ??
        (input.content?.trim()
          ? plainTextToSanitizedHtml(input.content)
          : source.bodyHtml ?? plainTextToSanitizedHtml(source.content))
    );

    const {
      resolved,
      combinedHtml,
      combinedPlain,
      professional,
      professionalIdentificationSnapshot,
    } = buildResolvedSnapshotsForDocument(store, {
      patientId: source.patientId,
      professionalId: targetProfessionalId,
      appointmentId: source.appointmentId,
      serviceLocationId: source.serviceLocationId,
      treatmentPlanId: source.treatmentPlanId,
      budgetId: source.budgetId,
      headerHtml,
      bodyHtml,
      footerHtml,
      legalGuardianName: source.legalGuardianNameSnapshot,
      legalGuardianContact: source.legalGuardianContactSnapshot,
      financialGuardianName: source.financialGuardianNameSnapshot,
      financialGuardianContact: source.financialGuardianContactSnapshot,
      serviceAgreement: input.serviceAgreement ?? source.serviceAgreement,
    });

    const now = new Date().toISOString();
    const shouldFinalize = Boolean(input.finalize);
    const defaultTitle = `${source.title.replace(/\s*\(Aditivo v\d+\)$/i, '')} (Aditivo v${nextVersion})`.slice(
      0,
      180
    );

    const amendment: ClinicalDocumentRecord = {
      ...source,
      id: generateUuid(),
      professionalId: targetProfessionalId,
      title: input.title?.trim() || defaultTitle,
      content: shouldFinalize
        ? combinedPlain || input.content?.trim() || source.content
        : input.content?.trim() || extractPlainTextFromHtml(bodyHtml) || source.content,
      status: shouldFinalize ? 'finalized' : 'draft',
      headerHtml: headerHtml || undefined,
      bodyHtml: bodyHtml || undefined,
      footerHtml: footerHtml || undefined,
      renderedHtmlSnapshot: shouldFinalize ? combinedHtml : undefined,
      renderedPlainTextSnapshot: shouldFinalize ? combinedPlain : undefined,
      resolvedFieldsSnapshot: shouldFinalize ? { ...resolved.values } : undefined,
      serviceAgreement: input.serviceAgreement ?? source.serviceAgreement,
      consentSections: input.consentSections ?? source.consentSections,
      versionNumber: nextVersion,
      isAmendment: true,
      amendedDocumentId: source.id,
      amendmentReason: reason,
      issuedAt: shouldFinalize ? now : undefined,
      authorProfessionalId: targetProfessionalId,
      authorNameSnapshot: professional?.name || input.finalizedByName?.trim() || 'Profissional Demo',
      professionalIdentificationSnapshot,
      finalizedAt: shouldFinalize ? now : undefined,
      finalizedByName: shouldFinalize
        ? input.finalizedByName?.trim() || professional?.name || 'Profissional Demo'
        : undefined,
      canceledAt: undefined,
      canceledByName: undefined,
      cancellationReason: undefined,
      previousStatusBeforeCancel: undefined,
      revokedAt: undefined,
      revocationId: undefined,
      disclaimerLabel: DEMO_DOCUMENT_DISCLAIMER,
      createdAt: now,
      updatedAt: now,
    };

    // Invalida solicitações de assinatura vinculadas à versão anterior preservando evidências históricas
    const invalidatedAuditEvents: DocumentAuditEvent[] = [];
    const nextSignatureRequests = (store.signatureRequests ?? []).map((req) => {
      if (
        req.documentId === source.id &&
        req.organizationId === store.selectedOrganizationId &&
        (req.status === 'pendente' || req.status === 'concluida')
      ) {
        const invalidated = invalidateSignatureRequestForDocumentAmendment({
          request: req,
          amendmentDocumentId: amendment.id,
          amendmentVersionNumber: nextVersion,
          nowIso: now,
        });
        invalidatedAuditEvents.push(
          createDocumentAuditEvent({
            organizationId: store.selectedOrganizationId,
            clinicId: store.selectedClinicId,
            actorName: amendment.finalizedByName || professional?.name || 'Profissional Demonstrativo',
            action: 'assinatura_invalidada_por_alteracao',
            resourceType: 'signature_request',
            resourceId: req.id,
            patientId: source.patientId,
            technicalSummary: `Solicitação de assinatura da v${req.documentVersionNumber} invalidada após emissão de aditivo v${nextVersion} (evidência anterior preservada).`,
            occurredAt: now,
          })
        );
        return invalidated;
      }
      return req;
    });

    const amendmentAudit = createDocumentAuditEvent({
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      actorName: amendment.finalizedByName || professional?.name || 'Profissional Demonstrativo',
      action: 'documento_aditivo_emitido',
      resourceType: 'clinical_document',
      resourceId: amendment.id,
      patientId: source.patientId,
      technicalSummary: `Aditivo v${nextVersion} vinculado ao documento ${source.id.slice(0, 8)} (original preservado imutável).`,
      occurredAt: now,
    });

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      clinicalDocuments: [amendment, ...(store.clinicalDocuments ?? [])],
      signatureRequests: nextSignatureRequests,
      documentAuditEvents: [
        amendmentAudit,
        ...invalidatedAuditEvents,
        ...(store.documentAuditEvents ?? []),
      ],
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: amendment };
  },

  // =========================================================================
  // CONTRATOS DE PRESTAÇÃO DE SERVIÇOS (v0.12.3)
  // Invariante: NUNCA gera contas a receber ou movimentações financeiras.
  // =========================================================================
  async createServiceAgreementFromBudget(
    input: CreateServiceAgreementInput
  ): Promise<RepositoryResult<ClinicalDocumentRecord>> {
    const modeError = getIncompatibleCrossModuleWriteError('clinical_records');
    if (modeError) {
      return { ok: false, error: modeError };
    }

    if (input.effectivePermissions) {
      if (!input.effectivePermissions.includes('documents.contracts.manage')) {
        return {
          ok: false,
          error: 'Permissão insuficiente para gerar contratos de prestação de serviços.',
        };
      }
      if (input.finalize && !input.effectivePermissions.includes('documents.finalize')) {
        return {
          ok: false,
          error: 'Permissão insuficiente para finalizar documentos e contratos.',
        };
      }
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;

    const linkError = validateDocumentLinks(store, {
      patientId: input.patientId,
      professionalId: input.professionalId,
      treatmentPlanId: input.treatmentPlanId,
      budgetId: input.budgetId,
      templateId: input.templateId,
    });
    if (linkError) {
      return { ok: false, error: linkError };
    }

    const org = store.organizations.find((o) => o.id === store.selectedOrganizationId);
    const clinic = store.clinics.find((c) => c.id === store.selectedClinicId);
    const patient = store.patients.find((p) => p.id === input.patientId);
    const professional = store.professionals.find((p) => p.id === input.professionalId);
    if (!org || !clinic || !patient || !professional) {
      return { ok: false, error: 'Dados organizacionais, do paciente ou do profissional incompletos.' };
    }

    const budget = input.budgetId
      ? (store.budgets ?? []).find(
          (b) =>
            b.id === input.budgetId &&
            b.organizationId === store.selectedOrganizationId &&
            b.clinicId === store.selectedClinicId
        )
      : undefined;
    if (budget?.supersededByBudgetId) {
      return {
        ok: false,
        error:
          'Este orçamento foi substituído por uma revisão posterior e não pode gerar contrato.',
      };
    }
    const treatmentPlan = (input.treatmentPlanId ?? budget?.treatmentPlanId)
      ? (store.treatmentPlans ?? []).find(
          (p) =>
            p.id === (input.treatmentPlanId ?? budget?.treatmentPlanId) &&
            p.organizationId === store.selectedOrganizationId &&
            p.clinicId === store.selectedClinicId
        )
      : undefined;
    const serviceLocation = input.serviceLocationId
      ? (store.serviceLocations ?? []).find(
          (l) => l.id === input.serviceLocationId && l.organizationId === store.selectedOrganizationId
        )
      : undefined;

    const snapshotRes = buildServiceAgreementSnapshotFromBudget({
      providerKind: input.providerKind,
      professional,
      clinic,
      organization: org,
      patient,
      serviceLocation,
      attendanceLocationNameOverride: input.attendanceLocationNameOverride,
      attendanceLocationOwnerOverride: input.attendanceLocationOwnerOverride,
      legalGuardianName: input.legalGuardianName,
      legalGuardianDocumentDemo: input.legalGuardianDocumentDemo,
      legalGuardianContact: input.legalGuardianContact,
      financialGuardianName: input.financialGuardianName,
      financialGuardianDocumentDemo: input.financialGuardianDocumentDemo,
      financialGuardianContact: input.financialGuardianContact,
      financialGuardianRelation: input.financialGuardianRelation,
      budget,
      treatmentPlan,
      selectedBudgetItemIds: input.selectedBudgetItemIds,
      manualProcedures: input.manualProcedures,
      extraDiscountCents: input.extraDiscountCents,
      initialPaymentCents: input.initialPaymentCents,
      installmentCount: input.installmentCount,
      firstDueDate: input.firstDueDate,
      paymentConditionsSummary: input.paymentConditionsSummary,
      customClauses: input.customClauses,
      effectiveStartDate: input.effectiveStartDate,
      effectiveEndDate: input.effectiveEndDate,
    });

    if (!snapshotRes.ok || !snapshotRes.snapshot) {
      return { ok: false, error: snapshotRes.error ?? 'Não foi possível montar o contrato.' };
    }

    const template = input.templateId
      ? (store.documentTemplates ?? []).find((t) => t.id === input.templateId)
      : undefined;

    const baseBodyHtml = input.bodyHtml?.trim() || template?.bodyHtml || '';
    const summaryTableHtml = buildServiceAgreementSummaryTableHtml(snapshotRes.snapshot);
    const composedBodyHtml = sanitizeDocumentHtml(
      baseBodyHtml ? `${baseBodyHtml}\n${summaryTableHtml}` : summaryTableHtml
    );

    return this.createDocument({
      patientId: input.patientId,
      professionalId: input.professionalId,
      title: input.title.trim() || template?.name || 'Contrato de Prestação de Serviços (Ilustrativo)',
      category: 'service_agreement',
      subtype: input.subtype ?? template?.subtype ?? 'contrato_tratamento_odontologico',
      documentType: 'termo_demo',
      templateId: template?.id,
      headerHtml: input.headerHtml ?? template?.headerHtml,
      bodyHtml: composedBodyHtml,
      footerHtml: input.footerHtml ?? template?.footerHtml,
      showOrganizationLogo: input.showOrganizationLogo ?? template?.showOrganizationLogo ?? true,
      logoLabel: input.logoLabel ?? template?.logoLabel,
      content: extractPlainTextFromHtml(composedBodyHtml),
      treatmentPlanId: treatmentPlan?.id,
      budgetId: budget?.id,
      legalGuardianNameSnapshot: snapshotRes.snapshot.legalGuardianName,
      legalGuardianContactSnapshot: snapshotRes.snapshot.legalGuardianContact,
      financialGuardianNameSnapshot: snapshotRes.snapshot.financialGuardianName,
      financialGuardianContactSnapshot: snapshotRes.snapshot.financialGuardianContact,
      serviceAgreement: snapshotRes.snapshot,
      finalize: input.finalize,
      finalizedByName: input.finalizedByName,
    });
  },

  // =========================================================================
  // REVOGAÇÃO SEPARADA DE CONSENTIMENTO / AUTORIZAÇÃO (v0.12.4)
  // =========================================================================
  async revokeDocumentAuthorization(
    documentId: EntityId,
    input: RevokeDocumentAuthorizationInput
  ): Promise<RepositoryResult<{ revocation: DocumentAuthorizationRevocation; document: ClinicalDocumentRecord }>> {
    const modeError = getIncompatibleCrossModuleWriteError('clinical_records');
    if (modeError) {
      return { ok: false, error: modeError };
    }
    const permError = checkDocumentPermission(
      input.effectivePermissions,
      ['documents.authorizations.revoke'],
      'Permissão insuficiente para revogar consentimentos ou autorizações.'
    );
    if (permError) {
      return { ok: false, error: permError };
    }
    const reason = input.reason?.trim();
    if (!reason) {
      return { ok: false, error: 'Informe o motivo da revogação do consentimento ou autorização.' };
    }
    const revokedByName = input.revokedByName?.trim();
    if (!revokedByName) {
      return { ok: false, error: 'Informe o responsável pelo registro da revogação.' };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const existing = (store.clinicalDocuments ?? []).find((d) => d.id === documentId);
    if (!existing) {
      return { ok: false, error: 'Documento demonstrativo não encontrado.' };
    }
    if (
      existing.organizationId !== store.selectedOrganizationId ||
      existing.clinicId !== store.selectedClinicId
    ) {
      return { ok: false, error: 'Documento não pertence à organização/clínica ativa.' };
    }
    if (existing.status !== 'finalized') {
      return {
        ok: false,
        error: 'Apenas termos/autorizações finalizados podem receber registro de revogação.',
      };
    }

    const scope: AuthorizationScopeKind | null =
      existing.consentSections?.authorizationScope ??
      (existing.category ? resolveAuthorizationScopeForCategory(existing.category) : null);

    if (!scope || scope === 'service_agreement') {
      return {
        ok: false,
        error:
          'Revogação independente aplica-se apenas a consentimentos informados e autorizações separadas (uso de imagem, comunicação, administrativa ou dados). Para contratos, utilize Distrato ou Aditivo.',
      };
    }

    if (existing.revokedAt) {
      return {
        ok: false,
        error: 'Este consentimento/autorização já possui revogação registrada no histórico.',
      };
    }

    const now = new Date().toISOString();
    const revocation: DocumentAuthorizationRevocation = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      documentId: existing.id,
      patientId: existing.patientId,
      authorizationScope: scope,
      revokedAt: now,
      revokedByName,
      reason,
      notes: input.notes?.trim() || undefined,
      createdAt: now,
      updatedAt: now,
    };

    // Preserva 100% do conteúdo e snapshot histórico original; apenas apenda metadado de revogação.
    const updatedDoc: ClinicalDocumentRecord = {
      ...existing,
      revokedAt: now,
      revocationId: revocation.id,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      clinicalDocuments: (store.clinicalDocuments ?? []).map((d) =>
        d.id === existing.id ? updatedDoc : d
      ),
      documentRevocations: [revocation, ...(store.documentRevocations ?? [])],
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: { revocation, document: updatedDoc } };
  },

  // =========================================================================
  // EXCLUSÃO DE RASCUNHO E DUPLICAÇÃO (PRESERVADOS DE 019-A)
  // =========================================================================
  async deleteDraftDocument(
    documentId: EntityId,
    effectivePermissions?: readonly PermissionCode[]
  ): Promise<RepositoryResult<{ deletedId: EntityId }>> {
    const modeError = getIncompatibleCrossModuleWriteError('clinical_records');
    if (modeError) {
      return { ok: false, error: modeError };
    }
    const permError = checkDocumentPermission(
      effectivePermissions,
      ['documents.generate', 'documents.contracts.manage', 'documents.consents.manage'],
      'Permissão insuficiente para descartar rascunhos de documentos.'
    );
    if (permError) {
      return { ok: false, error: permError };
    }
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const existing = (store.clinicalDocuments ?? []).find((d) => d.id === documentId);
    if (!existing) {
      return { ok: false, error: 'Documento demonstrativo não encontrado.' };
    }
    if (
      existing.organizationId !== store.selectedOrganizationId ||
      existing.clinicId !== store.selectedClinicId
    ) {
      return {
        ok: false,
        error: 'Documento demonstrativo não pertence à organização/clínica ativa.',
      };
    }
    if (!canDeleteClinicalDocumentDraft(existing)) {
      return {
        ok: false,
        error:
          existing.status === 'canceled'
            ? 'Documentos demonstrativos cancelados são preservados no histórico e não podem ser excluídos.'
            : 'Documentos demonstrativos finalizados são preservados no histórico e não podem ser excluídos.',
      };
    }

    const refError = findDocumentReferencesError(store, documentId);
    if (refError) {
      return { ok: false, error: refError };
    }

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      clinicalDocuments: (store.clinicalDocuments ?? []).filter((d) => d.id !== documentId),
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: { deletedId: documentId } };
  },

  async duplicateAsDraft(
    sourceDocumentId: EntityId,
    overrideProfessionalId?: EntityId,
    effectivePermissions?: readonly PermissionCode[]
  ): Promise<RepositoryResult<ClinicalDocumentRecord>> {
    const modeError = getIncompatibleCrossModuleWriteError('clinical_records');
    if (modeError) {
      return { ok: false, error: modeError };
    }
    const permError = checkDocumentPermission(
      effectivePermissions,
      ['documents.generate', 'documents.contracts.manage', 'documents.consents.manage'],
      'Permissão insuficiente para duplicar documentos.'
    );
    if (permError) {
      return { ok: false, error: permError };
    }
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const source = (store.clinicalDocuments ?? []).find((d) => d.id === sourceDocumentId);
    if (!source) {
      return { ok: false, error: 'Documento demonstrativo de origem não encontrado.' };
    }
    if (
      source.organizationId !== store.selectedOrganizationId ||
      source.clinicId !== store.selectedClinicId
    ) {
      return {
        ok: false,
        error: 'Documento demonstrativo não pertence à organização/clínica ativa.',
      };
    }

    const targetProfessionalId = overrideProfessionalId ?? source.professionalId;
    const linkError = validateDocumentLinks(store, {
      patientId: source.patientId,
      professionalId: targetProfessionalId,
      appointmentId: source.appointmentId,
      clinicalNoteId: source.clinicalNoteId,
      serviceLocationId: source.serviceLocationId,
      treatmentPlanId: source.treatmentPlanId,
      budgetId: source.budgetId,
      surgicalCaseId: source.surgicalCaseId,
    });
    if (linkError) {
      return { ok: false, error: linkError };
    }

    const baseTitle = source.title.replace(/\s*\(Cópia\)$/i, '').trim();
    const copyTitle = `${baseTitle} (Cópia)`.slice(0, 180);
    const now = new Date().toISOString();

    const duplicated: ClinicalDocumentRecord = {
      ...source,
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      patientId: source.patientId,
      professionalId: targetProfessionalId,
      title: copyTitle,
      status: 'draft',
      renderedHtmlSnapshot: undefined,
      renderedPlainTextSnapshot: undefined,
      resolvedFieldsSnapshot: undefined,
      isAmendment: false,
      amendedDocumentId: undefined,
      amendmentReason: undefined,
      issuedAt: undefined,
      finalizedAt: undefined,
      finalizedByName: undefined,
      canceledAt: undefined,
      canceledByName: undefined,
      cancellationReason: undefined,
      previousStatusBeforeCancel: undefined,
      revokedAt: undefined,
      revocationId: undefined,
      versionNumber: 1,
      createdAt: now,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      clinicalDocuments: [duplicated, ...(store.clinicalDocuments ?? [])],
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: duplicated };
  },
};
