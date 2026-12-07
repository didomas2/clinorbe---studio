import type { PermissionCode } from '@/shared/authContracts';
import {
  buildInitialAttributionSnapshot,
  checkPromotionalContactEligibility,
  findCrmDuplicateCandidates,
  generateNextCampaignCode,
  generateNextLeadInternalCode,
  generateNextOpportunityCode,
  normalizeCrmPhone,
  normalizeNameTokens,
} from '@/src/domain/crm/crmLeadAndDuplicateRules';
import {
  createDefaultAcquisitionChannels,
  createDefaultCrmSettings,
  createDefaultMessageTemplates,
  createDefaultPipelineStages,
} from '@/src/domain/crm/crmLabelsAndDefaults';
import {
  buildConfigurableFollowUpCandidates,
  evaluateStageTransition,
} from '@/src/domain/crm/crmPipelineAndTaskRules';
import { isSafeMoneyCents } from '@/src/domain/financialMath';
import { getTodayIsoDate, isValidCivilDate } from '@/src/lib/date';
import { getIncompatibleCrossModuleWriteError } from '@/src/lib/persistenceMode';
import { generateUuid } from '@/src/lib/uuid';
import { clinicStoreRepository } from '@/src/repositories/persistenceAdapter';
import type {
  CrmAcquisitionChannel,
  CrmAcquisitionChannelCategory,
  CrmAttributionSnapshot,
  CrmCampaign,
  CrmCampaignInvestment,
  CrmCampaignManualMetrics,
  CrmCampaignPlatform,
  CrmCampaignStatus,
  CrmContactChannelType,
  CrmContactLog,
  CrmContactOutcome,
  CrmFollowUpSourceEventType,
  CrmInvestmentCategory,
  CrmInvestmentKind,
  CrmInvestmentSource,
  CrmLead,
  CrmLeadStatus,
  CrmMessageTemplate,
  CrmMessageTemplateCategory,
  CrmModuleSettings,
  CrmNonConversionReason,
  CrmOpportunity,
  CrmPatientContactPreference,
  CrmPipelineStage,
  CrmProfessionalReviewStatus,
  CrmPromotionalPermission,
  CrmStageSemanticCategory,
  CrmTask,
  CrmTaskPriority,
  CrmTaskStatus,
  CrmTaskType,
} from '@/src/types/crm';
import type {
  Budget,
  ContactPreference,
  EntityId,
  MoneyCents,
  RepositoryResult,
  StorageSchemaV1,
} from '@/src/types/models';
import type { PostOpContactLog } from '@/src/types/surgery';

export interface CrmActor {
  professionalId?: EntityId;
  name: string;
}

export interface CrmWriteOptions {
  effectivePermissions?: readonly PermissionCode[];
}

function guardCrmWrite(
  options?: CrmWriteOptions,
  requiredPermissions: PermissionCode[] = ['crm.manage']
): string | null {
  const modeErr = getIncompatibleCrossModuleWriteError('crm');
  if (modeErr) return modeErr;
  if (options?.effectivePermissions) {
    const hasAny = requiredPermissions.some((p) => options.effectivePermissions!.includes(p));
    if (!hasAny) {
      return `Permissão insuficiente para executar esta operação (${requiredPermissions.join(' ou ')}).`;
    }
  }
  return null;
}

function getEffectiveBudgetAcceptedCents(budget: Budget): MoneyCents {
  if (budget.partialAcceptance && budget.acceptedTotalCents !== undefined) {
    return Math.max(0, budget.acceptedTotalCents);
  }
  return budget.netTotalCents;
}

function ensureCrmCollections(store: StorageSchemaV1, nowIso: string): StorageSchemaV1 {
  const orgId = store.selectedOrganizationId;
  return {
    ...store,
    crmAcquisitionChannels:
      store.crmAcquisitionChannels && store.crmAcquisitionChannels.length > 0
        ? store.crmAcquisitionChannels
        : createDefaultAcquisitionChannels(orgId, nowIso),
    crmLeads: store.crmLeads ?? [],
    crmPipelineStages:
      store.crmPipelineStages && store.crmPipelineStages.length > 0
        ? store.crmPipelineStages
        : createDefaultPipelineStages(orgId, nowIso),
    crmOpportunities: store.crmOpportunities ?? [],
    crmContactLogs: store.crmContactLogs ?? [],
    crmTasks: store.crmTasks ?? [],
    crmMessageTemplates:
      store.crmMessageTemplates && store.crmMessageTemplates.length > 0
        ? store.crmMessageTemplates
        : createDefaultMessageTemplates(orgId, nowIso),
    crmCampaigns: store.crmCampaigns ?? [],
    crmCampaignInvestments: store.crmCampaignInvestments ?? [],
    crmPatientContactPreferences: store.crmPatientContactPreferences ?? [],
    crmSettings: store.crmSettings ?? createDefaultCrmSettings(orgId, nowIso),
  };
}

async function loadStore(): Promise<RepositoryResult<StorageSchemaV1>> {
  const res = await clinicStoreRepository.getStore();
  if (!res.ok || !res.data) {
    return { ok: false, error: res.error ?? 'Armazenamento local indisponível.' };
  }
  return { ok: true, data: ensureCrmCollections(res.data, new Date().toISOString()) };
}

export interface SaveLeadInput {
  id?: EntityId;
  name: string;
  phone: string;
  email?: string;
  acquisitionChannelId?: EntityId;
  initialContactChannel: CrmContactChannelType;
  campaignId?: EntityId;
  firstContactDate: string;
  interestProfessionalId?: EntityId;
  interestSpecialty?: string;
  interestService?: string;
  careStructureProfileId?: EntityId;
  commercialOwnerName: string;
  commercialOwnerProfessionalId?: EntityId;
  contactPreference: ContactPreference;
  status?: CrmLeadStatus;
  linkedPatientId?: EntityId;
  isExistingPatientLead?: boolean;
  promotionalContactPermission?: CrmPromotionalPermission;
  optedOutPromotional?: boolean;
  administrativeNotes?: string;
  // Atribuição detalhada opcional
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
  attributionNotes?: string;
  /** Quando true, também cria oportunidade inicial no Pipeline caso seja novo lead. */
  createInitialOpportunity?: boolean;
  estimatedValueCents?: MoneyCents;
  /** Confirmação explícita quando há alerta de possível duplicidade. */
  ignoreDuplicateWarning?: boolean;
}

export interface SaveOpportunityInput {
  id?: EntityId;
  leadId?: EntityId;
  patientId?: EntityId;
  serviceInterest: string;
  procedureId?: EntityId;
  specialty?: string;
  professionalId?: EntityId;
  careStructureProfileId?: EntityId;
  commercialOwnerName: string;
  commercialOwnerProfessionalId?: EntityId;
  stageId: EntityId;
  estimatedValueCents?: MoneyCents;
  linkedBudgetId?: EntityId;
  linkedAppointmentId?: EntityId;
  linkedTreatmentPlanId?: EntityId;
  acquisitionChannelId?: EntityId;
  campaignId?: EntityId;
  nextAction?: string;
  nextActionDate?: string;
  isRecurringPatientConversion?: boolean;
  administrativeNotes?: string;
}

