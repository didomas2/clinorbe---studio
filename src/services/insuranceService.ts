import { createDefaultInsuranceSettings } from '@/src/data/insuranceSeedData';
import {
  computeAuthorizationStatusFromItems,
  computeFinancialResponsibilitySplit,
  parseContractualTableCsvPreview,
  resolveEffectiveEligibilityStatus,
  validateAuthorizationConsumption,
} from '@/src/domain/insurance/insuranceRules';
import { getTodayIsoDate, isValidCivilDate } from '@/src/lib/date';
import { DEFAULT_LOCALE_CONFIG } from '@/src/lib/locale';
import { getIncompatibleCrossModuleWriteError } from '@/src/lib/persistenceMode';
import { generateUuid } from '@/src/lib/uuid';
import { clinicStoreRepository } from '@/src/repositories/persistenceAdapter';
import type {
  AuthorizationItem,
  AuthorizationItemStatus,
  AuthorizationRequest,
  AuthorizationStatus,
  BasisPoints,
  ContractualPriceEntry,
  EligibilityStatus,
  EligibilityVerification,
  EligibilityVerificationSource,
  EntityId,
  InsuranceModuleSettings,
  InsuranceOperator,
  InsuranceOperatorCategory,
  InsuranceOperatorStatus,
  InsurancePlan,
  InsuranceProviderContract,
  MoneyCents,
  PatientInsurance,
  PatientInsuranceDependency,
  PatientInsuranceStatus,
  ProcedureTerminologyMapping,
  ProviderContractHolderKind,
  RepositoryResult,
  StorageSchemaV1,
  TerminologyEntry,
  TerminologySourceTable,
  TerminologyVerificationStatus,
} from '@/src/types/models';

// ============================================================================
// HEALTHTECH — SERVIÇO DE CONVÊNIOS (OPERADORAS, PLANOS, TUSS, BENEFICIÁRIOS,
// ELEGIBILIDADE E AUTORIZAÇÕES) — PACOTE 018 (018-B a 018-E)
// ============================================================================

async function readStoreGuarded(): Promise<RepositoryResult<StorageSchemaV1>> {
  const modeErr = getIncompatibleCrossModuleWriteError('Convênios e Saúde Suplementar');
  if (modeErr) return { ok: false, error: modeErr };
  const res = await clinicStoreRepository.getStore();
  if (!res.ok || !res.data) {
    return { ok: false, error: res.error ?? 'Erro ao carregar dados de convênios.' };
  }
  return { ok: true, data: res.data };
}

export interface CreateInsuranceOperatorInput {
  tradeName: string;
  legalName: string;
  ansRegistrationNumber?: string;
  cnpj?: string;
  category: InsuranceOperatorCategory;
  administrativeContact?: string;
  billingContact?: string;
  portalUrl?: string;
  commercialConditions?: string;
  paymentTermDays: number;
  billingCycleDescription?: string;
  submissionDeadlineDays: number;
  contractReferences?: string;
  status?: InsuranceOperatorStatus;
  notes?: string;
}

export interface CreateInsurancePlanInput {
  operatorId: EntityId;
  name: string;
  category: InsuranceOperatorCategory;
  reportedCoverage?: string;
  contractualConditions?: string;
  requiresAuthorization: boolean;
  hasCopayment: boolean;
  defaultCopaymentPercentBp?: BasisPoints;
  defaultCopaymentFixedCents?: MoneyCents;
  priceTableName?: string;
  effectiveFrom: string;
  effectiveTo?: string;
  notes?: string;
}

export interface CreateProviderContractInput {
  operatorId: EntityId;
  holderKind: ProviderContractHolderKind;
  clinicId?: EntityId;
  serviceLocationId?: EntityId;
  professionalId?: EntityId;
  providerCodeAtOperator: string;
  commercialRules: string;
  effectiveFrom: string;
  effectiveTo?: string;
  changedByName: string;
  notes?: string;
}

export interface CreateTerminologyEntryInput {
  code: string;
  description: string;
  sourceTable: TerminologySourceTable;
  tableVersion: string;
  effectiveFrom: string;
  effectiveTo?: string;
  sourceReference: string;
  verificationStatus: TerminologyVerificationStatus;
}

export interface CreateProcedureTerminologyMappingInput {
  procedureId: EntityId;
  terminologyEntryId: EntityId;
  effectiveFrom: string;
  effectiveTo?: string;
  notes?: string;
}

export interface CreateContractualPriceInput {
  operatorId: EntityId;
  planId?: EntityId;
  procedureId: EntityId;
  terminologyEntryId?: EntityId;
  professionalId?: EntityId;
  serviceLocationId?: EntityId;
  unitValueCents: MoneyCents;
  operatorShareCents?: MoneyCents;
  patientCopaymentCents?: MoneyCents;
  maxQuantityPerGuide?: number;
  requiresAuthorization: boolean;
  contractualAdjustmentBp?: BasisPoints;
  effectiveFrom: string;
  effectiveTo?: string;
  notes?: string;
}