export const crmService = {
  // --------------------------------------------------------------------------
  // 013-A: Canais de Aquisição & Leads
  // --------------------------------------------------------------------------
  async saveAcquisitionChannel(input: {
    id?: EntityId;
    name: string;
    code?: string;
    category: CrmAcquisitionChannelCategory;
    isPaidMedia: boolean;
    active?: boolean;
    description?: string;
  }): Promise<RepositoryResult<CrmAcquisitionChannel>> {
    const loaded = await loadStore();
    if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
    const store = loaded.data;
    const orgId = store.selectedOrganizationId;
    const nowIso = new Date().toISOString();

    const trimmedName = input.name.trim();
    if (!trimmedName) return { ok: false, error: 'Informe o nome do canal de aquisição.' };

    const channels = store.crmAcquisitionChannels ?? [];
    const duplicate = channels.find(
      (c) =>
        c.organizationId === orgId &&
        c.id !== input.id &&
        c.name.trim().toLowerCase() === trimmedName.toLowerCase()
    );
    if (duplicate) {
      return { ok: false, error: `Já existe um canal chamado "${duplicate.name}".` };
    }

    let saved: CrmAcquisitionChannel;
    let nextChannels: CrmAcquisitionChannel[];

    if (input.id) {
      const existing = channels.find((c) => c.id === input.id && c.organizationId === orgId);
      if (!existing) return { ok: false, error: 'Canal de aquisição não encontrado.' };
      saved = {
        ...existing,
        name: trimmedName,
        code: input.code?.trim().toUpperCase() || existing.code,
        category: input.category,
        isPaidMedia: input.isPaidMedia,
        active: input.active ?? existing.active,
        description: input.description?.trim() || undefined,
        updatedAt: nowIso,
      };
      nextChannels = channels.map((c) => (c.id === saved.id ? saved : c));
    } else {
      const autoCode =
        input.code?.trim().toUpperCase() ||
        trimmedName
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^A-Za-z0-9]/g, '')
          .slice(0, 8)
          .toUpperCase() ||
        'CANAL';
      saved = {
        id: generateUuid(),
        organizationId: orgId,
        code: autoCode,
        name: trimmedName,
        category: input.category,
        isPaidMedia: input.isPaidMedia,
        isSystemDefault: false,
        active: input.active ?? true,
        description: input.description?.trim() || undefined,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      nextChannels = [...channels, saved];
    }

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      crmAcquisitionChannels: nextChannels,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: saved };
  },

  async saveLead(
    input: SaveLeadInput,
    actor: CrmActor,
    options?: CrmWriteOptions
  ): Promise<
    RepositoryResult<CrmLead> & {
      duplicateWarning?: ReturnType<typeof findCrmDuplicateCandidates>;
    }
  > {
    const guardErr = guardCrmWrite(options);
    if (guardErr) return { ok: false, error: guardErr };

    const loaded = await loadStore();
    if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
    const store = loaded.data;
    const orgId = store.selectedOrganizationId;
    const clinicId = store.selectedClinicId;
    const nowIso = new Date().toISOString();

    const name = input.name.trim();
    const phone = input.phone.trim();
    if (!name) return { ok: false, error: 'Informe o nome do lead.' };
    if (!phone) return { ok: false, error: 'Informe o telefone de contato do lead.' };
    if (!isValidCivilDate(input.firstContactDate)) {
      return { ok: false, error: 'Informe uma data válida para o primeiro contato.' };
    }

    const orgLeads = (store.crmLeads ?? []).filter((l) => l.organizationId === orgId);
    const orgPatients = store.patients.filter((p) => p.organizationId === orgId);

    // Detecção de possível duplicidade sem mesclagem automática
    if (!input.id && !input.ignoreDuplicateWarning) {
      const candidates = findCrmDuplicateCandidates({
        name,
        phone,
        email: input.email,
        existingLeads: orgLeads,
        existingPatients: orgPatients,
      });
      if (candidates.length > 0) {
        return {
          ok: false,
          error:
            'Possível duplicidade detectada por telefone, e-mail ou nome. Revise os registros existentes ou confirme o cadastro separado.',
          duplicateWarning: candidates,
        };
      }
    }

    // Validar referências organizacionais
    const channels = store.crmAcquisitionChannels ?? [];
    if (
      input.acquisitionChannelId &&
      !channels.some((c) => c.id === input.acquisitionChannelId && c.organizationId === orgId)
    ) {
      return { ok: false, error: 'Canal de aquisição inválido para esta organização.' };
    }
    const campaigns = store.crmCampaigns ?? [];
    const linkedCampaign = input.campaignId
      ? campaigns.find((c) => c.id === input.campaignId && c.organizationId === orgId)
      : undefined;
    if (input.campaignId && !linkedCampaign) {
      return { ok: false, error: 'Campanha informada não encontrada nesta organização.' };
    }
    if (
      input.linkedPatientId &&
      !orgPatients.some((p) => p.id === input.linkedPatientId)
    ) {
      return { ok: false, error: 'Paciente vinculado não pertence a esta organização.' };
    }

    if (
      input.interestProfessionalId &&
      !store.professionals.some(
        (p) => p.id === input.interestProfessionalId && p.organizationId === orgId
      )
    ) {
      return { ok: false, error: 'Profissional de interesse não pertence a esta organização.' };
    }
    if (
      input.referringProfessionalId &&
      !store.professionals.some(
        (p) => p.id === input.referringProfessionalId && p.organizationId === orgId
      )
    ) {
      return { ok: false, error: 'Profissional indicador não pertence a esta organização.' };
    }

    const normalizedPhone = normalizeCrmPhone(phone);
    let savedLead: CrmLead;
    let nextLeads: CrmLead[];
    let nextOpps = store.crmOpportunities ?? [];

    if (input.id) {
      const existing = orgLeads.find((l) => l.id === input.id);
      if (!existing) return { ok: false, error: 'Lead não encontrado.' };

      savedLead = {
        ...existing,
        name,
        phone,
        normalizedPhone,
        email: input.email?.trim() || undefined,
        initialContactChannel: input.initialContactChannel,
        campaignId: input.campaignId || undefined,
        firstContactDate: input.firstContactDate,
        interestProfessionalId: input.interestProfessionalId || undefined,
        interestSpecialty: input.interestSpecialty?.trim() || undefined,
        interestService: input.interestService?.trim() || undefined,
        careStructureProfileId: input.careStructureProfileId || undefined,
        commercialOwnerName: input.commercialOwnerName.trim() || actor.name,
        commercialOwnerProfessionalId: input.commercialOwnerProfessionalId || undefined,
        contactPreference: input.contactPreference,
        status: input.status ?? existing.status,
        linkedPatientId: input.linkedPatientId ?? existing.linkedPatientId,
        isExistingPatientLead: input.isExistingPatientLead ?? existing.isExistingPatientLead,
        promotionalContactPermission:
          input.promotionalContactPermission ?? existing.promotionalContactPermission,
        optedOutPromotional: input.optedOutPromotional ?? existing.optedOutPromotional,
        optOutRecordedAt:
          input.optedOutPromotional && !existing.optedOutPromotional
            ? nowIso
            : existing.optOutRecordedAt,
        administrativeNotes: input.administrativeNotes?.trim() || undefined,
        updatedAt: nowIso,
      };
      nextLeads = (store.crmLeads ?? []).map((l) => (l.id === savedLead.id ? savedLead : l));
    } else {
      const attribution = buildInitialAttributionSnapshot({
        acquisitionChannelId: input.acquisitionChannelId || undefined,
        channels,
        campaignId: linkedCampaign?.id,
        campaignName: linkedCampaign?.name,
        medium: input.medium,
        adIdentifier: input.adIdentifier,
        utmSource: input.utmSource,
        utmMedium: input.utmMedium,
        utmCampaign: input.utmCampaign,
        utmContent: input.utmContent,
        utmTerm: input.utmTerm,
        declaredOriginByPatient: input.declaredOriginByPatient,
        referringProfessionalId: input.referringProfessionalId,
        referringProfessionalName: input.referringProfessionalName,
        referralNotes: input.referralNotes,
        notes: input.attributionNotes,
      });

      savedLead = {
        id: generateUuid(),
        organizationId: orgId,
        clinicId,
        internalCode: generateNextLeadInternalCode(orgLeads),
        name,
        phone,
        normalizedPhone,
        email: input.email?.trim() || undefined,
        acquisitionChannelId: input.acquisitionChannelId || undefined,
        initialContactChannel: input.initialContactChannel,
        campaignId: linkedCampaign?.id,
        firstContactDate: input.firstContactDate,
        interestProfessionalId: input.interestProfessionalId || undefined,
        interestSpecialty: input.interestSpecialty?.trim() || undefined,
        interestService: input.interestService?.trim() || undefined,
        careStructureProfileId: input.careStructureProfileId || undefined,
        commercialOwnerName: input.commercialOwnerName.trim() || actor.name,
        commercialOwnerProfessionalId: input.commercialOwnerProfessionalId || undefined,
        contactPreference: input.contactPreference,
        status: input.status ?? 'novo',
        linkedPatientId: input.linkedPatientId || undefined,
        linkedPatientAt: input.linkedPatientId ? nowIso : undefined,
        isExistingPatientLead: Boolean(input.isExistingPatientLead || input.linkedPatientId),
        attribution,
        attributionHistory: [],
        promotionalContactPermission: input.promotionalContactPermission ?? 'nao_informado',
        optedOutPromotional: Boolean(input.optedOutPromotional),
        optOutRecordedAt: input.optedOutPromotional ? nowIso : undefined,
        administrativeNotes: input.administrativeNotes?.trim() || undefined,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      nextLeads = [savedLead, ...(store.crmLeads ?? [])];

      if (input.createInitialOpportunity) {
        const stages = store.crmPipelineStages ?? [];
        const firstStage =
          stages.find((s) => s.semanticCategory === 'novo_contato' && s.active) ??
          [...stages].sort((a, b) => a.order - b.order)[0];
        if (firstStage) {
          const newOpp: CrmOpportunity = {
            id: generateUuid(),
            organizationId: orgId,
            clinicId,
            code: generateNextOpportunityCode(nextOpps.map((o) => o.code)),
            leadId: savedLead.id,
            patientId: savedLead.linkedPatientId,
            serviceInterest: savedLead.interestService || 'Avaliação inicial',
            specialty: savedLead.interestSpecialty,
            professionalId: savedLead.interestProfessionalId,
            careStructureProfileId: savedLead.careStructureProfileId,
            commercialOwnerName: savedLead.commercialOwnerName,
            commercialOwnerProfessionalId: savedLead.commercialOwnerProfessionalId,
            stageId: firstStage.id,
            estimatedValueCents:
              input.estimatedValueCents !== undefined &&
              isSafeMoneyCents(input.estimatedValueCents) &&
              input.estimatedValueCents >= 0
                ? input.estimatedValueCents
                : undefined,
            acquisitionChannelId: savedLead.acquisitionChannelId,
            campaignId: savedLead.campaignId,
            lastMovedAt: nowIso,
            status: 'aberta',
            isRecurringPatientConversion: savedLead.isExistingPatientLead,
            stageHistory: [
              {
                id: generateUuid(),
                movedAt: nowIso,
                toStageId: firstStage.id,
                toStageNameSnapshot: firstStage.name,
                toSemanticCategory: firstStage.semanticCategory,
                movedByName: actor.name,
                movedByProfessionalId: actor.professionalId,
                method: 'workflow',
                note: 'Oportunidade criada no cadastro do lead.',
              },
            ],
            reopenHistory: [],
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          nextOpps = [newOpp, ...nextOpps];
        }
      }
    }

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      crmLeads: nextLeads,
      crmOpportunities: nextOpps,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: savedLead };
  },

  /**
   * Corrige ou atualiza atribuição de origem preservando integralmente o histórico auditável.
   */
  async updateLeadAttribution(
    params: {
      leadId: EntityId;
      firstOriginChannelId?: EntityId;
      latestOriginChannelId?: EntityId;
      campaignId?: EntityId;
      medium?: string;
      adIdentifier?: string;
      utmSource?: string;
      utmMedium?: string;
      utmCampaign?: string;
      utmContent?: string;
      utmTerm?: string;
      declaredOriginByPatient?: string;
      notes?: string;
      reason: string;
    },
    actor: CrmActor
  ): Promise<RepositoryResult<CrmLead>> {
    const loaded = await loadStore();
    if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
    const store = loaded.data;
    const orgId = store.selectedOrganizationId;
    const nowIso = new Date().toISOString();

    if (!params.reason.trim()) {
      return { ok: false, error: 'Informe a justificativa administrativa da alteração de origem.' };
    }

    const lead = (store.crmLeads ?? []).find(
      (l) => l.id === params.leadId && l.organizationId === orgId
    );
    if (!lead) return { ok: false, error: 'Lead não encontrado.' };

    const channels = store.crmAcquisitionChannels ?? [];
    const effectiveFirstId =
      params.firstOriginChannelId === undefined
        ? lead.attribution.firstOriginChannelId ?? lead.acquisitionChannelId
        : params.firstOriginChannelId || undefined;
    const firstCh = effectiveFirstId
      ? channels.find((c) => c.id === effectiveFirstId && c.organizationId === orgId)
      : undefined;
    const effectiveLatestId =
      params.latestOriginChannelId === undefined
        ? lead.attribution.latestOriginChannelId ?? firstCh?.id
        : params.latestOriginChannelId || undefined;
    const latestCh = effectiveLatestId
      ? channels.find((c) => c.id === effectiveLatestId && c.organizationId === orgId)
      : undefined;
    const effectiveCampaignId =
      params.campaignId === undefined ? lead.attribution.campaignId ?? lead.campaignId : params.campaignId || undefined;
    const camp = effectiveCampaignId
      ? (store.crmCampaigns ?? []).find(
          (c) => c.id === effectiveCampaignId && c.organizationId === orgId
        )
      : undefined;

    const nextAttribution: CrmAttributionSnapshot = {
      firstOriginChannelId: firstCh?.id,
      firstOriginChannelNameSnapshot: firstCh?.name,
      latestOriginChannelId: latestCh?.id ?? firstCh?.id,
      latestOriginChannelNameSnapshot: latestCh?.name ?? firstCh?.name,
      campaignId: camp?.id,
      campaignNameSnapshot: camp?.name,
      medium: params.medium === undefined ? lead.attribution.medium : params.medium.trim() || undefined,
      adIdentifier:
        params.adIdentifier === undefined
          ? lead.attribution.adIdentifier
          : params.adIdentifier.trim() || undefined,
      utmSource:
        params.utmSource === undefined
          ? lead.attribution.utmSource
          : params.utmSource.trim() || undefined,
      utmMedium:
        params.utmMedium === undefined
          ? lead.attribution.utmMedium
          : params.utmMedium.trim() || undefined,
      utmCampaign:
        params.utmCampaign === undefined
          ? lead.attribution.utmCampaign
          : params.utmCampaign.trim() || undefined,
      utmContent:
        params.utmContent === undefined
          ? lead.attribution.utmContent
          : params.utmContent.trim() || undefined,
      utmTerm:
        params.utmTerm === undefined ? lead.attribution.utmTerm : params.utmTerm.trim() || undefined,
      declaredOriginByPatient:
        params.declaredOriginByPatient === undefined
          ? lead.attribution.declaredOriginByPatient
          : params.declaredOriginByPatient.trim() || undefined,
      notes: params.notes === undefined ? lead.attribution.notes : params.notes.trim() || undefined,
    };

    const updatedLead: CrmLead = {
      ...lead,
      acquisitionChannelId: firstCh?.id,
      campaignId: camp?.id,
      attribution: nextAttribution,
      attributionHistory: [
        {
          id: generateUuid(),
          changedAt: nowIso,
          changedByName: actor.name,
          changedByProfessionalId: actor.professionalId,
          reason: params.reason.trim(),
          previous: lead.attribution,
          next: nextAttribution,
        },
        ...lead.attributionHistory,
      ],
      updatedAt: nowIso,
    };

    const nextLeads = (store.crmLeads ?? []).map((l) => (l.id === lead.id ? updatedLead : l));
    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      crmLeads: nextLeads,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updatedLead };
  },

  /**
   * Vincula um lead a um paciente existente (ou recém-criado via PatientFormModal).
   * Preserva origem, campanha, histórico de contatos e oportunidades.
   * Nunca cria anamnese automática nem contabiliza cadastro como contratação.
   */
  async linkLeadToPatient(
    params: {
      leadId: EntityId;
      patientId: EntityId;
      isExistingPatientBeforeLead?: boolean;
    },
    actor: CrmActor,
    options?: CrmWriteOptions
  ): Promise<RepositoryResult<CrmLead>> {
    const guardErr = guardCrmWrite(options);
    if (guardErr) return { ok: false, error: guardErr };

    const loaded = await loadStore();
    if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
    const store = loaded.data;
    const orgId = store.selectedOrganizationId;
    const nowIso = new Date().toISOString();

    const lead = (store.crmLeads ?? []).find(
      (l) => l.id === params.leadId && l.organizationId === orgId
    );
    if (!lead) return { ok: false, error: 'Lead não encontrado.' };

    const patient = store.patients.find(
      (p) => p.id === params.patientId && p.organizationId === orgId
    );
    if (!patient) return { ok: false, error: 'Paciente não encontrado nesta organização.' };
    if (lead.linkedPatientId && lead.linkedPatientId !== patient.id) {
      return {
        ok: false,
        error:
          'Este lead já está vinculado a outro paciente. Reatribuição silenciosa bloqueada para preservar identidade e histórico.',
      };
    }

    const updatedLead: CrmLead = {
      ...lead,
      linkedPatientId: patient.id,
      linkedPatientAt: lead.linkedPatientAt ?? nowIso,
      isExistingPatientLead:
        params.isExistingPatientBeforeLead !== undefined
          ? params.isExistingPatientBeforeLead
          : lead.isExistingPatientLead,
      updatedAt: nowIso,
    };

    // Propaga patientId nas oportunidades e contatos vinculados ao lead sem sobrescrever históricos
    const nextOpps = (store.crmOpportunities ?? []).map((o) =>
      o.leadId === lead.id
        ? {
            ...o,
            patientId: patient.id,
            isRecurringPatientConversion:
              params.isExistingPatientBeforeLead !== undefined
                ? params.isExistingPatientBeforeLead
                : o.isRecurringPatientConversion,
            updatedAt: nowIso,
          }
        : o
    );
    const nextLogs = (store.crmContactLogs ?? []).map((c) =>
      c.leadId === lead.id && !c.patientId ? { ...c, patientId: patient.id } : c
    );

    // Atualiza campo origin no paciente apenas se ainda estiver vazio (preservação não destrutiva)
    const originName = lead.attribution.firstOriginChannelNameSnapshot;
    const nextPatients = store.patients.map((p) => {
      if (p.id !== patient.id) return p;
      if (p.origin && p.origin.trim()) return p;
      return {
        ...p,
        origin: originName || p.origin,
        updatedAt: nowIso,
      };
    });

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      patients: nextPatients,
      crmLeads: (store.crmLeads ?? []).map((l) => (l.id === lead.id ? updatedLead : l)),
      crmOpportunities: nextOpps,
      crmContactLogs: nextLogs,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };

    // Audit note implicitly preserved on lead
    void actor;
    return { ok: true, data: updatedLead };
  },

  /**
   * I010: Integra um paciente recém-cadastrado (incluindo cadastro rápido) ao CRM sem duplicar leads
   * nem mesclar automaticamente telefones familiares compartilhados.
   * Preserva identidade do paciente, canal de aquisição, motivo de contato e indicação profissional.
   */
  async syncLeadFromQuickPatient(
    params: {
      patientId: EntityId;
      initialContactChannel?: CrmContactChannelType;
      referringProfessionalId?: EntityId;
      createInitialOpportunity?: boolean;
    },
    actor: CrmActor,
    options?: CrmWriteOptions
  ): Promise<
    RepositoryResult<{
      lead: CrmLead;
      created: boolean;
      sharedFamilyPhoneWarning: boolean;
    }>
  > {
    const guardErr = guardCrmWrite(options);
    if (guardErr) return { ok: false, error: guardErr };

    const loaded = await loadStore();
    if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
    const store = loaded.data;
    const orgId = store.selectedOrganizationId;
    const clinicId = store.selectedClinicId;
    const nowIso = new Date().toISOString();

    const patient = store.patients.find(
      (p) => p.id === params.patientId && p.organizationId === orgId
    );
    if (!patient) {
      return { ok: false, error: 'Paciente não encontrado na organização ativa.' };
    }

    const orgLeads = (store.crmLeads ?? []).filter((l) => l.organizationId === orgId);

    // 1) Se já existe lead vinculado a este paciente, retorna preservando origem original e histórico
    const alreadyLinked = orgLeads.find((l) => l.linkedPatientId === patient.id);
    if (alreadyLinked) {
      return {
        ok: true,
        data: {
          lead: alreadyLinked,
          created: false,
          sharedFamilyPhoneWarning: false,
        },
      };
    }

    // 2) Verifica se há lead sem vínculo com MESMO nome normalizado e MESMO telefone (identidade compatível)
    //    Telefones compartilhados por familiares (nomes distintos) NUNCA são mesclados automaticamente!
    const patNormPhone = normalizeCrmPhone(patient.phone);
    const patNormName = normalizeNameTokens(patient.fullName);

    const exactUnlinkedLead = orgLeads.find(
      (l) =>
        !l.linkedPatientId &&
        normalizeNameTokens(l.name) === patNormName &&
        (patNormPhone.length >= 8 ? (l.normalizedPhone || normalizeCrmPhone(l.phone)) === patNormPhone : true)
    );

    if (exactUnlinkedLead) {
      const linkRes = await this.linkLeadToPatient(
        {
          leadId: exactUnlinkedLead.id,
          patientId: patient.id,
          isExistingPatientBeforeLead: false,
        },
        actor,
        options
      );
      if (!linkRes.ok || !linkRes.data) return { ok: false, error: linkRes.error };
      return {
        ok: true,
        data: {
          lead: linkRes.data,
          created: false,
          sharedFamilyPhoneWarning: false,
        },
      };
    }

    const sharedFamilyPhoneWarning =
      patNormPhone.length >= 8 &&
      orgLeads.some(
        (l) =>
          (l.normalizedPhone || normalizeCrmPhone(l.phone)) === patNormPhone &&
          normalizeNameTokens(l.name) !== patNormName
      );

    // 3) Cria novo lead vinculado preservando canal de aquisição, motivo de contato e indicação
    const channels = store.crmAcquisitionChannels ?? [];
    const matchedChannel = patient.acquisitionChannelId
      ? channels.find((c) => c.id === patient.acquisitionChannelId && c.organizationId === orgId)
      : patient.referral
        ? channels.find((c) => c.code === 'IND-PROF' && c.organizationId === orgId)
        : undefined;

    const attribution = buildInitialAttributionSnapshot({
      acquisitionChannelId: matchedChannel?.id,
      channels,
      declaredOriginByPatient: patient.origin,
      referringProfessionalId: params.referringProfessionalId,
      referringProfessionalName: patient.referral,
      notes: sharedFamilyPhoneWarning
        ? 'Cadastro rápido vinculado com telefone compartilhado por outro contato — mantido separado sem mesclagem automática.'
        : 'Origem capturada no cadastro rápido de paciente.',
    });

    const createdLead: CrmLead = {
      id: generateUuid(),
      organizationId: orgId,
      clinicId: patient.clinicId || clinicId,
      internalCode: generateNextLeadInternalCode(orgLeads),
      name: patient.fullName,
      phone: patient.phone,
      normalizedPhone: patNormPhone,
      email: patient.email,
      acquisitionChannelId: matchedChannel?.id,
      initialContactChannel: params.initialContactChannel ?? 'presencial',
      firstContactDate: patient.createdAt.slice(0, 10) || getTodayIsoDate(),
      interestService: patient.contactReason || undefined,
      commercialOwnerName: actor.name,
      commercialOwnerProfessionalId: actor.professionalId,
      contactPreference: patient.contactPreference ?? 'nao_informado',
      status: 'qualificado',
      linkedPatientId: patient.id,
      linkedPatientAt: nowIso,
      isExistingPatientLead: false,
      attribution,
      attributionHistory: [],
      promotionalContactPermission: 'nao_informado',
      optedOutPromotional: false,
      administrativeNotes: patient.contactReason
        ? `Motivo de contato inicial: ${patient.contactReason}`
        : undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    let nextOpps = store.crmOpportunities ?? [];
    if (params.createInitialOpportunity) {
      const stages = store.crmPipelineStages ?? [];
      const firstStage =
        stages.find((s) => s.semanticCategory === 'contato_iniciado' && s.active) ??
        [...stages].sort((a, b) => a.order - b.order)[0];
      if (firstStage) {
        const opp: CrmOpportunity = {
          id: generateUuid(),
          organizationId: orgId,
          clinicId: patient.clinicId || clinicId,
          code: generateNextOpportunityCode(nextOpps.map((o) => o.code)),
          leadId: createdLead.id,
          patientId: patient.id,
          serviceInterest: patient.contactReason || 'Avaliação inicial',
          commercialOwnerName: actor.name,
          commercialOwnerProfessionalId: actor.professionalId,
          stageId: firstStage.id,
          acquisitionChannelId: createdLead.acquisitionChannelId,
          lastMovedAt: nowIso,
          status: 'aberta',
          isRecurringPatientConversion: false,
          stageHistory: [
            {
              id: generateUuid(),
              movedAt: nowIso,
              toStageId: firstStage.id,
              toStageNameSnapshot: firstStage.name,
              toSemanticCategory: firstStage.semanticCategory,
              movedByName: actor.name,
              movedByProfessionalId: actor.professionalId,
              method: 'workflow',
              note: 'Oportunidade originada a partir do cadastro rápido de paciente.',
            },
          ],
          reopenHistory: [],
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        nextOpps = [opp, ...nextOpps];
      }
    }

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      crmLeads: [createdLead, ...(store.crmLeads ?? [])],
      crmOpportunities: nextOpps,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };

    return {
      ok: true,
      data: {
        lead: createdLead,
        created: true,
        sharedFamilyPhoneWarning,
      },
    };
  },

  // --------------------------------------------------------------------------
  // 013-B: Pipeline & Oportunidades
  // --------------------------------------------------------------------------
  async savePipelineStage(input: {
    id?: EntityId;
    name: string;
    semanticCategory: CrmStageSemanticCategory;
    order: number;
    colorHex: string;
    description?: string;
    active?: boolean;
  }): Promise<RepositoryResult<CrmPipelineStage>> {
    const loaded = await loadStore();
    if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
    const store = loaded.data;
    const orgId = store.selectedOrganizationId;
    const nowIso = new Date().toISOString();

    const name = input.name.trim();
    if (!name) return { ok: false, error: 'Informe o nome da etapa do funil.' };

    const stages = store.crmPipelineStages ?? [];
    let saved: CrmPipelineStage;
    let nextStages: CrmPipelineStage[];

    if (input.id) {
      const existing = stages.find((s) => s.id === input.id && s.organizationId === orgId);
      if (!existing) return { ok: false, error: 'Etapa não encontrada.' };
      saved = {
        ...existing,
        name,
        semanticCategory: existing.isSystemDefault
          ? existing.semanticCategory
          : input.semanticCategory,
        order: Number.isFinite(input.order) ? Math.max(1, Math.round(input.order)) : existing.order,
        colorHex: input.colorHex || existing.colorHex,
        description: input.description?.trim() || undefined,
        active: input.active ?? existing.active,
        updatedAt: nowIso,
      };
      nextStages = stages.map((s) => (s.id === saved.id ? saved : s));
    } else {
      saved = {
        id: generateUuid(),
        organizationId: orgId,
        name,
        semanticCategory: input.semanticCategory,
        order: Number.isFinite(input.order)
          ? Math.max(1, Math.round(input.order))
          : stages.length + 1,
        colorHex: input.colorHex || '#24677D',
        description: input.description?.trim() || undefined,
        active: input.active ?? true,
        isSystemDefault: false,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      nextStages = [...stages, saved];
    }

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      crmPipelineStages: nextStages,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: saved };
  },

  async saveOpportunity(
    input: SaveOpportunityInput,
    actor: CrmActor,
    options?: CrmWriteOptions
  ): Promise<RepositoryResult<CrmOpportunity>> {
    const guardErr = guardCrmWrite(options);
    if (guardErr) return { ok: false, error: guardErr };

    const loaded = await loadStore();
    if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
    const store = loaded.data;
    const orgId = store.selectedOrganizationId;
    const clinicId = store.selectedClinicId;
    const nowIso = new Date().toISOString();

    if (!input.leadId && !input.patientId) {
      return {
        ok: false,
        error: 'Associe a oportunidade a um lead ou a um paciente cadastrado.',
      };
    }
    if (!input.serviceInterest.trim()) {
      return { ok: false, error: 'Informe o serviço ou procedimento de interesse comercial.' };
    }

    const stage = (store.crmPipelineStages ?? []).find(
      (s) => s.id === input.stageId && s.organizationId === orgId
    );
    if (!stage) return { ok: false, error: 'Etapa do funil inválida.' };

    if (
      input.estimatedValueCents !== undefined &&
      (!isSafeMoneyCents(input.estimatedValueCents) || input.estimatedValueCents < 0)
    ) {
      return { ok: false, error: 'Valor estimado comercial inválido.' };
    }

    const lead = input.leadId
      ? (store.crmLeads ?? []).find((l) => l.id === input.leadId && l.organizationId === orgId)
      : undefined;
    if (input.leadId && !lead) {
      return { ok: false, error: 'Lead não encontrado nesta organização.' };
    }

    if (lead?.linkedPatientId && input.patientId && lead.linkedPatientId !== input.patientId) {
      return {
        ok: false,
        error: 'Paciente informado é incompatível com o paciente já vinculado ao lead.',
      };
    }

    const resolvedPatientId = input.patientId ?? lead?.linkedPatientId;
    const resolvedPatient = resolvedPatientId
      ? store.patients.find((p) => p.id === resolvedPatientId && p.organizationId === orgId)
      : undefined;
    if (resolvedPatientId && !resolvedPatient) {
      return { ok: false, error: 'Paciente não encontrado nesta organização.' };
    }

    if (input.linkedBudgetId) {
      const budget = (store.budgets ?? []).find(
        (b) => b.id === input.linkedBudgetId && b.organizationId === orgId
      );
      if (!budget) {
        return { ok: false, error: 'Orçamento não encontrado nesta organização.' };
      }
      if (resolvedPatientId && budget.patientId !== resolvedPatientId) {
        return {
          ok: false,
          error: 'Orçamento vinculado pertence a outro paciente.',
        };
      }
      if (budget.supersededByBudgetId) {
        return {
          ok: false,
          error: 'Não é permitido vincular uma revisão de orçamento já substituída por versão posterior.',
        };
      }
    }

    if (input.linkedAppointmentId) {
      const appt = store.appointments.find(
        (a) => a.id === input.linkedAppointmentId && a.organizationId === orgId
      );
      if (!appt) {
        return { ok: false, error: 'Agendamento não encontrado nesta organização.' };
      }
      if (resolvedPatientId && appt.patientId !== resolvedPatientId) {
        return {
          ok: false,
          error: 'Agendamento vinculado pertence a outro paciente.',
        };
      }
    }

    if (
      input.professionalId &&
      !store.professionals.some((p) => p.id === input.professionalId && p.organizationId === orgId)
    ) {
      return { ok: false, error: 'Profissional informado não pertence a esta organização.' };
    }

    const existingList = store.crmOpportunities ?? [];
    let saved: CrmOpportunity;
    let nextList: CrmOpportunity[];

    if (input.id) {
      const existing = existingList.find((o) => o.id === input.id && o.organizationId === orgId);
      if (!existing) return { ok: false, error: 'Oportunidade não encontrada.' };
      saved = {
        ...existing,
        leadId: input.leadId ?? existing.leadId,
        patientId: resolvedPatientId,
        serviceInterest: input.serviceInterest.trim(),
        procedureId: input.procedureId || undefined,
        specialty: input.specialty?.trim() || undefined,
        professionalId: input.professionalId || undefined,
        careStructureProfileId: input.careStructureProfileId || undefined,
        commercialOwnerName: input.commercialOwnerName.trim() || actor.name,
        commercialOwnerProfessionalId: input.commercialOwnerProfessionalId || undefined,
        stageId: stage.id,
        estimatedValueCents: input.estimatedValueCents,
        linkedBudgetId: input.linkedBudgetId || undefined,
        linkedAppointmentId: input.linkedAppointmentId || undefined,
        linkedTreatmentPlanId: input.linkedTreatmentPlanId || undefined,
        acquisitionChannelId: input.acquisitionChannelId ?? lead?.acquisitionChannelId,
        campaignId: input.campaignId ?? lead?.campaignId,
        nextAction: input.nextAction?.trim() || undefined,
        nextActionDate:
          input.nextActionDate && isValidCivilDate(input.nextActionDate)
            ? input.nextActionDate
            : undefined,
        isRecurringPatientConversion:
          input.isRecurringPatientConversion ?? existing.isRecurringPatientConversion,
        administrativeNotes: input.administrativeNotes?.trim() || undefined,
        updatedAt: nowIso,
      };
      nextList = existingList.map((o) => (o.id === saved.id ? saved : o));
    } else {
      const derivedStatus =
        stage.semanticCategory === 'convertido'
          ? 'convertida'
          : stage.semanticCategory === 'nao_convertido'
            ? 'nao_convertida'
            : stage.semanticCategory === 'arquivado'
              ? 'arquivada'
              : 'aberta';

      saved = {
        id: generateUuid(),
        organizationId: orgId,
        clinicId,
        code: generateNextOpportunityCode(existingList.map((o) => o.code)),
        leadId: lead?.id,
        patientId: resolvedPatientId,
        serviceInterest: input.serviceInterest.trim(),
        procedureId: input.procedureId || undefined,
        specialty: input.specialty?.trim() || lead?.interestSpecialty,
        professionalId: input.professionalId || lead?.interestProfessionalId,
        careStructureProfileId: input.careStructureProfileId || lead?.careStructureProfileId,
        commercialOwnerName: input.commercialOwnerName.trim() || actor.name,
        commercialOwnerProfessionalId: input.commercialOwnerProfessionalId || undefined,
        stageId: stage.id,
        estimatedValueCents: input.estimatedValueCents,
        linkedBudgetId: input.linkedBudgetId || undefined,
        linkedAppointmentId: input.linkedAppointmentId || undefined,
        linkedTreatmentPlanId: input.linkedTreatmentPlanId || undefined,
        acquisitionChannelId: input.acquisitionChannelId ?? lead?.acquisitionChannelId,
        campaignId: input.campaignId ?? lead?.campaignId,
        lastMovedAt: nowIso,
        nextAction: input.nextAction?.trim() || undefined,
        nextActionDate:
          input.nextActionDate && isValidCivilDate(input.nextActionDate)
            ? input.nextActionDate
            : undefined,
        status: derivedStatus,
        isRecurringPatientConversion:
          input.isRecurringPatientConversion ??
          Boolean(lead?.isExistingPatientLead || (!lead && resolvedPatientId)),
        stageHistory: [
          {
            id: generateUuid(),
            movedAt: nowIso,
            toStageId: stage.id,
            toStageNameSnapshot: stage.name,
            toSemanticCategory: stage.semanticCategory,
            movedByName: actor.name,
            movedByProfessionalId: actor.professionalId,
            method: 'workflow',
            note: 'Oportunidade criada.',
          },
        ],
        reopenHistory: [],
        administrativeNotes: input.administrativeNotes?.trim() || undefined,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      nextList = [saved, ...existingList];
    }

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      crmOpportunities: nextList,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: saved };
  },

  /**
   * Movimenta uma oportunidade no Kanban (drag and drop ou seletor acessível).
   * Regra inegociável (Seção 11 & Teste 14):
   * - Jamais altera status de agendamentos na Agenda (não marca consulta como realizada).
   * - Jamais gera lançamentos financeiros ou contas a receber.
   */
  async moveOpportunityStage(
    params: {
      opportunityId: EntityId;
      targetStageId: EntityId;
      method: 'drag_and_drop' | 'selector' | 'workflow';
      note?: string;
      nonConversionReason?: CrmNonConversionReason;
      nonConversionNotes?: string;
      convertedValueCents?: MoneyCents;
      convertedAt?: string;
    },
    actor: CrmActor,
    options?: CrmWriteOptions
  ): Promise<RepositoryResult<CrmOpportunity> & { warning?: string }> {
    const guardErr = guardCrmWrite(options);
    if (guardErr) return { ok: false, error: guardErr };

    const loaded = await loadStore();
    if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
    const store = loaded.data;
    const orgId = store.selectedOrganizationId;
    const nowIso = new Date().toISOString();
    const todayIso = getTodayIsoDate();

    const opp = (store.crmOpportunities ?? []).find(
      (o) => o.id === params.opportunityId && o.organizationId === orgId
    );
    if (!opp) return { ok: false, error: 'Oportunidade não encontrada.' };

    const stages = store.crmPipelineStages ?? [];
    const targetStage = stages.find(
      (s) => s.id === params.targetStageId && s.organizationId === orgId && s.active
    );
    if (!targetStage) return { ok: false, error: 'Etapa de destino inválida ou inativa.' };

    if (opp.stageId === targetStage.id) {
      return { ok: true, data: opp };
    }

    const fromStage = stages.find((s) => s.id === opp.stageId);
    const linkedAppointment = opp.linkedAppointmentId
      ? store.appointments.find((a) => a.id === opp.linkedAppointmentId)
      : undefined;
    const linkedBudget = opp.linkedBudgetId
      ? (store.budgets ?? []).find((b) => b.id === opp.linkedBudgetId)
      : undefined;

    const evaluation = evaluateStageTransition({
      opportunity: opp,
      targetStage,
      linkedAppointment,
      linkedBudget,
    });

    const movementEntry = {
      id: generateUuid(),
      movedAt: nowIso,
      fromStageId: fromStage?.id,
      fromStageNameSnapshot: fromStage?.name,
      toStageId: targetStage.id,
      toStageNameSnapshot: targetStage.name,
      toSemanticCategory: targetStage.semanticCategory,
      movedByName: actor.name,
      movedByProfessionalId: actor.professionalId,
      method: params.method,
      note: params.note?.trim() || undefined,
    };

    const updatedOpp: CrmOpportunity = {
      ...opp,
      stageId: targetStage.id,
      lastMovedAt: nowIso,
      status: evaluation.derivedStatus,
      nonConversionReason:
        targetStage.semanticCategory === 'nao_convertido'
          ? (params.nonConversionReason ?? opp.nonConversionReason ?? 'nao_informado')
          : opp.nonConversionReason,
      nonConversionNotes:
        targetStage.semanticCategory === 'nao_convertido'
          ? (params.nonConversionNotes?.trim() || opp.nonConversionNotes)
          : opp.nonConversionNotes,
      convertedAt:
        targetStage.semanticCategory === 'convertido'
          ? (params.convertedAt ?? opp.convertedAt ?? todayIso)
          : opp.convertedAt,
      convertedValueCents:
        targetStage.semanticCategory === 'convertido'
          ? (params.convertedValueCents ??
            (linkedBudget ? getEffectiveBudgetAcceptedCents(linkedBudget) : undefined) ??
            opp.convertedValueCents ??
            opp.estimatedValueCents)
          : opp.convertedValueCents,
      partialAcceptance:
        targetStage.semanticCategory === 'convertido' && linkedBudget
          ? Boolean(linkedBudget.partialAcceptance)
          : opp.partialAcceptance,
      remainingUnacceptedValueCents:
        targetStage.semanticCategory === 'convertido' && linkedBudget?.partialAcceptance
          ? Math.max(0, linkedBudget.netTotalCents - getEffectiveBudgetAcceptedCents(linkedBudget))
          : opp.remainingUnacceptedValueCents,
      conversionSource:
        targetStage.semanticCategory === 'convertido'
          ? linkedBudget?.status === 'aceito'
            ? 'orcamento_aceito'
            : 'contratacao_registrada'
          : opp.conversionSource,
      stageHistory: [movementEntry, ...opp.stageHistory],
      updatedAt: nowIso,
    };

    // Sincroniza status administrativo do lead sem alterar Agenda ou Financeiro
    const nextLeads = (store.crmLeads ?? []).map((l) => {
      if (l.id !== opp.leadId) return l;
      let nextLeadStatus: CrmLeadStatus = l.status;
      if (targetStage.semanticCategory === 'convertido') nextLeadStatus = 'convertido';
      else if (targetStage.semanticCategory === 'nao_convertido') nextLeadStatus = 'nao_convertido';
      else if (targetStage.semanticCategory === 'arquivado') nextLeadStatus = 'arquivado';
      else if (targetStage.semanticCategory === 'avaliacao_agendada') {
        nextLeadStatus = 'avaliacao_agendada';
      } else if (
        targetStage.semanticCategory === 'contato_iniciado' ||
        targetStage.semanticCategory === 'em_atendimento'
      ) {
        nextLeadStatus = 'em_contato';
      }
      return { ...l, status: nextLeadStatus, updatedAt: nowIso };
    });

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      crmLeads: nextLeads,
      crmOpportunities: (store.crmOpportunities ?? []).map((o) =>
        o.id === opp.id ? updatedOpp : o
      ),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };

    return {
      ok: true,
      data: updatedOpp,
      warning: evaluation.warning,
    };
  },

  async reopenOpportunity(
    params: {
      opportunityId: EntityId;
      targetStageId: EntityId;
      justification: string;
    },
    actor: CrmActor
  ): Promise<RepositoryResult<CrmOpportunity>> {
    const loaded = await loadStore();
    if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
    const store = loaded.data;
    const orgId = store.selectedOrganizationId;
    const nowIso = new Date().toISOString();

    if (!params.justification.trim()) {
      return { ok: false, error: 'Informe a justificativa administrativa para reabrir a oportunidade.' };
    }

    const opp = (store.crmOpportunities ?? []).find(
      (o) => o.id === params.opportunityId && o.organizationId === orgId
    );
    if (!opp) return { ok: false, error: 'Oportunidade não encontrada.' };
    if (opp.status === 'aberta') {
      return { ok: false, error: 'Esta oportunidade já está aberta.' };
    }

    const stages = store.crmPipelineStages ?? [];
    const targetStage = stages.find(
      (s) => s.id === params.targetStageId && s.organizationId === orgId && s.active
    );
    if (!targetStage) return { ok: false, error: 'Etapa de destino inválida.' };

    const fromStage = stages.find((s) => s.id === opp.stageId);
    const updatedOpp: CrmOpportunity = {
      ...opp,
      stageId: targetStage.id,
      status: 'aberta',
      lastMovedAt: nowIso,
      reopenHistory: [
        {
          id: generateUuid(),
          reopenedAt: nowIso,
          reopenedByName: actor.name,
          previousStatus: opp.status,
          previousReason: opp.nonConversionReason,
          justification: params.justification.trim(),
        },
        ...opp.reopenHistory,
      ],
      stageHistory: [
        {
          id: generateUuid(),
          movedAt: nowIso,
          fromStageId: fromStage?.id,
          fromStageNameSnapshot: fromStage?.name,
          toStageId: targetStage.id,
          toStageNameSnapshot: targetStage.name,
          toSemanticCategory: targetStage.semanticCategory,
          movedByName: actor.name,
          movedByProfessionalId: actor.professionalId,
          method: 'workflow',
          note: `Reabertura explícita: ${params.justification.trim()}`,
        },
        ...opp.stageHistory,
      ],
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      crmOpportunities: (store.crmOpportunities ?? []).map((o) =>
        o.id === opp.id ? updatedOpp : o
      ),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updatedOpp };
  },

  async linkAppointmentToOpportunity(
    params: { opportunityId: EntityId; appointmentId: EntityId },
    actor: CrmActor,
    options?: CrmWriteOptions
  ): Promise<RepositoryResult<CrmOpportunity>> {
    const guardErr = guardCrmWrite(options);
    if (guardErr) return { ok: false, error: guardErr };

    const loaded = await loadStore();
    if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
    const store = loaded.data;
    const orgId = store.selectedOrganizationId;
    const nowIso = new Date().toISOString();

    const opp = (store.crmOpportunities ?? []).find(
      (o) => o.id === params.opportunityId && o.organizationId === orgId
    );
    if (!opp) return { ok: false, error: 'Oportunidade não encontrada.' };

    const appt = store.appointments.find(
      (a) => a.id === params.appointmentId && a.organizationId === orgId
    );
    if (!appt) return { ok: false, error: 'Agendamento não encontrado nesta organização.' };

    if (opp.patientId && opp.patientId !== appt.patientId) {
      return {
        ok: false,
        error: 'Agendamento pertence a outro paciente e não pode ser vinculado a esta oportunidade.',
      };
    }
    if (opp.clinicId && appt.clinicId && opp.clinicId !== appt.clinicId) {
      return {
        ok: false,
        error: 'Agendamento pertence a outra clínica/unidade incompatível com a oportunidade.',
      };
    }
    const linkedLead = opp.leadId
      ? (store.crmLeads ?? []).find((l) => l.id === opp.leadId && l.organizationId === orgId)
      : undefined;
    if (linkedLead?.linkedPatientId && linkedLead.linkedPatientId !== appt.patientId) {
      return {
        ok: false,
        error: 'Agendamento incompatível com o paciente vinculado ao lead desta oportunidade.',
      };
    }

    const evalStage = (store.crmPipelineStages ?? []).find(
      (s) => s.semanticCategory === 'avaliacao_agendada' && s.active
    );

    const updatedOpp: CrmOpportunity = {
      ...opp,
      patientId: opp.patientId ?? appt.patientId,
      linkedAppointmentId: appt.id,
      stageId: evalStage && opp.status === 'aberta' ? evalStage.id : opp.stageId,
      lastMovedAt: nowIso,
      stageHistory:
        evalStage && opp.stageId !== evalStage.id && opp.status === 'aberta'
          ? [
              {
                id: generateUuid(),
                movedAt: nowIso,
                fromStageId: opp.stageId,
                toStageId: evalStage.id,
                toStageNameSnapshot: evalStage.name,
                toSemanticCategory: evalStage.semanticCategory,
                movedByName: actor.name,
                method: 'workflow',
                note: `Avaliação vinculada à Agenda (${appt.date} ${appt.startTime}).`,
              },
              ...opp.stageHistory,
            ]
          : opp.stageHistory,
      updatedAt: nowIso,
    };

    const nextLeads = (store.crmLeads ?? []).map((l) =>
      l.id === opp.leadId
        ? {
            ...l,
            linkedPatientId: l.linkedPatientId ?? appt.patientId,
            status: l.status === 'convertido' ? l.status : ('avaliacao_agendada' as CrmLeadStatus),
            updatedAt: nowIso,
          }
        : l
    );

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      crmLeads: nextLeads,
      crmOpportunities: (store.crmOpportunities ?? []).map((o) =>
        o.id === opp.id ? updatedOpp : o
      ),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updatedOpp };
  },

  async linkBudgetToOpportunity(
    params: { opportunityId: EntityId; budgetId: EntityId },
    actor: CrmActor,
    options?: CrmWriteOptions
  ): Promise<RepositoryResult<CrmOpportunity>> {
    const guardErr = guardCrmWrite(options);
    if (guardErr) return { ok: false, error: guardErr };

    const loaded = await loadStore();
    if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
    const store = loaded.data;
    const orgId = store.selectedOrganizationId;
    const nowIso = new Date().toISOString();

    const opp = (store.crmOpportunities ?? []).find(
      (o) => o.id === params.opportunityId && o.organizationId === orgId
    );
    if (!opp) return { ok: false, error: 'Oportunidade não encontrada.' };

    const budget = (store.budgets ?? []).find(
      (b) => b.id === params.budgetId && b.organizationId === orgId
    );
    if (!budget) return { ok: false, error: 'Orçamento não encontrado nesta organização.' };

    if (budget.status === 'cancelado') {
      return {
        ok: false,
        error: 'Não é permitido vincular um orçamento cancelado à oportunidade comercial.',
      };
    }
    if (budget.supersededByBudgetId) {
      return {
        ok: false,
        error:
          'Este orçamento foi substituído por uma revisão mais recente. Vincule a versão ativa para evitar duplicação de métricas.',
      };
    }
    if (opp.patientId && opp.patientId !== budget.patientId) {
      return {
        ok: false,
        error: 'Orçamento pertence a outro paciente e não pode ser vinculado a esta oportunidade.',
      };
    }
    if (opp.clinicId && budget.clinicId && opp.clinicId !== budget.clinicId) {
      return {
        ok: false,
        error: 'Orçamento pertence a outra clínica/unidade incompatível com a oportunidade.',
      };
    }
    const linkedLead = opp.leadId
      ? (store.crmLeads ?? []).find((l) => l.id === opp.leadId && l.organizationId === orgId)
      : undefined;
    if (linkedLead?.linkedPatientId && linkedLead.linkedPatientId !== budget.patientId) {
      return {
        ok: false,
        error: 'Orçamento incompatível com o paciente vinculado ao lead desta oportunidade.',
      };
    }

    const stages = store.crmPipelineStages ?? [];
    const targetSemantic: CrmStageSemanticCategory | null =
      budget.status === 'aceito'
        ? 'convertido'
        : budget.status === 'em_negociacao'
          ? 'em_negociacao'
          : budget.status === 'apresentado'
            ? 'orcamento_apresentado'
            : null;

    const targetStage = targetSemantic
      ? stages.find((s) => s.semanticCategory === targetSemantic && s.active)
      : undefined;

    const effectiveAcceptedCents = getEffectiveBudgetAcceptedCents(budget);
    const isPartialAcceptance = budget.status === 'aceito' && Boolean(budget.partialAcceptance);
    const remainingUnacceptedCents = isPartialAcceptance
      ? Math.max(0, budget.netTotalCents - effectiveAcceptedCents)
      : 0;

    const updatedOpp: CrmOpportunity = {
      ...opp,
      patientId: opp.patientId ?? budget.patientId,
      linkedBudgetId: budget.id,
      stageId: targetStage ? targetStage.id : opp.stageId,
      status: budget.status === 'aceito' ? 'convertida' : opp.status,
      convertedAt:
        budget.status === 'aceito'
          ? (budget.acceptedAt?.slice(0, 10) ?? getTodayIsoDate())
          : opp.convertedAt,
      convertedValueCents:
        budget.status === 'aceito' ? effectiveAcceptedCents : opp.convertedValueCents,
      partialAcceptance:
        budget.status === 'aceito' ? isPartialAcceptance : opp.partialAcceptance,
      remainingUnacceptedValueCents:
        budget.status === 'aceito' ? remainingUnacceptedCents : opp.remainingUnacceptedValueCents,
      conversionSource: budget.status === 'aceito' ? 'orcamento_aceito' : opp.conversionSource,
      lastMovedAt: nowIso,
      stageHistory:
        targetStage && opp.stageId !== targetStage.id
          ? [
              {
                id: generateUuid(),
                movedAt: nowIso,
                fromStageId: opp.stageId,
                toStageId: targetStage.id,
                toStageNameSnapshot: targetStage.name,
                toSemanticCategory: targetStage.semanticCategory,
                movedByName: actor.name,
                method: 'workflow',
                note: isPartialAcceptance
                  ? `Sincronizado com orçamento ${budget.code} (aceite parcial — valor aceito considerado na conversão).`
                  : `Sincronizado com orçamento ${budget.code} (${budget.status}).`,
              },
              ...opp.stageHistory,
            ]
          : opp.stageHistory,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      crmOpportunities: (store.crmOpportunities ?? []).map((o) =>
        o.id === opp.id ? updatedOpp : o
      ),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updatedOpp };
  },

  // --------------------------------------------------------------------------
  // 013-C: Contatos, Tarefas & Modelos de Mensagens
  // --------------------------------------------------------------------------
  async recordContactLog(
    input: {
      leadId?: EntityId;
      patientId?: EntityId;
      opportunityId?: EntityId;
      contactType: CrmContactChannelType;
      contactedAt: string;
      outcome: CrmContactOutcome;
      administrativeSummary: string;
      nextAction?: string;
    },
    actor: CrmActor,
    options?: CrmWriteOptions
  ): Promise<RepositoryResult<CrmContactLog>> {
    const guardErr = guardCrmWrite(options);
    if (guardErr) return { ok: false, error: guardErr };

    const loaded = await loadStore();
    if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
    const store = loaded.data;
    const orgId = store.selectedOrganizationId;
    const clinicId = store.selectedClinicId;
    const nowIso = new Date().toISOString();

    if (!input.leadId && !input.patientId && !input.opportunityId) {
      return { ok: false, error: 'Associe o contato a um lead, paciente ou oportunidade.' };
    }
    if (!input.administrativeSummary.trim()) {
      return { ok: false, error: 'Informe o resumo administrativo do contato realizado.' };
    }

    const lead = input.leadId
      ? (store.crmLeads ?? []).find((l) => l.id === input.leadId && l.organizationId === orgId)
      : undefined;
    if (input.leadId && !lead) {
      return { ok: false, error: 'Lead não encontrado nesta organização.' };
    }
    const patient = input.patientId
      ? store.patients.find((p) => p.id === input.patientId && p.organizationId === orgId)
      : undefined;
    if (input.patientId && !patient) {
      return { ok: false, error: 'Paciente não encontrado nesta organização.' };
    }
    const opp = input.opportunityId
      ? (store.crmOpportunities ?? []).find(
          (o) => o.id === input.opportunityId && o.organizationId === orgId
        )
      : undefined;
    if (input.opportunityId && !opp) {
      return { ok: false, error: 'Oportunidade não encontrada nesta organização.' };
    }
    if (lead?.linkedPatientId && patient && lead.linkedPatientId !== patient.id) {
      return { ok: false, error: 'Lead e paciente informados são incompatíveis.' };
    }
    if (opp?.patientId && patient && opp.patientId !== patient.id) {
      return { ok: false, error: 'Oportunidade e paciente informados são incompatíveis.' };
    }

    const resolvedPatientId = patient?.id ?? lead?.linkedPatientId ?? opp?.patientId;

    const log: CrmContactLog = {
      id: generateUuid(),
      organizationId: orgId,
      clinicId,
      leadId: lead?.id,
      patientId: resolvedPatientId,
      opportunityId: opp?.id,
      contactType: input.contactType,
      contactedAt: input.contactedAt || nowIso.slice(0, 16),
      responsibleName: actor.name,
      responsibleProfessionalId: actor.professionalId,
      outcome: input.outcome,
      administrativeSummary: input.administrativeSummary.trim(),
      nextAction: input.nextAction?.trim() || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    // Atualiza lastContactAt na oportunidade e status do lead ('novo' -> 'em_contato');
    // Se outcome === 'solicitou_interrupcao', registra opt-out promocional imediatamente!
    const nextLeads = (store.crmLeads ?? []).map((l) => {
      if (l.id !== input.leadId) return l;
      return {
        ...l,
        status: l.status === 'novo' ? ('em_contato' as CrmLeadStatus) : l.status,
        optedOutPromotional:
          input.outcome === 'solicitou_interrupcao' ? true : l.optedOutPromotional,
        promotionalContactPermission:
          input.outcome === 'solicitou_interrupcao'
            ? ('nao_autorizado' as CrmPromotionalPermission)
            : l.promotionalContactPermission,
        optOutRecordedAt:
          input.outcome === 'solicitou_interrupcao' ? nowIso : l.optOutRecordedAt,
        updatedAt: nowIso,
      };
    });

    const nextOpps = (store.crmOpportunities ?? []).map((o) => {
      if (o.id !== input.opportunityId) return o;
      return {
        ...o,
        lastContactAt: log.contactedAt,
        nextAction: input.nextAction?.trim() || o.nextAction,
        updatedAt: nowIso,
      };
    });

    let nextPrefs = store.crmPatientContactPreferences ?? [];
    if (input.outcome === 'solicitou_interrupcao' && resolvedPatientId) {
      const existingPref = nextPrefs.find(
        (p) => p.patientId === resolvedPatientId && p.organizationId === orgId
      );
      if (existingPref) {
        nextPrefs = nextPrefs.map((p) =>
          p.id === existingPref.id
            ? {
                ...p,
                promotionalPermission: 'nao_autorizado',
                optOutPromotional: true,
                recordedAt: getTodayIsoDate(),
                source: 'Solicitação registrada em histórico de contato CRM',
                recordedByName: actor.name,
                updatedAt: nowIso,
              }
            : p
        );
      } else {
        nextPrefs = [
          ...nextPrefs,
          {
            id: generateUuid(),
            organizationId: orgId,
            clinicId,
            patientId: resolvedPatientId,
            preferredChannel: 'nao_informado',
            promotionalPermission: 'nao_autorizado',
            optOutPromotional: true,
            recordedAt: getTodayIsoDate(),
            source: 'Solicitação registrada em histórico de contato CRM',
            recordedByName: actor.name,
            createdAt: nowIso,
            updatedAt: nowIso,
          },
        ];
      }
    }

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      crmLeads: nextLeads,
      crmOpportunities: nextOpps,
      crmContactLogs: [log, ...(store.crmContactLogs ?? [])],
      crmPatientContactPreferences: nextPrefs,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: log };
  },

  async saveTask(
    input: {
      id?: EntityId;
      leadId?: EntityId;
      patientId?: EntityId;
      opportunityId?: EntityId;
      budgetId?: EntityId;
      appointmentId?: EntityId;
      surgicalCaseId?: EntityId;
      postOpFollowUpPlanId?: EntityId;
      sourceEventKey?: string;
      sourceEventType?: CrmFollowUpSourceEventType;
      isClinicalFollowUp?: boolean;
      type: CrmTaskType;
      responsibleName: string;
      responsibleProfessionalId?: EntityId;
      dueDate: string;
      priority: CrmTaskPriority;
      description: string;
      status?: CrmTaskStatus;
      professionalReviewStatus?: CrmProfessionalReviewStatus;
      notes?: string;
    },
    actor: CrmActor,
    options?: CrmWriteOptions
  ): Promise<RepositoryResult<CrmTask>> {
    const isClinical = Boolean(
      input.isClinicalFollowUp || input.type === 'acompanhamento_pos_operatorio'
    );
    const guardErr = guardCrmWrite(
      options,
      isClinical ? ['crm.manage', 'clinical_records.view'] : ['crm.manage']
    );
    if (guardErr) return { ok: false, error: guardErr };

    if (
      isClinical &&
      options?.effectivePermissions &&
      !options.effectivePermissions.includes('clinical_records.view')
    ) {
      return {
        ok: false,
        error:
          'Acompanhamentos pós-operatórios/clínicos exigem permissão clínica (clinical_records.view), mantidos separados de tarefas puramente administrativas.',
      };
    }

    const loaded = await loadStore();
    if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
    const store = loaded.data;
    const orgId = store.selectedOrganizationId;
    const clinicId = store.selectedClinicId;
    const nowIso = new Date().toISOString();

    if (!input.description.trim()) {
      return { ok: false, error: 'Informe a descrição administrativa da tarefa.' };
    }
    if (!isValidCivilDate(input.dueDate)) {
      return { ok: false, error: 'Informe um prazo válido para a tarefa.' };
    }

    // Validação de integridade organizacional e compatibilidade entre entidades vinculadas
    if (
      input.patientId &&
      !store.patients.some((p) => p.id === input.patientId && p.organizationId === orgId)
    ) {
      return { ok: false, error: 'Paciente informado não pertence a esta organização.' };
    }
    if (
      input.leadId &&
      !(store.crmLeads ?? []).some((l) => l.id === input.leadId && l.organizationId === orgId)
    ) {
      return { ok: false, error: 'Lead informado não pertence a esta organização.' };
    }
    if (input.opportunityId) {
      const opp = (store.crmOpportunities ?? []).find(
        (o) => o.id === input.opportunityId && o.organizationId === orgId
      );
      if (!opp) return { ok: false, error: 'Oportunidade não encontrada nesta organização.' };
      if (input.patientId && opp.patientId && opp.patientId !== input.patientId) {
        return { ok: false, error: 'Oportunidade incompatível com o paciente informado.' };
      }
    }
    if (input.budgetId) {
      const budget = (store.budgets ?? []).find(
        (b) => b.id === input.budgetId && b.organizationId === orgId
      );
      if (!budget) return { ok: false, error: 'Orçamento não encontrado nesta organização.' };
      if (input.patientId && budget.patientId !== input.patientId) {
        return { ok: false, error: 'Orçamento incompatível com o paciente informado.' };
      }
    }
    if (input.appointmentId) {
      const appt = store.appointments.find(
        (a) => a.id === input.appointmentId && a.organizationId === orgId
      );
      if (!appt) return { ok: false, error: 'Agendamento não encontrado nesta organização.' };
      if (input.patientId && appt.patientId !== input.patientId) {
        return { ok: false, error: 'Agendamento incompatível com o paciente informado.' };
      }
    }
    if (input.surgicalCaseId) {
      const sc = (store.surgicalCases ?? []).find(
        (c) => c.id === input.surgicalCaseId && c.organizationId === orgId
      );
      if (!sc) return { ok: false, error: 'Caso cirúrgico não encontrado nesta organização.' };
      if (input.patientId && sc.patientId !== input.patientId) {
        return { ok: false, error: 'Caso cirúrgico incompatível com o paciente informado.' };
      }
    }
    if (input.postOpFollowUpPlanId) {
      const plan = (store.postOpFollowUpPlans ?? []).find(
        (p) => p.id === input.postOpFollowUpPlanId && p.organizationId === orgId
      );
      if (!plan) {
        return { ok: false, error: 'Plano de acompanhamento pós-operatório não encontrado.' };
      }
      if (input.patientId && plan.patientId !== input.patientId) {
        return { ok: false, error: 'Plano pós-operatório incompatível com o paciente informado.' };
      }
    }

    const tasks = store.crmTasks ?? [];
    let saved: CrmTask;
    let nextTasks: CrmTask[];

    if (input.id) {
      const existing = tasks.find((t) => t.id === input.id && t.organizationId === orgId);
      if (!existing) return { ok: false, error: 'Tarefa comercial não encontrada.' };
      const nextStatus = input.status ?? existing.status;
      saved = {
        ...existing,
        leadId: input.leadId ?? existing.leadId,
        patientId: input.patientId ?? existing.patientId,
        opportunityId: input.opportunityId ?? existing.opportunityId,
        budgetId: input.budgetId ?? existing.budgetId,
        appointmentId: input.appointmentId ?? existing.appointmentId,
        surgicalCaseId: input.surgicalCaseId ?? existing.surgicalCaseId,
        postOpFollowUpPlanId: input.postOpFollowUpPlanId ?? existing.postOpFollowUpPlanId,
        isClinicalFollowUp: input.isClinicalFollowUp ?? existing.isClinicalFollowUp,
        type: input.type,
        responsibleName: input.responsibleName.trim() || actor.name,
        responsibleProfessionalId: input.responsibleProfessionalId ?? existing.responsibleProfessionalId,
        dueDate: input.dueDate,
        priority: input.priority,
        description: input.description.trim(),
        status: nextStatus,
        completedAt: nextStatus === 'concluida' ? (existing.completedAt ?? nowIso) : undefined,
        canceledAt: nextStatus === 'cancelada' ? (existing.canceledAt ?? nowIso) : undefined,
        professionalReviewStatus:
          input.professionalReviewStatus ?? existing.professionalReviewStatus,
        notes: input.notes?.trim() || undefined,
        updatedAt: nowIso,
      };
      nextTasks = tasks.map((t) => (t.id === saved.id ? saved : t));
    } else {
      const trimmedKey = input.sourceEventKey?.trim() || undefined;
      if (trimmedKey) {
        const duplicate = tasks.find(
          (t) =>
            t.organizationId === orgId &&
            t.sourceEventKey === trimmedKey &&
            t.status !== 'cancelada'
        );
        if (duplicate) {
          return {
            ok: false,
            error: `Já existe uma tarefa ativa para o evento de origem (${trimmedKey}). Geração duplicada bloqueada.`,
          };
        }
      }

      saved = {
        id: generateUuid(),
        organizationId: orgId,
        clinicId,
        leadId: input.leadId || undefined,
        patientId: input.patientId || undefined,
        opportunityId: input.opportunityId || undefined,
        budgetId: input.budgetId || undefined,
        appointmentId: input.appointmentId || undefined,
        surgicalCaseId: input.surgicalCaseId || undefined,
        postOpFollowUpPlanId: input.postOpFollowUpPlanId || undefined,
        sourceEventKey: trimmedKey,
        sourceEventType: input.sourceEventType ?? 'manual',
        isClinicalFollowUp: isClinical,
        type: input.type,
        responsibleName: input.responsibleName.trim() || actor.name,
        responsibleProfessionalId: input.responsibleProfessionalId || actor.professionalId,
        dueDate: input.dueDate,
        priority: input.priority,
        description: input.description.trim(),
        status: input.status ?? 'pendente',
        contactAttemptsCount: 0,
        professionalReviewStatus:
          input.professionalReviewStatus ?? (isClinical ? 'pending_review' : 'not_required'),
        notes: input.notes?.trim() || undefined,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      nextTasks = [saved, ...tasks];
    }

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      crmTasks: nextTasks,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: saved };
  },

  /**
   * I010: Gera tarefas de follow-up de forma idempotente (por `sourceEventKey`) para:
   * - faltas em agendamentos, orçamentos pendentes, aceite parcial, pós-operatório e manutenção periódica.
   * Nunca realiza diagnóstico, triagem automática ou disparo automático de mensagens.
   */
  async generateFollowUpTasksFromEvents(
    params: {
      todayIso?: string;
      includeTypes?: Array<Exclude<CrmFollowUpSourceEventType, 'manual'>>;
    },
    actor: CrmActor,
    options?: CrmWriteOptions
  ): Promise<
    RepositoryResult<{
      createdTasks: CrmTask[];
      skippedExistingCount: number;
    }>
  > {
    const guardErr = guardCrmWrite(options, ['crm.manage', 'clinical_records.view']);
    if (guardErr) return { ok: false, error: guardErr };

    const loaded = await loadStore();
    if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
    const store = loaded.data;
    const orgId = store.selectedOrganizationId;
    const clinicId = store.selectedClinicId;
    const nowIso = new Date().toISOString();
    const todayIso = params.todayIso && isValidCivilDate(params.todayIso)
      ? params.todayIso
      : getTodayIsoDate();

    const canIncludeClinical =
      !options?.effectivePermissions ||
      options.effectivePermissions.includes('clinical_records.view');
    const requestedTypes = params.includeTypes ?? [
      'missed_appointment',
      'pending_quotation',
      'partial_acceptance',
      ...(canIncludeClinical ? (['postoperative'] as const) : []),
      'periodic_maintenance',
    ];
    if (
      requestedTypes.includes('postoperative') &&
      options?.effectivePermissions &&
      !canIncludeClinical
    ) {
      return {
        ok: false,
        error:
          'A geração de tarefas de acompanhamento pós-operatório exige permissão clínica (clinical_records.view).',
      };
    }

    const orgTasks = (store.crmTasks ?? []).filter((t) => t.organizationId === orgId);
    const allCandidatesWithoutExisting = buildConfigurableFollowUpCandidates({
      todayIso,
      patients: store.patients.filter((p) => p.organizationId === orgId),
      professionals: store.professionals.filter((p) => p.organizationId === orgId),
      appointments: store.appointments.filter((a) => a.organizationId === orgId),
      budgets: (store.budgets ?? []).filter((b) => b.organizationId === orgId),
      opportunities: (store.crmOpportunities ?? []).filter((o) => o.organizationId === orgId),
      leads: (store.crmLeads ?? []).filter((l) => l.organizationId === orgId),
      contactPreferences: (store.crmPatientContactPreferences ?? []).filter(
        (p) => p.organizationId === orgId
      ),
      existingTasks: [],
      surgicalCases: (store.surgicalCases ?? []).filter((c) => c.organizationId === orgId),
      postOpFollowUpPlans: (store.postOpFollowUpPlans ?? []).filter(
        (p) => p.organizationId === orgId
      ),
      surgicalProtocolTemplates: (store.surgicalProtocolTemplates ?? []).filter(
        (t) => t.organizationId === orgId
      ),
      settings: store.crmSettings,
      defaultResponsibleName: actor.name,
      defaultResponsibleProfessionalId: actor.professionalId,
      includeTypes: requestedTypes,
    });

    const activeExistingKeys = new Set(
      orgTasks
        .filter((t) => t.sourceEventKey && t.status !== 'cancelada')
        .map((t) => t.sourceEventKey!)
    );

    const freshCandidates = allCandidatesWithoutExisting.filter(
      (c) => !activeExistingKeys.has(c.sourceEventKey)
    );
    const skippedExistingCount = allCandidatesWithoutExisting.length - freshCandidates.length;

    if (freshCandidates.length === 0) {
      return {
        ok: true,
        data: { createdTasks: [], skippedExistingCount },
      };
    }

    const createdTasks: CrmTask[] = freshCandidates.map((c) => ({
      id: generateUuid(),
      organizationId: orgId,
      clinicId,
      leadId: c.leadId,
      patientId: c.patientId,
      opportunityId: c.opportunityId,
      budgetId: c.budgetId,
      appointmentId: c.appointmentId,
      surgicalCaseId: c.surgicalCaseId,
      postOpFollowUpPlanId: c.postOpFollowUpPlanId,
      sourceEventKey: c.sourceEventKey,
      sourceEventType: c.sourceEventType,
      isClinicalFollowUp: c.isClinicalFollowUp,
      type: c.type,
      responsibleName: c.responsibleName,
      responsibleProfessionalId: c.responsibleProfessionalId,
      dueDate: c.dueDate,
      priority: c.priority,
      description: c.description,
      status: 'pendente',
      contactAttemptsCount: 0,
      professionalReviewStatus: c.requiresProfessionalReview ? 'pending_review' : 'not_required',
      createdAt: nowIso,
      updatedAt: nowIso,
    }));

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      crmTasks: [...createdTasks, ...(store.crmTasks ?? [])],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };

    return {
      ok: true,
      data: {
        createdTasks,
        skippedExistingCount,
      },
    };
  },

  /**
   * I010: Registra tentativa de contato em tarefa de follow-up, informação relatada pelo paciente
   * e revisão explícita pelo profissional responsável (sem diagnóstico ou triagem automatizada).
   */
  async recordFollowUpContactAttemptAndReview(
    input: {
      taskId: EntityId;
      contactChannel?: CrmContactChannelType;
      outcome?: CrmContactOutcome;
      administrativeSummary?: string;
      /** Relato informado pelo paciente (exige permissão clínica quando associado a pós-operatório). */
      patientReportedSummary?: string;
      /** Marca a revisão clínica pelo profissional responsável (exige permissão clínica). */
      markReviewedByProfessional?: boolean;
      professionalReviewNotes?: string;
      completeTask?: boolean;
    },
    actor: CrmActor,
    options?: CrmWriteOptions
  ): Promise<RepositoryResult<CrmTask>> {
    const guardErr = guardCrmWrite(options, ['crm.manage', 'clinical_records.view']);
    if (guardErr) return { ok: false, error: guardErr };

    const loaded = await loadStore();
    if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
    const store = loaded.data;
    const orgId = store.selectedOrganizationId;
    const clinicId = store.selectedClinicId;
    const nowIso = new Date().toISOString();

    const task = (store.crmTasks ?? []).find(
      (t) => t.id === input.taskId && t.organizationId === orgId
    );
    if (!task) return { ok: false, error: 'Tarefa de acompanhamento não encontrada.' };

    const isClinicalTask = Boolean(
      task.isClinicalFollowUp || task.type === 'acompanhamento_pos_operatorio'
    );
    const hasClinicalPerm =
      !options?.effectivePermissions ||
      options.effectivePermissions.includes('clinical_records.view') ||
      options.effectivePermissions.includes('clinical_records.create');

    if (input.markReviewedByProfessional && !hasClinicalPerm) {
      return {
        ok: false,
        error:
          'Apenas usuários com permissão clínica (clinical_records.view) podem registrar revisão profissional de acompanhamento pós-operatório.',
      };
    }
    if (isClinicalTask && input.patientReportedSummary?.trim() && !hasClinicalPerm) {
      return {
        ok: false,
        error:
          'O registro de informações clínicas relatadas pelo paciente em pós-operatório exige permissão clínica.',
      };
    }

    const recordedAttempt = Boolean(
      input.contactChannel || input.administrativeSummary?.trim() || input.patientReportedSummary?.trim()
    );

    const nextReviewStatus: CrmProfessionalReviewStatus = input.markReviewedByProfessional
      ? 'reviewed'
      : isClinicalTask && input.patientReportedSummary?.trim()
        ? 'pending_review'
        : (task.professionalReviewStatus ?? (isClinicalTask ? 'pending_review' : 'not_required'));

    const nextStatus: CrmTaskStatus = input.completeTask
      ? 'concluida'
      : recordedAttempt && task.status === 'pendente'
        ? 'em_andamento'
        : task.status;

    const updatedTask: CrmTask = {
      ...task,
      status: nextStatus,
      completedAt: nextStatus === 'concluida' ? (task.completedAt ?? nowIso) : task.completedAt,
      contactAttemptsCount: (task.contactAttemptsCount ?? 0) + (recordedAttempt ? 1 : 0),
      lastAttemptAt: recordedAttempt ? nowIso : task.lastAttemptAt,
      patientReportedSummary:
        input.patientReportedSummary !== undefined
          ? input.patientReportedSummary.trim() || task.patientReportedSummary
          : task.patientReportedSummary,
      professionalReviewStatus: nextReviewStatus,
      reviewedByProfessionalId: input.markReviewedByProfessional
        ? actor.professionalId
        : task.reviewedByProfessionalId,
      reviewedByName: input.markReviewedByProfessional ? actor.name : task.reviewedByName,
      reviewedAt: input.markReviewedByProfessional ? nowIso : task.reviewedAt,
      professionalReviewNotes: input.markReviewedByProfessional
        ? input.professionalReviewNotes?.trim() || task.professionalReviewNotes
        : task.professionalReviewNotes,
      updatedAt: nowIso,
    };

    let nextContactLogs = store.crmContactLogs ?? [];
    if (recordedAttempt && input.administrativeSummary?.trim()) {
      const log: CrmContactLog = {
        id: generateUuid(),
        organizationId: orgId,
        clinicId,
        leadId: task.leadId,
        patientId: task.patientId,
        opportunityId: task.opportunityId,
        contactType: input.contactChannel ?? 'whatsapp',
        contactedAt: nowIso.slice(0, 16),
        responsibleName: actor.name,
        responsibleProfessionalId: actor.professionalId,
        outcome: input.outcome ?? 'contato_realizado',
        administrativeSummary: input.administrativeSummary.trim(),
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      nextContactLogs = [log, ...nextContactLogs];
    }

    // Reutiliza PostOpContactLog existente (`store.postOpContacts`) quando vinculado a caso cirúrgico
    let nextPostOpContacts = store.postOpContacts ?? [];
    if (
      isClinicalTask &&
      task.surgicalCaseId &&
      task.patientId &&
      (input.patientReportedSummary?.trim() || input.administrativeSummary?.trim())
    ) {
      const postOpChannel: PostOpContactLog['channel'] =
        input.contactChannel === 'whatsapp' || input.contactChannel === 'instagram'
          ? 'mensagem'
          : input.contactChannel === 'presencial'
            ? 'presencial'
            : input.contactChannel === 'ligacao'
              ? 'telefone'
              : 'outro';
      const summaryParts = [
        input.patientReportedSummary?.trim()
          ? `Relato do paciente: ${input.patientReportedSummary.trim()}`
          : '',
        input.administrativeSummary?.trim()
          ? `Registro: ${input.administrativeSummary.trim()}`
          : '',
        input.markReviewedByProfessional
          ? `Revisão profissional (${actor.name})${input.professionalReviewNotes?.trim() ? `: ${input.professionalReviewNotes.trim()}` : ''}`
          : 'Aguardando revisão do profissional responsável.',
      ].filter(Boolean);
      const postOpLog: PostOpContactLog = {
        id: generateUuid(),
        organizationId: orgId,
        surgicalCaseId: task.surgicalCaseId,
        patientId: task.patientId,
        contactDate: nowIso.slice(0, 10),
        channel: postOpChannel,
        responsibleProfessionalId:
          actor.professionalId ??
          task.responsibleProfessionalId ??
          store.professionals[0]?.id ??
          'prof-demo',
        summary: summaryParts.join(' | '),
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      nextPostOpContacts = [postOpLog, ...nextPostOpContacts];
    }

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      crmTasks: (store.crmTasks ?? []).map((t) => (t.id === updatedTask.id ? updatedTask : t)),
      crmContactLogs: nextContactLogs,
      postOpContacts: nextPostOpContacts,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updatedTask };
  },

  async saveMessageTemplate(input: {
    id?: EntityId;
    name: string;
    category: CrmMessageTemplateCategory;
    body: string;
    active?: boolean;
    notes?: string;
  }): Promise<RepositoryResult<CrmMessageTemplate>> {
    const loaded = await loadStore();
    if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
    const store = loaded.data;
    const orgId = store.selectedOrganizationId;
    const nowIso = new Date().toISOString();

    if (!input.name.trim() || !input.body.trim()) {
      return { ok: false, error: 'Informe o nome e o texto administrativo do modelo.' };
    }

    const list = store.crmMessageTemplates ?? [];
    let saved: CrmMessageTemplate;
    let nextList: CrmMessageTemplate[];

    if (input.id) {
      const existing = list.find((t) => t.id === input.id && t.organizationId === orgId);
      if (!existing) return { ok: false, error: 'Modelo de mensagem não encontrado.' };
      saved = {
        ...existing,
        name: input.name.trim(),
        category: input.category,
        body: input.body.trim(),
        active: input.active ?? existing.active,
        notes: input.notes?.trim() || undefined,
        updatedAt: nowIso,
      };
      nextList = list.map((t) => (t.id === saved.id ? saved : t));
    } else {
      saved = {
        id: generateUuid(),
        organizationId: orgId,
        name: input.name.trim(),
        category: input.category,
        body: input.body.trim(),
        active: input.active ?? true,
        isSystemDefault: false,
        notes: input.notes?.trim() || undefined,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      nextList = [saved, ...list];
    }

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      crmMessageTemplates: nextList,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: saved };
  },

  // --------------------------------------------------------------------------
  // 013-E: Campanhas & Investimentos
  // --------------------------------------------------------------------------
  async saveCampaign(input: {
    id?: EntityId;
    name: string;
    channelId: EntityId;
    platform: CrmCampaignPlatform;
    externalId?: string;
    administrativeObjective: string;
    specialty?: string;
    promotedService?: string;
    professionalId?: EntityId;
    startDate: string;
    endDate?: string;
    plannedBudgetCents: MoneyCents;
    status: CrmCampaignStatus;
    manualMetrics?: CrmCampaignManualMetrics;
    notes?: string;
  }): Promise<RepositoryResult<CrmCampaign>> {
    const loaded = await loadStore();
    if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
    const store = loaded.data;
    const orgId = store.selectedOrganizationId;
    const clinicId = store.selectedClinicId;
    const nowIso = new Date().toISOString();

    if (!input.name.trim()) return { ok: false, error: 'Informe o nome da campanha.' };
    if (!isValidCivilDate(input.startDate)) {
      return { ok: false, error: 'Informe uma data inicial válida para a campanha.' };
    }
    if (input.endDate && (!isValidCivilDate(input.endDate) || input.endDate < input.startDate)) {
      return { ok: false, error: 'A data final da campanha deve ser válida e não anterior à inicial.' };
    }
    if (!isSafeMoneyCents(input.plannedBudgetCents) || input.plannedBudgetCents < 0) {
      return { ok: false, error: 'Orçamento previsto inválido.' };
    }
    if (
      !(store.crmAcquisitionChannels ?? []).some(
        (c) => c.id === input.channelId && c.organizationId === orgId
      )
    ) {
      return { ok: false, error: 'Canal de aquisição inválido para esta campanha.' };
    }

    const campaigns = store.crmCampaigns ?? [];
    let saved: CrmCampaign;
    let nextList: CrmCampaign[];

    if (input.id) {
      const existing = campaigns.find((c) => c.id === input.id && c.organizationId === orgId);
      if (!existing) return { ok: false, error: 'Campanha não encontrada.' };
      saved = {
        ...existing,
        name: input.name.trim(),
        channelId: input.channelId,
        platform: input.platform,
        externalId: input.externalId?.trim() || undefined,
        administrativeObjective: input.administrativeObjective.trim(),
        specialty: input.specialty?.trim() || undefined,
        promotedService: input.promotedService?.trim() || undefined,
        professionalId: input.professionalId || undefined,
        startDate: input.startDate,
        endDate: input.endDate || undefined,
        plannedBudgetCents: input.plannedBudgetCents,
        status: input.status,
        manualMetrics: input.manualMetrics
          ? { ...input.manualMetrics, updatedAt: nowIso }
          : existing.manualMetrics,
        notes: input.notes?.trim() || undefined,
        updatedAt: nowIso,
      };
      nextList = campaigns.map((c) => (c.id === saved.id ? saved : c));
    } else {
      saved = {
        id: generateUuid(),
        organizationId: orgId,
        clinicId,
        code: generateNextCampaignCode(campaigns.map((c) => c.code)),
        name: input.name.trim(),
        channelId: input.channelId,
        platform: input.platform,
        externalId: input.externalId?.trim() || undefined,
        administrativeObjective: input.administrativeObjective.trim() || 'Captação demonstrativa',
        specialty: input.specialty?.trim() || undefined,
        promotedService: input.promotedService?.trim() || undefined,
        professionalId: input.professionalId || undefined,
        startDate: input.startDate,
        endDate: input.endDate || undefined,
        plannedBudgetCents: input.plannedBudgetCents,
        status: input.status,
        manualMetrics: input.manualMetrics
          ? { ...input.manualMetrics, updatedAt: nowIso }
          : undefined,
        notes: input.notes?.trim() || undefined,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      nextList = [saved, ...campaigns];
    }

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      crmCampaigns: nextList,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: saved };
  },

  async recordCampaignInvestment(input: {
    campaignId: EntityId;
    category: CrmInvestmentCategory;
    kind: CrmInvestmentKind;
    source: CrmInvestmentSource;
    linkedPayableTitleId?: EntityId;
    amountCents: MoneyCents;
    occurredDate: string;
    description: string;
    notes?: string;
  }): Promise<RepositoryResult<CrmCampaignInvestment>> {
    const loaded = await loadStore();
    if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
    const store = loaded.data;
    const orgId = store.selectedOrganizationId;
    const clinicId = store.selectedClinicId;
    const nowIso = new Date().toISOString();

    const campaign = (store.crmCampaigns ?? []).find(
      (c) => c.id === input.campaignId && c.organizationId === orgId
    );
    if (!campaign) return { ok: false, error: 'Campanha não encontrada.' };

    if (!isValidCivilDate(input.occurredDate)) {
      return { ok: false, error: 'Informe uma data válida para o investimento.' };
    }
    if (!isSafeMoneyCents(input.amountCents) || input.amountCents <= 0) {
      return { ok: false, error: 'Informe um valor positivo para o investimento.' };
    }

    let resolvedAmount = input.amountCents;
    let resolvedDesc = input.description.trim();

    if (input.source === 'financeiro_vinculado') {
      if (!input.linkedPayableTitleId) {
        return { ok: false, error: 'Selecione a despesa do módulo Financeiro a vincular.' };
      }
      const payable = (store.payableTitles ?? []).find(
        (p) => p.id === input.linkedPayableTitleId && p.organizationId === orgId
      );
      if (!payable) return { ok: false, error: 'Despesa financeira não encontrada.' };

      // Impede duplicação de despesa já vinculada a campanhas
      const alreadyLinked = (store.crmCampaignInvestments ?? []).find(
        (inv) => inv.linkedPayableTitleId === payable.id
      );
      if (alreadyLinked) {
        return {
          ok: false,
          error:
            'Esta despesa do Financeiro já está vinculada a uma campanha. Vinculação duplicada bloqueada.',
        };
      }
      resolvedAmount = payable.amountCents;
      if (!resolvedDesc) resolvedDesc = payable.description;
    }

    if (!resolvedDesc) {
      return { ok: false, error: 'Informe a descrição do investimento.' };
    }

    const investment: CrmCampaignInvestment = {
      id: generateUuid(),
      organizationId: orgId,
      clinicId,
      campaignId: campaign.id,
      category: input.category,
      kind: input.kind,
      source: input.source,
      linkedPayableTitleId:
        input.source === 'financeiro_vinculado' ? input.linkedPayableTitleId : undefined,
      amountCents: resolvedAmount,
      occurredDate: input.occurredDate,
      description: resolvedDesc,
      notes: input.notes?.trim() || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      crmCampaignInvestments: [investment, ...(store.crmCampaignInvestments ?? [])],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: investment };
  },

  // --------------------------------------------------------------------------
  // 013-F: Preferências de Contato & Opt-out Promocional
  // --------------------------------------------------------------------------
  async savePatientContactPreference(
    input: {
      patientId: EntityId;
      preferredChannel: ContactPreference;
      promotionalPermission: CrmPromotionalPermission;
      optOutPromotional: boolean;
      source: string;
      notes?: string;
    },
    actor: CrmActor,
    options?: CrmWriteOptions
  ): Promise<RepositoryResult<CrmPatientContactPreference>> {
    const guardErr = guardCrmWrite(options);
    if (guardErr) return { ok: false, error: guardErr };

    const loaded = await loadStore();
    if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
    const store = loaded.data;
    const orgId = store.selectedOrganizationId;
    const clinicId = store.selectedClinicId;
    const nowIso = new Date().toISOString();
    const todayIso = getTodayIsoDate();

    const patient = store.patients.find(
      (p) => p.id === input.patientId && p.organizationId === orgId
    );
    if (!patient) return { ok: false, error: 'Paciente não encontrado.' };

    const effectivePermission: CrmPromotionalPermission = input.optOutPromotional
      ? 'nao_autorizado'
      : input.promotionalPermission;

    const list = store.crmPatientContactPreferences ?? [];
    const existing = list.find(
      (p) => p.patientId === patient.id && p.organizationId === orgId
    );

    let saved: CrmPatientContactPreference;
    let nextList: CrmPatientContactPreference[];

    if (existing) {
      saved = {
        ...existing,
        preferredChannel: input.preferredChannel,
        promotionalPermission: effectivePermission,
        optOutPromotional: input.optOutPromotional,
        recordedAt: todayIso,
        source: input.source.trim() || existing.source,
        recordedByName: actor.name,
        notes: input.notes?.trim() || undefined,
        updatedAt: nowIso,
      };
      nextList = list.map((p) => (p.id === saved.id ? saved : p));
    } else {
      saved = {
        id: generateUuid(),
        organizationId: orgId,
        clinicId,
        patientId: patient.id,
        preferredChannel: input.preferredChannel,
        promotionalPermission: effectivePermission,
        optOutPromotional: input.optOutPromotional,
        recordedAt: todayIso,
        source: input.source.trim() || 'Registro administrativo CRM (Demo)',
        recordedByName: actor.name,
        notes: input.notes?.trim() || undefined,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      nextList = [...list, saved];
    }

    // Sincroniza opt-out nos leads vinculados a este paciente
    const nextLeads = (store.crmLeads ?? []).map((l) =>
      l.linkedPatientId === patient.id
        ? {
            ...l,
            promotionalContactPermission: effectivePermission,
            optedOutPromotional: input.optOutPromotional,
            optOutRecordedAt: input.optOutPromotional ? nowIso : l.optOutRecordedAt,
            updatedAt: nowIso,
          }
        : l
    );

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      crmPatientContactPreferences: nextList,
      crmLeads: nextLeads,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: saved };
  },

  /**
   * Valida e cria tarefa promocional/reativação garantindo bloqueio estrito para pacientes com opt-out (Teste 13).
   */
  async createPromotionalFollowUpTask(
    input: {
      patientId: EntityId;
      dueDate: string;
      description: string;
    },
    actor: CrmActor,
    options?: CrmWriteOptions
  ): Promise<RepositoryResult<CrmTask>> {
    const guardErr = guardCrmWrite(options);
    if (guardErr) return { ok: false, error: guardErr };

    const loaded = await loadStore();
    if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
    const store = loaded.data;
    const orgId = store.selectedOrganizationId;

    const pref = (store.crmPatientContactPreferences ?? []).find(
      (p) => p.patientId === input.patientId && p.organizationId === orgId
    );
    const linkedLead = (store.crmLeads ?? []).find(
      (l) => l.linkedPatientId === input.patientId && l.organizationId === orgId
    );

    const check = checkPromotionalContactEligibility({
      lead: linkedLead,
      patientPreference: pref,
    });

    if (!check.allowed) {
      return { ok: false, error: check.reason };
    }

    return this.saveTask(
      {
        patientId: input.patientId,
        leadId: linkedLead?.id,
        type: 'verificar_interesse',
        responsibleName: actor.name,
        responsibleProfessionalId: actor.professionalId,
        dueDate: input.dueDate,
        priority: 'baixa',
        description: input.description,
      },
      actor,
      options
    );
  },

  // --------------------------------------------------------------------------
  // Configurações do Módulo CRM
  // --------------------------------------------------------------------------
  async updateSettings(
    partial: Partial<Omit<CrmModuleSettings, 'organizationId' | 'updatedAt'>>,
    options?: CrmWriteOptions
  ): Promise<RepositoryResult<CrmModuleSettings>> {
    const guardErr = guardCrmWrite(options);
    if (guardErr) return { ok: false, error: guardErr };

    const loaded = await loadStore();
    if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
    const store = loaded.data;
    const nowIso = new Date().toISOString();

    const current =
      store.crmSettings ?? createDefaultCrmSettings(store.selectedOrganizationId, nowIso);
    const nextSettings: CrmModuleSettings = {
      ...current,
      ...partial,
      organizationId: store.selectedOrganizationId,
      budgetExpiringSoonDays: Math.max(
        1,
        Math.round(partial.budgetExpiringSoonDays ?? current.budgetExpiringSoonDays)
      ),
      budgetNoRecentContactDays: Math.max(
        1,
        Math.round(partial.budgetNoRecentContactDays ?? current.budgetNoRecentContactDays)
      ),
      patientInactivityDefaultDays: Math.max(
        15,
        Math.round(partial.patientInactivityDefaultDays ?? current.patientInactivityDefaultDays)
      ),
      missedAppointmentFollowUpDays: Math.max(
        0,
        Math.round(
          partial.missedAppointmentFollowUpDays ?? current.missedAppointmentFollowUpDays ?? 1
        )
      ),
      pendingBudgetFollowUpDays: Math.max(
        0,
        Math.round(partial.pendingBudgetFollowUpDays ?? current.pendingBudgetFollowUpDays ?? 3)
      ),
      partialAcceptanceFollowUpDays: Math.max(
        0,
        Math.round(
          partial.partialAcceptanceFollowUpDays ?? current.partialAcceptanceFollowUpDays ?? 7
        )
      ),
      periodicMaintenanceDefaultDays: Math.max(
        30,
        Math.round(
          partial.periodicMaintenanceDefaultDays ?? current.periodicMaintenanceDefaultDays ?? 180
        )
      ),
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      crmSettings: nextSettings,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: nextSettings };
  },
};