export interface CreatePatientInsuranceInput {
  patientId: EntityId;
  operatorId: EntityId;
  planId: EntityId;
  beneficiaryNumber: string;
  cardNumber: string;
  cardExpirationDate?: string;
  holderName: string;
  holderRelationship: PatientInsuranceDependency;
  legalGuardianName?: string;
  legalGuardianContact?: string;
  effectiveFrom: string;
  effectiveTo?: string;
  isPrimary?: boolean;
  status?: PatientInsuranceStatus;
  notes?: string;
}

export interface RecordEligibilityVerificationInput {
  patientId: EntityId;
  patientInsuranceId: EntityId;
  verifiedAt?: string;
  source: EligibilityVerificationSource;
  responsibleName: string;
  protocolNumber?: string;
  result: EligibilityStatus;
  validUntil?: string;
  notes?: string;
}

export interface CreateAuthorizationRequestInput {
  patientId: EntityId;
  patientInsuranceId: EntityId;
  professionalId: EntityId;
  requestedAt?: string;
  appointmentId?: EntityId;
  treatmentPlanId?: EntityId;
  surgicalCaseId?: EntityId;
  relatedDocumentIds?: EntityId[];
  requestProtocol?: string;
  status?: AuthorizationStatus;
  notes?: string;
  items: Array<{
    procedureId: EntityId;
    requestedQuantity: number;
    toothFdi?: string;
    dentalRegion?: string;
    dentalFaces?: string[];
  }>;
}

export interface RecordAuthorizationResponseInput {
  authorizationId: EntityId;
  authorizationPassword?: string;
  responseProtocol?: string;
  validUntil?: string;
  restrictions?: string;
  denialReason?: string;
  reportedResponse?: string;
  itemDecisions: Array<{
    itemId: EntityId;
    authorizedQuantity: number;
    status: AuthorizationItemStatus;
    denialReason?: string;
    restrictions?: string;
  }>;
}

export interface ConsumeAuthorizationItemInput {
  authorizationId: EntityId;
  authorizationItemId: EntityId;
  quantityToUse: number;
  usageKey: string;
  referenceDate?: string;
  guideId?: EntityId;
  appointmentId?: EntityId;
  clinicalReferenceId?: EntityId;
  patientId?: EntityId;
  patientInsuranceId?: EntityId;
  operatorId?: EntityId;
  planId?: EntityId;
  procedureId?: EntityId;
  servicePerformed?: boolean;
}

export const insuranceService = {
  // --------------------------------------------------------------------------
  // 018-B: OPERADORAS, PLANOS E CONTRATOS COM PRESTADORES
  // --------------------------------------------------------------------------

  async createOperator(
    input: CreateInsuranceOperatorInput
  ): Promise<RepositoryResult<InsuranceOperator>> {
    if (!input.tradeName.trim()) {
      return { ok: false, error: 'Informe o nome comercial da operadora.' };
    }
    if (!input.legalName.trim()) {
      return { ok: false, error: 'Informe a razão social fictícia da operadora.' };
    }
    if (!Number.isFinite(input.paymentTermDays) || input.paymentTermDays < 0) {
      return { ok: false, error: 'Prazo de pagamento inválido.' };
    }
    if (!Number.isFinite(input.submissionDeadlineDays) || input.submissionDeadlineDays < 0) {
      return { ok: false, error: 'Prazo de apresentação inválido.' };
    }

    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const nowIso = new Date().toISOString();
    const operator: InsuranceOperator = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      tradeName: input.tradeName.trim(),
      legalName: input.legalName.trim(),
      ansRegistrationNumber: input.ansRegistrationNumber?.trim() || undefined,
      // Nunca apresenta registro ANS informado manualmente como oficialmente verificado
      ansRegistrationVerified: false,
      cnpj: input.cnpj?.trim() || undefined,
      category: input.category,
      administrativeContact: input.administrativeContact?.trim() || undefined,
      billingContact: input.billingContact?.trim() || undefined,
      portalUrl: input.portalUrl?.trim() || undefined,
      commercialConditions: input.commercialConditions?.trim() || undefined,
      paymentTermDays: Math.round(input.paymentTermDays),
      billingCycleDescription: input.billingCycleDescription?.trim() || undefined,
      submissionDeadlineDays: Math.round(input.submissionDeadlineDays),
      contractReferences: input.contractReferences?.trim() || undefined,
      status: input.status ?? 'ativa',
      notes: input.notes?.trim() || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      insuranceOperators: [...(store.insuranceOperators ?? []), operator],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: operator };
  },

  async updateOperatorStatus(
    operatorId: EntityId,
    status: InsuranceOperatorStatus
  ): Promise<RepositoryResult<InsuranceOperator>> {
    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const existing = (store.insuranceOperators ?? []).find(
      (o) => o.id === operatorId && o.organizationId === store.selectedOrganizationId
    );
    if (!existing) return { ok: false, error: 'Operadora não encontrada na organização ativa.' };

    const updated: InsuranceOperator = {
      ...existing,
      status,
      updatedAt: new Date().toISOString(),
    };
    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      insuranceOperators: (store.insuranceOperators ?? []).map((o) =>
        o.id === updated.id ? updated : o
      ),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async createPlan(input: CreateInsurancePlanInput): Promise<RepositoryResult<InsurancePlan>> {
    if (!input.name.trim()) return { ok: false, error: 'Informe o nome do plano de saúde.' };
    if (!isValidCivilDate(input.effectiveFrom)) {
      return { ok: false, error: 'Data inicial de vigência inválida.' };
    }
    if (input.effectiveTo && (!isValidCivilDate(input.effectiveTo) || input.effectiveTo < input.effectiveFrom)) {
      return { ok: false, error: 'Data final de vigência inválida ou anterior à inicial.' };
    }

    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const orgId = store.selectedOrganizationId;
    const operator = (store.insuranceOperators ?? []).find(
      (o) => o.id === input.operatorId && o.organizationId === orgId
    );
    if (!operator) {
      return { ok: false, error: 'Operadora não encontrada ou incompatível com a organização ativa.' };
    }

    const nowIso = new Date().toISOString();
    const plan: InsurancePlan = {
      id: generateUuid(),
      organizationId: orgId,
      operatorId: operator.id,
      name: input.name.trim(),
      category: input.category,
      reportedCoverage: input.reportedCoverage?.trim() || undefined,
      contractualConditions: input.contractualConditions?.trim() || undefined,
      requiresAuthorization: input.requiresAuthorization,
      hasCopayment: input.hasCopayment,
      defaultCopaymentPercentBp: input.hasCopayment ? input.defaultCopaymentPercentBp : undefined,
      defaultCopaymentFixedCents: input.hasCopayment ? input.defaultCopaymentFixedCents : undefined,
      priceTableName: input.priceTableName?.trim() || undefined,
      effectiveFrom: input.effectiveFrom,
      effectiveTo: input.effectiveTo || undefined,
      status: 'ativo',
      notes: input.notes?.trim() || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      insurancePlans: [...(store.insurancePlans ?? []), plan],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: plan };
  },

  async createProviderContract(
    input: CreateProviderContractInput
  ): Promise<RepositoryResult<InsuranceProviderContract>> {
    if (!input.providerCodeAtOperator.trim()) {
      return { ok: false, error: 'Informe o identificador/código do prestador na operadora.' };
    }
    if (!input.commercialRules.trim()) {
      return { ok: false, error: 'Descreva as regras comerciais do contrato.' };
    }
    if (!isValidCivilDate(input.effectiveFrom)) {
      return { ok: false, error: 'Vigência inicial do contrato inválida.' };
    }

    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const orgId = store.selectedOrganizationId;
    const operator = (store.insuranceOperators ?? []).find(
      (o) => o.id === input.operatorId && o.organizationId === orgId
    );
    if (!operator) {
      return { ok: false, error: 'Operadora não encontrada na organização ativa.' };
    }

    if (input.professionalId) {
      const prof = store.professionals.find(
        (p) => p.id === input.professionalId && p.organizationId === orgId
      );
      if (!prof) return { ok: false, error: 'Profissional incompatível com a organização ativa.' };
    }

    if (input.serviceLocationId) {
      const loc = (store.serviceLocations ?? []).find(
        (l) => l.id === input.serviceLocationId && l.organizationId === orgId
      );
      if (!loc) return { ok: false, error: 'Unidade/local incompatível com a organização ativa.' };
    }

    const nowIso = new Date().toISOString();
    const contract: InsuranceProviderContract = {
      id: generateUuid(),
      organizationId: orgId,
      operatorId: operator.id,
      holderKind: input.holderKind,
      clinicId: input.clinicId || store.selectedClinicId,
      serviceLocationId: input.serviceLocationId || undefined,
      professionalId: input.professionalId || undefined,
      providerCodeAtOperator: input.providerCodeAtOperator.trim(),
      commercialRules: input.commercialRules.trim(),
      effectiveFrom: input.effectiveFrom,
      effectiveTo: input.effectiveTo || undefined,
      status: 'vigente',
      versionNumber: 1,
      history: [
        {
          versionNumber: 1,
          changedAt: nowIso,
          changedByName: input.changedByName.trim() || 'Admin Demo',
          summary: 'Registro inicial do contrato de credenciamento.',
          effectiveFrom: input.effectiveFrom,
          effectiveTo: input.effectiveTo || undefined,
          commercialRulesSummary: input.commercialRules.trim(),
        },
      ],
      notes: input.notes?.trim() || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      insuranceProviderContracts: [...(store.insuranceProviderContracts ?? []), contract],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: contract };
  },

  async updateProviderContractVersion(input: {
    contractId: EntityId;
    commercialRules: string;
    effectiveFrom: string;
    effectiveTo?: string;
    summary: string;
    changedByName: string;
  }): Promise<RepositoryResult<InsuranceProviderContract>> {
    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const existing = (store.insuranceProviderContracts ?? []).find(
      (c) => c.id === input.contractId && c.organizationId === store.selectedOrganizationId
    );
    if (!existing) return { ok: false, error: 'Contrato de prestador não encontrado.' };

    const nowIso = new Date().toISOString();
    const nextVersion = existing.versionNumber + 1;
    const updated: InsuranceProviderContract = {
      ...existing,
      commercialRules: input.commercialRules.trim(),
      effectiveFrom: input.effectiveFrom,
      effectiveTo: input.effectiveTo || undefined,
      versionNumber: nextVersion,
      history: [
        ...existing.history,
        {
          versionNumber: nextVersion,
          changedAt: nowIso,
          changedByName: input.changedByName.trim() || 'Admin Demo',
          summary: input.summary.trim() || 'Atualização contratual.',
          effectiveFrom: input.effectiveFrom,
          effectiveTo: input.effectiveTo || undefined,
          commercialRulesSummary: input.commercialRules.trim(),
        },
      ],
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      insuranceProviderContracts: (store.insuranceProviderContracts ?? []).map((c) =>
        c.id === updated.id ? updated : c
      ),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  // --------------------------------------------------------------------------
  // 018-C: TERMINOLOGIAS (TUSS/TISS) E TABELAS CONTRATUAIS
  // --------------------------------------------------------------------------

  async createTerminologyEntry(
    input: CreateTerminologyEntryInput
  ): Promise<RepositoryResult<TerminologyEntry>> {
    if (!input.code.trim() || !input.description.trim()) {
      return { ok: false, error: 'Informe código e descrição da terminologia.' };
    }
    if (!isValidCivilDate(input.effectiveFrom)) {
      return { ok: false, error: 'Data de vigência da terminologia inválida.' };
    }

    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const nowIso = new Date().toISOString();
    const entry: TerminologyEntry = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      code: input.code.trim(),
      description: input.description.trim(),
      sourceTable: input.sourceTable,
      tableVersion: input.tableVersion.trim() || 'DEMO',
      effectiveFrom: input.effectiveFrom,
      effectiveTo: input.effectiveTo || undefined,
      sourceReference:
        input.sourceReference.trim() ||
        'Registro manual local — verificar correspondência oficial na ANS/TUSS',
      verificationStatus: input.verificationStatus,
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      terminologyEntries: [...(store.terminologyEntries ?? []), entry],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: entry };
  },

  async mapProcedureToTerminology(
    input: CreateProcedureTerminologyMappingInput
  ): Promise<RepositoryResult<ProcedureTerminologyMapping>> {
    if (!isValidCivilDate(input.effectiveFrom)) {
      return { ok: false, error: 'Data inicial do mapeamento inválida.' };
    }
    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const orgId = store.selectedOrganizationId;
    const proc = (store.procedures ?? []).find(
      (p) => p.id === input.procedureId && p.organizationId === orgId
    );
    if (!proc) return { ok: false, error: 'Procedimento interno não encontrado na organização ativa.' };

    const term = (store.terminologyEntries ?? []).find(
      (t) => t.id === input.terminologyEntryId && t.organizationId === orgId
    );
    if (!term) return { ok: false, error: 'Código de terminologia não encontrado na organização ativa.' };

    const nowIso = new Date().toISOString();
    // Preserva mapeamentos históricos anteriores marcando-os como inativos sem apagar
    const nextExisting = (store.procedureTerminologyMappings ?? []).map((m) =>
      m.organizationId === orgId && m.procedureId === proc.id && m.active
        ? { ...m, active: false, effectiveTo: m.effectiveTo ?? input.effectiveFrom, updatedAt: nowIso }
        : m
    );

    const mapping: ProcedureTerminologyMapping = {
      id: generateUuid(),
      organizationId: orgId,
      procedureId: proc.id,
      terminologyEntryId: term.id,
      codeSnapshot: term.code,
      descriptionSnapshot: term.description,
      sourceTableSnapshot: term.sourceTable,
      tableVersionSnapshot: term.tableVersion,
      verificationStatusSnapshot: term.verificationStatus,
      effectiveFrom: input.effectiveFrom,
      effectiveTo: input.effectiveTo || undefined,
      active: true,
      notes: input.notes?.trim() || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      procedureTerminologyMappings: [...nextExisting, mapping],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: mapping };
  },

  /**
   * Cria nova entrada de tabela contratual (versionada).
   * Novo preço para vigência futura preserva integralmente os valores históricos de guias já emitidas.
   */
  async createContractualPriceEntry(
    input: CreateContractualPriceInput
  ): Promise<RepositoryResult<ContractualPriceEntry>> {
    if (!Number.isFinite(input.unitValueCents) || input.unitValueCents <= 0) {
      return { ok: false, error: 'Valor contratual unitário deve ser maior que zero.' };
    }
    if (!isValidCivilDate(input.effectiveFrom)) {
      return { ok: false, error: 'Data de vigência inválida.' };
    }

    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const orgId = store.selectedOrganizationId;

    const operator = (store.insuranceOperators ?? []).find(
      (o) => o.id === input.operatorId && o.organizationId === orgId
    );
    if (!operator) return { ok: false, error: 'Operadora incompatível com a organização ativa.' };

    let plan: InsurancePlan | undefined;
    if (input.planId) {
      plan = (store.insurancePlans ?? []).find(
        (p) => p.id === input.planId && p.organizationId === orgId && p.operatorId === operator.id
      );
      if (!plan) return { ok: false, error: 'Plano incompatível com a operadora/organização.' };
    }

    const proc = (store.procedures ?? []).find(
      (p) => p.id === input.procedureId && p.organizationId === orgId
    );
    if (!proc) return { ok: false, error: 'Procedimento interno incompatível com a organização ativa.' };

    const split = computeFinancialResponsibilitySplit({
      totalContractualCents: input.unitValueCents,
      explicitOperatorShareCents: input.operatorShareCents,
      explicitPatientCopaymentCents: input.patientCopaymentCents,
      plan,
    });
    if (!split.valid) return { ok: false, error: split.error };

    const sameKey = (store.contractualPriceEntries ?? []).filter(
      (e) =>
        e.organizationId === orgId &&
        e.operatorId === operator.id &&
        e.planId === input.planId &&
        e.procedureId === proc.id &&
        e.professionalId === input.professionalId &&
        e.serviceLocationId === input.serviceLocationId
    );
    const nextVersion = sameKey.reduce((max, e) => Math.max(max, e.versionNumber), 0) + 1;
    const nowIso = new Date().toISOString();

    const entry: ContractualPriceEntry = {
      id: generateUuid(),
      organizationId: orgId,
      operatorId: operator.id,
      planId: input.planId || undefined,
      procedureId: proc.id,
      terminologyEntryId: input.terminologyEntryId || undefined,
      professionalId: input.professionalId || undefined,
      serviceLocationId: input.serviceLocationId || undefined,
      unitValueCents: Math.round(input.unitValueCents),
      operatorShareCents: split.operatorShareCents,
      patientCopaymentCents: split.patientCopaymentCents,
      maxQuantityPerGuide: input.maxQuantityPerGuide,
      requiresAuthorization: input.requiresAuthorization,
      contractualAdjustmentBp: input.contractualAdjustmentBp,
      effectiveFrom: input.effectiveFrom,
      effectiveTo: input.effectiveTo || undefined,
      versionNumber: nextVersion,
      active: true,
      notes: input.notes?.trim() || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      contractualPriceEntries: [...(store.contractualPriceEntries ?? []), entry],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: entry };
  },

  async importContractualPricesCsv(input: {
    operatorId: EntityId;
    planId?: EntityId;
    csvText: string;
    defaultEffectiveFrom?: string;
    confirmed: boolean;
  }): Promise<RepositoryResult<{ importedCount: number; entries: ContractualPriceEntry[] }>> {
    if (!input.confirmed) {
      return { ok: false, error: 'Confirme explicitamente a prévia antes de importar a tabela CSV.' };
    }
    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const orgId = store.selectedOrganizationId;
    const operator = (store.insuranceOperators ?? []).find(
      (o) => o.id === input.operatorId && o.organizationId === orgId
    );
    if (!operator) return { ok: false, error: 'Operadora não encontrada na organização ativa.' };

    const defaultDate =
      input.defaultEffectiveFrom || getTodayIsoDate(DEFAULT_LOCALE_CONFIG.defaultTimezone);
    const preview = parseContractualTableCsvPreview(
      input.csvText,
      (store.procedures ?? []).filter((p) => p.organizationId === orgId),
      defaultDate
    );
    const validRows = preview.rows.filter((r) => r.valid && r.matchedProcedureId);
    if (validRows.length === 0) {
      return { ok: false, error: 'Nenhuma linha válida encontrada no CSV para importação.' };
    }

    const nowIso = new Date().toISOString();
    const created: ContractualPriceEntry[] = validRows.map((row) => ({
      id: generateUuid(),
      organizationId: orgId,
      operatorId: operator.id,
      planId: input.planId || undefined,
      procedureId: row.matchedProcedureId!,
      unitValueCents: row.unitValueCents,
      operatorShareCents: row.operatorShareCents ?? row.unitValueCents,
      patientCopaymentCents: row.patientCopaymentCents ?? 0,
      requiresAuthorization: row.requiresAuthorization,
      effectiveFrom: row.effectiveFrom,
      versionNumber: 1,
      active: true,
      notes: 'Importado via CSV demonstrativo com prévia confirmada.',
      createdAt: nowIso,
      updatedAt: nowIso,
    }));

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      contractualPriceEntries: [...(store.contractualPriceEntries ?? []), ...created],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: { importedCount: created.length, entries: created } };
  },

  // --------------------------------------------------------------------------
  // 018-D: BENEFICIÁRIOS (CONVÊNIOS DO PACIENTE) E ELEGIBILIDADE MANUAL
  // --------------------------------------------------------------------------

  async addPatientInsurance(
    input: CreatePatientInsuranceInput
  ): Promise<RepositoryResult<PatientInsurance>> {
    if (!input.beneficiaryNumber.trim() || !input.cardNumber.trim()) {
      return { ok: false, error: 'Informe número de beneficiário e número da carteirinha.' };
    }
    if (!input.holderName.trim()) {
      return { ok: false, error: 'Informe o nome do titular.' };
    }
    if (!isValidCivilDate(input.effectiveFrom)) {
      return { ok: false, error: 'Data de vigência do convênio inválida.' };
    }

    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const orgId = store.selectedOrganizationId;

    const patient = store.patients.find(
      (p) => p.id === input.patientId && p.organizationId === orgId
    );
    if (!patient) return { ok: false, error: 'Paciente incompatível com a organização ativa.' };

    const operator = (store.insuranceOperators ?? []).find(
      (o) => o.id === input.operatorId && o.organizationId === orgId
    );
    if (!operator) return { ok: false, error: 'Operadora incompatível com a organização ativa.' };

    const plan = (store.insurancePlans ?? []).find(
      (p) => p.id === input.planId && p.organizationId === orgId && p.operatorId === operator.id
    );
    if (!plan) return { ok: false, error: 'Plano não pertence à operadora ou organização ativa.' };

    const nowIso = new Date().toISOString();
    const existingForPatient = (store.patientInsurances ?? []).filter(
      (pi) => pi.organizationId === orgId && pi.patientId === patient.id
    );
    const shouldBePrimary = input.isPrimary ?? existingForPatient.length === 0;

    const nextExisting = shouldBePrimary
      ? (store.patientInsurances ?? []).map((pi) =>
          pi.organizationId === orgId && pi.patientId === patient.id
            ? { ...pi, isPrimary: false, updatedAt: nowIso }
            : pi
        )
      : (store.patientInsurances ?? []);

    const record: PatientInsurance = {
      id: generateUuid(),
      organizationId: orgId,
      patientId: patient.id,
      operatorId: operator.id,
      planId: plan.id,
      beneficiaryNumber: input.beneficiaryNumber.trim(),
      cardNumber: input.cardNumber.trim(),
      cardExpirationDate: input.cardExpirationDate || undefined,
      holderName: input.holderName.trim(),
      holderRelationship: input.holderRelationship,
      legalGuardianName: input.legalGuardianName?.trim() || patient.guardianName || undefined,
      legalGuardianContact:
        input.legalGuardianContact?.trim() || patient.guardianContact || undefined,
      effectiveFrom: input.effectiveFrom,
      effectiveTo: input.effectiveTo || undefined,
      isPrimary: shouldBePrimary,
      status: input.status ?? 'ativo',
      notes: input.notes?.trim() || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      patientInsurances: [...nextExisting, record],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: record };
  },

  async recordEligibilityVerification(
    input: RecordEligibilityVerificationInput
  ): Promise<RepositoryResult<EligibilityVerification>> {
    if (!input.responsibleName.trim()) {
      return { ok: false, error: 'Informe o responsável pela verificação manual.' };
    }
    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const orgId = store.selectedOrganizationId;

    const patIns = (store.patientInsurances ?? []).find(
      (pi) =>
        pi.id === input.patientInsuranceId &&
        pi.patientId === input.patientId &&
        pi.organizationId === orgId
    );
    if (!patIns) {
      return {
        ok: false,
        error: 'Vínculo de convênio do paciente não encontrado na organização ativa.',
      };
    }

    const todayIso = getTodayIsoDate(DEFAULT_LOCALE_CONFIG.defaultTimezone);
    const verifiedAt = input.verifiedAt || todayIso;
    if (!isValidCivilDate(verifiedAt)) {
      return { ok: false, error: 'Data de verificação inválida.' };
    }

    const nowIso = new Date().toISOString();
    const verification: EligibilityVerification = {
      id: generateUuid(),
      organizationId: orgId,
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      operatorId: patIns.operatorId,
      planId: patIns.planId,
      verifiedAt,
      source: input.source,
      responsibleName: input.responsibleName.trim(),
      protocolNumber: input.protocolNumber?.trim() || undefined,
      result: input.result,
      validUntil: input.validUntil || undefined,
      notes: input.notes?.trim() || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      eligibilityVerifications: [...(store.eligibilityVerifications ?? []), verification],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: verification };
  },

  evaluateLatestEligibility(
    verifications: readonly EligibilityVerification[],
    patientInsuranceId: EntityId,
    todayIso?: string
  ) {
    const refDate = todayIso || getTodayIsoDate(DEFAULT_LOCALE_CONFIG.defaultTimezone);
    const latest = [...verifications]
      .filter((v) => v.patientInsuranceId === patientInsuranceId)
      .sort((a, b) => b.verifiedAt.localeCompare(a.verifiedAt) || b.createdAt.localeCompare(a.createdAt))[0];
    return {
      latest: latest ?? null,
      evaluation: resolveEffectiveEligibilityStatus(latest, refDate),
    };
  },

  // --------------------------------------------------------------------------
  // 018-E: AUTORIZAÇÕES (SOLICITAÇÃO, RESPOSTA PARCIAL E CONSUMO)
  // --------------------------------------------------------------------------

  async createAuthorizationRequest(
    input: CreateAuthorizationRequestInput
  ): Promise<RepositoryResult<AuthorizationRequest>> {
    if (input.items.length === 0) {
      return { ok: false, error: 'Inclua ao menos um procedimento na solicitação de autorização.' };
    }
    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const orgId = store.selectedOrganizationId;

    const patIns = (store.patientInsurances ?? []).find(
      (pi) =>
        pi.id === input.patientInsuranceId &&
        pi.patientId === input.patientId &&
        pi.organizationId === orgId
    );
    if (!patIns) {
      return { ok: false, error: 'Convênio do paciente incompatível com a organização ativa.' };
    }

    const prof = store.professionals.find(
      (p) => p.id === input.professionalId && p.organizationId === orgId
    );
    if (!prof) return { ok: false, error: 'Profissional incompatível com a organização ativa.' };

    const nowIso = new Date().toISOString();
    const todayIso = getTodayIsoDate(DEFAULT_LOCALE_CONFIG.defaultTimezone);

    const items: AuthorizationItem[] = [];
    for (const rawItem of input.items) {
      if (!Number.isFinite(rawItem.requestedQuantity) || rawItem.requestedQuantity <= 0) {
        return { ok: false, error: 'Quantidade solicitada deve ser maior que zero.' };
      }
      const proc = (store.procedures ?? []).find(
        (p) => p.id === rawItem.procedureId && p.organizationId === orgId
      );
      if (!proc) return { ok: false, error: 'Procedimento incompatível com a organização ativa.' };

      const activeMap = (store.procedureTerminologyMappings ?? []).find(
        (m) => m.organizationId === orgId && m.procedureId === proc.id && m.active
      );

      items.push({
        id: generateUuid(),
        procedureId: proc.id,
        procedureNameSnapshot: proc.name,
        terminologyCodeSnapshot: activeMap?.codeSnapshot,
        requestedQuantity: Math.round(rawItem.requestedQuantity),
        authorizedQuantity: 0,
        usedQuantity: 0,
        status: 'solicitado',
        toothFdi: rawItem.toothFdi?.trim() || undefined,
        dentalRegion: rawItem.dentalRegion?.trim() || undefined,
        dentalFaces: rawItem.dentalFaces?.length ? [...rawItem.dentalFaces] : undefined,
      });
    }

    const authReq: AuthorizationRequest = {
      id: generateUuid(),
      organizationId: orgId,
      clinicId: store.selectedClinicId,
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      operatorId: patIns.operatorId,
      planId: patIns.planId,
      professionalId: prof.id,
      requestedAt: input.requestedAt || todayIso,
      appointmentId: input.appointmentId || undefined,
      treatmentPlanId: input.treatmentPlanId || undefined,
      surgicalCaseId: input.surgicalCaseId || undefined,
      relatedDocumentIds: input.relatedDocumentIds ?? [],
      requestProtocol: input.requestProtocol?.trim() || undefined,
      status: input.status ?? 'solicitada',
      items,
      usageRecords: [],
      notes: input.notes?.trim() || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      authorizationRequests: [...(store.authorizationRequests ?? []), authReq],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: authReq };
  },

  async recordAuthorizationResponse(
    input: RecordAuthorizationResponseInput
  ): Promise<RepositoryResult<AuthorizationRequest>> {
    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const orgId = store.selectedOrganizationId;
    const existing = (store.authorizationRequests ?? []).find(
      (a) => a.id === input.authorizationId && a.organizationId === orgId
    );
    if (!existing) return { ok: false, error: 'Solicitação de autorização não encontrada.' };

    const decisionById = new Map(input.itemDecisions.map((d) => [d.itemId, d]));
    const nextItems: AuthorizationItem[] = existing.items.map((item) => {
      const dec = decisionById.get(item.id);
      if (!dec) return item;
      const qty = Math.max(0, Math.min(item.requestedQuantity, Math.round(dec.authorizedQuantity)));
      let itemStatus: AuthorizationItemStatus = dec.status;
      if (qty === 0 && itemStatus === 'autorizado') itemStatus = 'negado';
      if (qty > 0 && qty < item.requestedQuantity) itemStatus = 'parcialmente_autorizado';
      return {
        ...item,
        authorizedQuantity: qty,
        status: itemStatus,
        denialReason: dec.denialReason?.trim() || item.denialReason,
        restrictions: dec.restrictions?.trim() || item.restrictions,
      };
    });

    const nextStatus = computeAuthorizationStatusFromItems(nextItems);
    const nowIso = new Date().toISOString();
    const todayIso = getTodayIsoDate(DEFAULT_LOCALE_CONFIG.defaultTimezone);

    const updated: AuthorizationRequest = {
      ...existing,
      authorizationPassword: input.authorizationPassword?.trim() || existing.authorizationPassword,
      responseProtocol: input.responseProtocol?.trim() || existing.responseProtocol,
      responseRecordedAt: todayIso,
      validUntil: input.validUntil || existing.validUntil,
      restrictions: input.restrictions?.trim() || existing.restrictions,
      denialReason: input.denialReason?.trim() || existing.denialReason,
      reportedResponse: input.reportedResponse?.trim() || existing.reportedResponse,
      status: nextStatus,
      items: nextItems,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      authorizationRequests: (store.authorizationRequests ?? []).map((a) =>
        a.id === updated.id ? updated : a
      ),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async consumeAuthorizationItem(
    input: ConsumeAuthorizationItemInput
  ): Promise<RepositoryResult<AuthorizationRequest>> {
    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const orgId = store.selectedOrganizationId;
    const existing = (store.authorizationRequests ?? []).find(
      (a) => a.id === input.authorizationId && a.organizationId === orgId
    );
    if (!existing) return { ok: false, error: 'Autorização não encontrada.' };

    const refDate =
      input.referenceDate || getTodayIsoDate(DEFAULT_LOCALE_CONFIG.defaultTimezone);
    const check = validateAuthorizationConsumption({
      authorization: existing,
      authorizationItemId: input.authorizationItemId,
      requestedQuantity: input.quantityToUse,
      usageKey: input.usageKey,
      referenceDate: refDate,
      expectedOrganizationId: orgId,
      expectedPatientId: input.patientId,
      expectedPatientInsuranceId: input.patientInsuranceId,
      expectedOperatorId: input.operatorId,
      expectedPlanId: input.planId,
      expectedProcedureId: input.procedureId,
      servicePerformed: input.servicePerformed,
    });
    if (!check.allowed) {
      return { ok: false, error: check.error };
    }

    const nowIso = new Date().toISOString();
    const updated: AuthorizationRequest = {
      ...existing,
      items: existing.items.map((it) =>
        it.id === input.authorizationItemId
          ? { ...it, usedQuantity: it.usedQuantity + Math.round(input.quantityToUse) }
          : it
      ),
      usageRecords: [
        ...existing.usageRecords,
        {
          id: generateUuid(),
          authorizationItemId: input.authorizationItemId,
          guideId: input.guideId,
          appointmentId: input.appointmentId,
          clinicalReferenceId: input.clinicalReferenceId,
          quantityUsed: Math.round(input.quantityToUse),
          usedAt: refDate,
          usageKey: input.usageKey,
        },
      ],
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      authorizationRequests: (store.authorizationRequests ?? []).map((a) =>
        a.id === updated.id ? updated : a
      ),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async updateInsuranceSettings(
    patch: Partial<
      Pick<
        InsuranceModuleSettings,
        'defaultEligibilityAlertDays' | 'defaultAuthorizationAlertDays' | 'defaultAppealAlertDays'
      >
    >
  ): Promise<RepositoryResult<InsuranceModuleSettings>> {
    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const nowIso = new Date().toISOString();
    const base =
      store.insuranceSettings ??
      createDefaultInsuranceSettings(store.selectedOrganizationId, nowIso);
    const updated: InsuranceModuleSettings = {
      ...base,
      defaultEligibilityAlertDays:
        patch.defaultEligibilityAlertDays ?? base.defaultEligibilityAlertDays,
      defaultAuthorizationAlertDays:
        patch.defaultAuthorizationAlertDays ?? base.defaultAuthorizationAlertDays,
      defaultAppealAlertDays: patch.defaultAppealAlertDays ?? base.defaultAppealAlertDays,
      tissOfficialComplianceClaimed: false,
      xmlOfficialTransmissionEnabled: false,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      insuranceSettings: updated,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },
};
