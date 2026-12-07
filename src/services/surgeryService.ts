import {
  buildOdontogramDescriptionForImplant,
  computeMaterialLineTotalCents,
  validateSurgicalMaterialInput,
} from '@/src/domain/surgery/traceabilityRules';
import {
  calculateActualSurgeryDurationMinutes,
  validateOperativeRecordAmendment,
  validateOperativeRecordDraft,
} from '@/src/domain/surgery/operativeRecordRules';
import {
  createDefaultPreOpChecklist,
  validateChecklistItemUpdate,
} from '@/src/domain/surgery/preOpRules';
import {
  generateNextSurgicalCaseCode,
  isPostSurgeryStatus,
  isValidTimeHHmm,
  validateSurgicalStatusTransition,
} from '@/src/domain/surgery/surgicalCaseRules';
import { isSafeMoneyCents } from '@/src/domain/financialMath';
import { addDaysToIsoDate, isValidCivilDate } from '@/src/lib/date';
import { generateUuid } from '@/src/lib/uuid';
import { clinicStoreRepository } from '@/src/repositories/persistenceAdapter';
import type {
  EntityId,
  MoneyCents,
  OdontogramRecord,
  PostOpComplication,
  PostOpComplicationPriority,
  PostOpComplicationStatus,
  PostOpContactChannel,
  PostOpContactLog,
  PostOpEvolutionEntry,
  PostOpFindingState,
  PostOpFollowUpPlan,
  PostOpInfoSource,
  PostOpReturnStatus,
  PostOpScheduledReturn,
  PreOpChecklistCategory,
  PreOpChecklistItem,
  PreOpChecklistItemStatus,
  PreOpExamItem,
  PreOpExamStatus,
  RepositoryResult,
  StorageSchemaV1,
  SurgicalCase,
  SurgicalCaseExtraCost,
  SurgicalCaseStatus,
  SurgicalLocationType,
  SurgicalMaterialCategory,
  SurgicalMaterialItem,
  SurgicalMaterialUsageStage,
  SurgicalOperativeRecord,
  SurgicalPlanningData,
  SurgicalProtocolTemplate,
  SurgicalRecordAmendment,
  SurgicalTeamMember,
  SurgicalTeamRole,
} from '@/src/types/models';

export interface CreateSurgicalCaseInput {
  patientId: EntityId;
  responsibleProfessionalId: EntityId;
  specialty: string;
  primaryProcedureId?: EntityId;
  primaryProcedureNameSnapshot: string;
  associatedProcedureIds?: EntityId[];
  careStructureProfileId?: EntityId;
  locationType: SurgicalLocationType;
  locationName: string;
  operatingRoom?: string;
  locationAdminContact?: string;
  locationLogisticsNotes?: string;
  plannedDate?: string;
  plannedStartTime?: string;
  plannedDurationMinutes: number;
  treatmentPlanId?: EntityId;
  treatmentStageId?: EntityId;
  linkedAppointmentId?: EntityId;
  linkedBudgetId?: EntityId;
  protocolTemplateId?: EntityId;
  description: string;
  notes?: string;
  initialStatus?: 'em_planejamento' | 'preparacao_pre_op' | 'programada';
}

export interface UpdateSurgicalCaseCoreInput {
  responsibleProfessionalId?: EntityId;
  specialty?: string;
  primaryProcedureId?: EntityId;
  primaryProcedureNameSnapshot?: string;
  associatedProcedureIds?: EntityId[];
  careStructureProfileId?: EntityId;
  locationType?: SurgicalLocationType;
  locationName?: string;
  operatingRoom?: string;
  locationAdminContact?: string;
  locationLogisticsNotes?: string;
  plannedDate?: string;
  plannedStartTime?: string;
  plannedDurationMinutes?: number;
  treatmentPlanId?: EntityId;
  treatmentStageId?: EntityId;
  linkedBudgetId?: EntityId;
  description?: string;
  notes?: string;
}

export interface OperativeRecordDraftInput {
  surgicalCaseId: EntityId;
  responsibleProfessionalId: EntityId;
  participatingTeamSnapshot: string;
  locationNameSnapshot: string;
  startDateTimeIso: string;
  endDateTimeIso: string;
  proceduresPerformed: string;
  anatomicalRegion: string;
  anesthesiaTypeRecorded: string;
  surgicalDescription: string;
  intraoperativeFindings: string;
  materialsUsedSummary: string;
  complications: string;
  conductAdopted: string;
  endCondition: string;
  postOpOrientations: string;
  notes?: string;
  finalize?: boolean;
}

export interface SurgicalMaterialInput {
  surgicalCaseId: EntityId;
  category: SurgicalMaterialCategory;
  usageStage: SurgicalMaterialUsageStage;
  productName: string;
  manufacturer?: string;
  brandOrSystem?: string;
  model?: string;
  commercialReference?: string;
  lotNumber?: string;
  serialNumber?: string;
  udiCode?: string;
  sanitaryRegistryUserReported?: string;
  diameter?: string;
  length?: string;
  anatomicalRegion?: string;
  toothFdi?: string;
  expirationDate?: string;
  usageDate?: string;
  unit: string;
  quantity: number;
  unitCostCents?: MoneyCents;
  totalCostCents?: MoneyCents;
  paidDirectlyByPatientToThirdParty?: boolean;
  responsibleProfessionalId?: EntityId;
  linkedAttachmentId?: EntityId;
  pricingMaterialId?: EntityId;
  inventoryProductId?: EntityId;
  inventoryVariantId?: EntityId;
  inventoryLotId?: EntityId;
  inventorySerialId?: EntityId;
  inventoryLocationId?: EntityId;
  isExternalThirdPartyMaterial?: boolean;
  inventoryPendingReconciliation?: boolean;
  inventoryPendingReason?: string;
  notes?: string;
}

export interface PostOpEvolutionInput {
  surgicalCaseId: EntityId;
  followUpPlanId: EntityId;
  recordedAt: string;
  professionalId: EntityId;
  sourceOfInfo: PostOpInfoSource;
  complaints: string;
  painScale0To10?: number | null;
  edema: PostOpFindingState;
  bleeding: PostOpFindingState;
  sensoryAlteration: PostOpFindingState;
  woundCondition: string;
  hygiene: string;
  diet: string;
  adherenceToOrientations: string;
  reportedMedications: string;
  clinicalFindings: string;
  professionalConduct: string;
  orientations: string;
  nextEvaluationDate?: string;
  customFields?: Array<{ label: string; value: string }>;
}

export interface SurgicalProtocolTemplateInput {
  name: string;
  specialty: string;
  relatedProcedureId?: EntityId;
  defaultLocationType?: SurgicalLocationType;
  defaultEstimatedDurationMinutes?: number;
  planningPrompts: string[];
  checklistTemplateItems: Array<{
    category: PreOpChecklistCategory;
    description: string;
  }>;
  suggestedDocumentTitles: string[];
  plannedMaterialsBlueprint: Array<{
    category: SurgicalMaterialCategory;
    productName: string;
    unit: string;
    quantity: number;
  }>;
  operativeRecordSectionPrompts: string[];
  followUpDayOffsets: Array<{
    dayOffset: number;
    label: string;
  }>;
  notes?: string;
}

async function loadStore(): Promise<RepositoryResult<StorageSchemaV1>> {
  const res = await clinicStoreRepository.getStore();
  if (!res.ok || !res.data) {
    return { ok: false, error: res.error ?? 'Erro ao carregar dados locais.' };
  }
  return { ok: true, data: res.data };
}

function emptyPlanningData(): SurgicalPlanningData {
  return {
    surgicalIndication: '',
    professionalDiagnosis: '',
    procedureObjectives: '',
    anatomicalRegion: '',
    involvedTeeth: [],
    plannedProceduresSummary: '',
    plannedTechnique: '',
    plannedAnesthesiaType: '',
    equipmentNeeds: '',
    observations: '',
  };
}

/**
 * Serviço dedicado do módulo de Gestão Cirúrgica e Acompanhamento Pós-Operatório (Pacote 011).
 * Isolado de clinicService.ts para manter baixa complexidade e responsabilidade única.
 */
export const surgeryService = {
  // ==========================================================================
  // 011-A — CASOS CIRÚRGICOS (CRUD, TRANSIÇÕES, ARQUIVAMENTO)
  // ==========================================================================

  async createSurgicalCase(
    input: CreateSurgicalCaseInput
  ): Promise<RepositoryResult<SurgicalCase>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const orgId = store.selectedOrganizationId;
    const patient = store.patients.find(
      (p) => p.id === input.patientId && p.organizationId === orgId
    );
    if (!patient) return { ok: false, error: 'Paciente não encontrado na organização ativa.' };

    const prof = store.professionals.find(
      (p) => p.id === input.responsibleProfessionalId && p.organizationId === orgId
    );
    if (!prof) return { ok: false, error: 'Profissional responsável não encontrado.' };

    if (!input.primaryProcedureNameSnapshot.trim()) {
      return { ok: false, error: 'Informe o procedimento cirúrgico principal.' };
    }
    if (!input.locationName.trim()) {
      return { ok: false, error: 'Informe o local de realização previsto.' };
    }
    if (
      !Number.isFinite(input.plannedDurationMinutes) ||
      input.plannedDurationMinutes <= 0 ||
      input.plannedDurationMinutes > 1440
    ) {
      return { ok: false, error: 'A duração estimada deve ser entre 1 e 1440 minutos.' };
    }
    if (input.plannedDate && !isValidCivilDate(input.plannedDate)) {
      return { ok: false, error: 'Data prevista da cirurgia inválida.' };
    }
    if (input.plannedStartTime && !isValidTimeHHmm(input.plannedStartTime)) {
      return { ok: false, error: 'Horário previsto inválido (utilize HH:mm).' };
    }

    if (input.linkedAppointmentId) {
      const appt = store.appointments.find((a) => a.id === input.linkedAppointmentId);
      if (!appt || appt.patientId !== patient.id) {
        return {
          ok: false,
          error: 'Agendamento vinculado inexistente ou pertencente a outro paciente.',
        };
      }
    }
    if (input.treatmentPlanId) {
      const tp = (store.treatmentPlans ?? []).find((t) => t.id === input.treatmentPlanId);
      if (!tp || tp.patientId !== patient.id) {
        return {
          ok: false,
          error: 'Plano de tratamento vinculado inexistente ou pertencente a outro paciente.',
        };
      }
    }
    if (input.linkedBudgetId) {
      const budget = (store.budgets ?? []).find((b) => b.id === input.linkedBudgetId);
      if (!budget || budget.patientId !== patient.id) {
        return {
          ok: false,
          error: 'Orçamento vinculado inexistente ou pertencente a outro paciente.',
        };
      }
    }

    const template = input.protocolTemplateId
      ? (store.surgicalProtocolTemplates ?? []).find(
          (t) => t.id === input.protocolTemplateId && t.organizationId === orgId
        )
      : undefined;

    const existingCases = store.surgicalCases ?? [];
    const nowIso = new Date().toISOString();
    const caseId = generateUuid();
    const initialStatus: SurgicalCaseStatus = input.initialStatus ?? 'em_planejamento';

    const checklist = createDefaultPreOpChecklist(template?.checklistTemplateItems);
    const planning = emptyPlanningData();
    if (template && template.planningPrompts.length > 0) {
      planning.observations = `Tópicos estruturais do modelo "${template.name}":\n- ${template.planningPrompts.join('\n- ')}`;
    }

    const newCase: SurgicalCase = {
      id: caseId,
      code: generateNextSurgicalCaseCode(existingCases),
      organizationId: orgId,
      clinicId: store.selectedClinicId,
      patientId: patient.id,
      responsibleProfessionalId: prof.id,
      specialty: input.specialty.trim() || prof.specialty,
      primaryProcedureId: input.primaryProcedureId || undefined,
      primaryProcedureNameSnapshot: input.primaryProcedureNameSnapshot.trim(),
      associatedProcedureIds: input.associatedProcedureIds ?? [],
      careStructureProfileId: input.careStructureProfileId || undefined,
      locationType: input.locationType,
      locationName: input.locationName.trim(),
      operatingRoom: input.operatingRoom?.trim() || undefined,
      locationAdminContact: input.locationAdminContact?.trim() || undefined,
      locationLogisticsNotes: input.locationLogisticsNotes?.trim() || undefined,
      plannedDate: input.plannedDate || undefined,
      plannedStartTime: input.plannedStartTime || undefined,
      plannedDurationMinutes: Math.round(input.plannedDurationMinutes),
      treatmentPlanId: input.treatmentPlanId || undefined,
      treatmentStageId: input.treatmentStageId || undefined,
      linkedAppointmentId: input.linkedAppointmentId || undefined,
      linkedBudgetId: input.linkedBudgetId || undefined,
      protocolTemplateId: template?.id,
      protocolTemplateNameSnapshot: template?.name,
      protocolTemplateVersionSnapshot: template?.versionNumber,
      status: initialStatus,
      description: input.description.trim() || input.primaryProcedureNameSnapshot.trim(),
      notes: input.notes?.trim() || undefined,
      planning,
      team: [
        {
          id: generateUuid(),
          role: 'cirurgiao_responsavel',
          professionalId: prof.id,
          name: prof.name,
          councilRegistration: `${prof.council} ${prof.registrationNumber}`,
          contactInfo: prof.phone,
          isExternalContact: false,
        },
      ],
      preOpChecklist: checklist,
      preOpExams: [],
      linkedDocumentIds: [],
      extraCosts: [],
      statusHistory: [
        {
          id: generateUuid(),
          toStatus: initialStatus,
          changedAt: nowIso,
          changedByProfessionalId: prof.id,
          changedByName: prof.name,
          note: template
            ? `Caso criado a partir do modelo estrutural "${template.name}" (v${template.versionNumber}).`
            : 'Caso cirúrgico criado.',
        },
      ],
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    // Pré-preenche materiais PLANEJADOS (nunca "utilizados") quando modelo estrutural possuir blueprint
    const seededMaterials: SurgicalMaterialItem[] = (
      template?.plannedMaterialsBlueprint ?? []
    ).map((bp) => ({
      id: generateUuid(),
      organizationId: orgId,
      surgicalCaseId: caseId,
      patientId: patient.id,
      category: bp.category,
      usageStage: 'planejado',
      productName: bp.productName,
      unit: bp.unit,
      quantity: bp.quantity,
      responsibleProfessionalId: prof.id,
      createdAt: nowIso,
      updatedAt: nowIso,
    }));

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      surgicalCases: [...existingCases, newCase],
      surgicalMaterialItems: [...(store.surgicalMaterialItems ?? []), ...seededMaterials],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };

    return { ok: true, data: newCase };
  },

  async updateSurgicalCaseCore(
    caseId: EntityId,
    input: UpdateSurgicalCaseCoreInput
  ): Promise<RepositoryResult<SurgicalCase>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const existing = (store.surgicalCases ?? []).find((c) => c.id === caseId);
    if (!existing) return { ok: false, error: 'Caso cirúrgico não encontrado.' };

    if (input.plannedDate && !isValidCivilDate(input.plannedDate)) {
      return { ok: false, error: 'Data prevista inválida.' };
    }
    if (input.plannedStartTime && !isValidTimeHHmm(input.plannedStartTime)) {
      return { ok: false, error: 'Horário previsto inválido.' };
    }
    if (
      input.plannedDurationMinutes !== undefined &&
      (!Number.isFinite(input.plannedDurationMinutes) || input.plannedDurationMinutes <= 0)
    ) {
      return { ok: false, error: 'Duração prevista deve ser positiva.' };
    }
    if (input.linkedBudgetId) {
      const budget = (store.budgets ?? []).find((b) => b.id === input.linkedBudgetId);
      if (!budget || budget.patientId !== existing.patientId) {
        return { ok: false, error: 'Orçamento selecionado não pertence a este paciente.' };
      }
    }

    const nowIso = new Date().toISOString();
    const updated: SurgicalCase = {
      ...existing,
      responsibleProfessionalId:
        input.responsibleProfessionalId ?? existing.responsibleProfessionalId,
      specialty: input.specialty !== undefined ? input.specialty.trim() : existing.specialty,
      primaryProcedureId:
        input.primaryProcedureId !== undefined
          ? input.primaryProcedureId || undefined
          : existing.primaryProcedureId,
      primaryProcedureNameSnapshot:
        input.primaryProcedureNameSnapshot !== undefined
          ? input.primaryProcedureNameSnapshot.trim()
          : existing.primaryProcedureNameSnapshot,
      associatedProcedureIds: input.associatedProcedureIds ?? existing.associatedProcedureIds,
      careStructureProfileId:
        input.careStructureProfileId !== undefined
          ? input.careStructureProfileId || undefined
          : existing.careStructureProfileId,
      locationType: input.locationType ?? existing.locationType,
      locationName:
        input.locationName !== undefined ? input.locationName.trim() : existing.locationName,
      operatingRoom:
        input.operatingRoom !== undefined
          ? input.operatingRoom.trim() || undefined
          : existing.operatingRoom,
      locationAdminContact:
        input.locationAdminContact !== undefined
          ? input.locationAdminContact.trim() || undefined
          : existing.locationAdminContact,
      locationLogisticsNotes:
        input.locationLogisticsNotes !== undefined
          ? input.locationLogisticsNotes.trim() || undefined
          : existing.locationLogisticsNotes,
      plannedDate: input.plannedDate !== undefined ? input.plannedDate || undefined : existing.plannedDate,
      plannedStartTime:
        input.plannedStartTime !== undefined
          ? input.plannedStartTime || undefined
          : existing.plannedStartTime,
      plannedDurationMinutes:
        input.plannedDurationMinutes !== undefined
          ? Math.round(input.plannedDurationMinutes)
          : existing.plannedDurationMinutes,
      treatmentPlanId:
        input.treatmentPlanId !== undefined
          ? input.treatmentPlanId || undefined
          : existing.treatmentPlanId,
      treatmentStageId:
        input.treatmentStageId !== undefined
          ? input.treatmentStageId || undefined
          : existing.treatmentStageId,
      linkedBudgetId:
        input.linkedBudgetId !== undefined
          ? input.linkedBudgetId || undefined
          : existing.linkedBudgetId,
      description:
        input.description !== undefined ? input.description.trim() : existing.description,
      notes: input.notes !== undefined ? input.notes.trim() || undefined : existing.notes,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      surgicalCases: (store.surgicalCases ?? []).map((c) => (c.id === caseId ? updated : c)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async transitionSurgicalCaseStatus(params: {
    caseId: EntityId;
    nextStatus: SurgicalCaseStatus;
    changedByProfessionalId?: EntityId;
    changedByName?: string;
    note?: string;
    explicitClosureConfirmed?: boolean;
    closureSummary?: string;
  }): Promise<RepositoryResult<SurgicalCase>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const existing = (store.surgicalCases ?? []).find((c) => c.id === params.caseId);
    if (!existing) return { ok: false, error: 'Caso cirúrgico não encontrado.' };

    const check = validateSurgicalStatusTransition({
      currentStatus: existing.status,
      nextStatus: params.nextStatus,
      explicitClosureConfirmed: params.explicitClosureConfirmed,
      closureSummary: params.closureSummary,
    });
    if (!check.valid) return { ok: false, error: check.error };

    const nowIso = new Date().toISOString();
    const updated: SurgicalCase = {
      ...existing,
      status: params.nextStatus,
      closedAt: params.nextStatus === 'encerrada' ? nowIso : existing.closedAt,
      closedByProfessionalId:
        params.nextStatus === 'encerrada'
          ? params.changedByProfessionalId ?? existing.responsibleProfessionalId
          : existing.closedByProfessionalId,
      closureSummary:
        params.nextStatus === 'encerrada'
          ? params.closureSummary?.trim() || params.note?.trim() || existing.closureSummary
          : existing.closureSummary,
      statusHistory: [
        ...existing.statusHistory,
        {
          id: generateUuid(),
          fromStatus: existing.status,
          toStatus: params.nextStatus,
          changedAt: nowIso,
          changedByProfessionalId: params.changedByProfessionalId,
          changedByName: params.changedByName,
          note: params.note?.trim() || undefined,
        },
      ],
      updatedAt: nowIso,
    };

    // Ao cancelar cirurgia, libera reservas ativas de materiais NÃO utilizados sem gerar baixa no estoque (Seção 42 / Teste 14).
    let nextReservations = store.inventoryReservations ?? [];
    let nextSerials = store.inventorySerialItems ?? [];
    if (params.nextStatus === 'cancelada' && nextReservations.length > 0) {
      const freedSerialIds = new Set<EntityId>();
      nextReservations = nextReservations.map((r) => {
        if (r.surgicalCaseId === params.caseId && r.status === 'ativa') {
          if (r.serialItemId) freedSerialIds.add(r.serialItemId);
          return {
            ...r,
            status: 'liberada' as const,
            releasedAt: nowIso,
            releaseReason: 'Cancelamento do caso cirúrgico — reserva liberada sem gerar baixa no estoque.',
            updatedAt: nowIso,
          };
        }
        return r;
      });
      if (freedSerialIds.size > 0) {
        nextSerials = nextSerials.map((s) =>
          freedSerialIds.has(s.id) && s.status === 'reservado'
            ? { ...s, status: 'disponivel' as const, updatedAt: nowIso }
            : s
        );
      }
    }

    // NOTA OBRIGATÓRIA: marcar como "realizada" NUNCA cria lançamentos financeiros automáticos.
    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      surgicalCases: (store.surgicalCases ?? []).map((c) =>
        c.id === params.caseId ? updated : c
      ),
      inventoryReservations: nextReservations,
      inventorySerialItems: nextSerials,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  /**
   * Arquiva um caso cirúrgico preservando histórico.
   * Exclusão definitiva é proibida quando existirem registros cirúrgicos, materiais utilizados,
   * evoluções pós-operatórias ou intercorrências vinculadas (Seção 43).
   */
  async archiveSurgicalCase(
    caseId: EntityId,
    reason?: string
  ): Promise<RepositoryResult<SurgicalCase>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const existing = (store.surgicalCases ?? []).find((c) => c.id === caseId);
    if (!existing) return { ok: false, error: 'Caso cirúrgico não encontrado.' };

    const nowIso = new Date().toISOString();
    const updated: SurgicalCase = {
      ...existing,
      archived: true,
      archivedAt: nowIso,
      archivedReason: reason?.trim() || 'Arquivado administrativamente pelo usuário.',
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      surgicalCases: (store.surgicalCases ?? []).map((c) => (c.id === caseId ? updated : c)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async deleteSurgicalCaseIfAllowed(caseId: EntityId): Promise<RepositoryResult<void>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const existing = (store.surgicalCases ?? []).find((c) => c.id === caseId);
    if (!existing) return { ok: false, error: 'Caso cirúrgico não encontrado.' };

    const hasOperativeRecords = (store.surgicalOperativeRecords ?? []).some(
      (r) => r.surgicalCaseId === caseId
    );
    const hasUsedMaterials = (store.surgicalMaterialItems ?? []).some(
      (m) => m.surgicalCaseId === caseId && m.usageStage === 'utilizado'
    );
    const hasPostOpData =
      (store.postOpEvolutions ?? []).some((e) => e.surgicalCaseId === caseId) ||
      (store.postOpComplications ?? []).some((c) => c.surgicalCaseId === caseId);

    if (hasOperativeRecords || hasUsedMaterials || hasPostOpData || isPostSurgeryStatus(existing.status)) {
      return {
        ok: false,
        error:
          'Este caso cirúrgico possui registros clínicos, materiais utilizados ou histórico pós-operatório e não pode ser excluído definitivamente. Utilize a opção Arquivar para preservar a integridade clínica.',
      };
    }

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      surgicalCases: (store.surgicalCases ?? []).filter((c) => c.id !== caseId),
      surgicalMaterialItems: (store.surgicalMaterialItems ?? []).filter(
        (m) => m.surgicalCaseId !== caseId
      ),
      postOpFollowUpPlans: (store.postOpFollowUpPlans ?? []).filter(
        (p) => p.surgicalCaseId !== caseId
      ),
      postOpContacts: (store.postOpContacts ?? []).filter((c) => c.surgicalCaseId !== caseId),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true };
  },

  // ==========================================================================
  // 011-B — PLANEJAMENTO, EQUIPE E VÍNCULO COM AGENDA
  // ==========================================================================

  async updateSurgicalPlanning(
    caseId: EntityId,
    planning: SurgicalPlanningData
  ): Promise<RepositoryResult<SurgicalCase>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const existing = (store.surgicalCases ?? []).find((c) => c.id === caseId);
    if (!existing) return { ok: false, error: 'Caso cirúrgico não encontrado.' };

    const updated: SurgicalCase = {
      ...existing,
      planning: {
        ...planning,
        involvedTeeth: planning.involvedTeeth.map((t) => t.trim()).filter(Boolean),
      },
      updatedAt: new Date().toISOString(),
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      surgicalCases: (store.surgicalCases ?? []).map((c) => (c.id === caseId ? updated : c)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async saveSurgicalTeamMember(
    caseId: EntityId,
    member: Omit<SurgicalTeamMember, 'id'> & { id?: EntityId }
  ): Promise<RepositoryResult<SurgicalCase>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const existing = (store.surgicalCases ?? []).find((c) => c.id === caseId);
    if (!existing) return { ok: false, error: 'Caso cirúrgico não encontrado.' };

    if (!member.name.trim()) {
      return { ok: false, error: 'Informe o nome do participante da equipe cirúrgica.' };
    }
    if (
      member.estimatedFeeCents !== undefined &&
      (!isSafeMoneyCents(member.estimatedFeeCents) || member.estimatedFeeCents < 0)
    ) {
      return { ok: false, error: 'Honorário estimado inválido.' };
    }
    if (
      member.recordedFeeCents !== undefined &&
      (!isSafeMoneyCents(member.recordedFeeCents) || member.recordedFeeCents < 0)
    ) {
      return { ok: false, error: 'Honorário registrado inválido.' };
    }

    const entry: SurgicalTeamMember = {
      id: member.id || generateUuid(),
      role: member.role as SurgicalTeamRole,
      professionalId: member.isExternalContact ? undefined : member.professionalId || undefined,
      name: member.name.trim(),
      councilRegistration: member.councilRegistration?.trim() || undefined,
      contactInfo: member.contactInfo?.trim() || undefined,
      isExternalContact: member.isExternalContact,
      estimatedFeeCents: member.estimatedFeeCents,
      recordedFeeCents: member.recordedFeeCents,
      notes: member.notes?.trim() || undefined,
    };

    const nextTeam = member.id
      ? existing.team.map((m) => (m.id === member.id ? entry : m))
      : [...existing.team, entry];

    const updated: SurgicalCase = {
      ...existing,
      team: nextTeam,
      updatedAt: new Date().toISOString(),
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      surgicalCases: (store.surgicalCases ?? []).map((c) => (c.id === caseId ? updated : c)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async removeSurgicalTeamMember(
    caseId: EntityId,
    memberId: EntityId
  ): Promise<RepositoryResult<SurgicalCase>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const existing = (store.surgicalCases ?? []).find((c) => c.id === caseId);
    if (!existing) return { ok: false, error: 'Caso cirúrgico não encontrado.' };

    const updated: SurgicalCase = {
      ...existing,
      team: existing.team.filter((m) => m.id !== memberId),
      updatedAt: new Date().toISOString(),
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      surgicalCases: (store.surgicalCases ?? []).map((c) => (c.id === caseId ? updated : c)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async linkAppointmentToCase(
    caseId: EntityId,
    appointmentId: EntityId,
    promoteToScheduledIfEligible = true
  ): Promise<RepositoryResult<SurgicalCase>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const existing = (store.surgicalCases ?? []).find((c) => c.id === caseId);
    if (!existing) return { ok: false, error: 'Caso cirúrgico não encontrado.' };

    const appt = store.appointments.find((a) => a.id === appointmentId);
    if (!appt || appt.patientId !== existing.patientId) {
      return { ok: false, error: 'Agendamento incompatível com o paciente deste caso cirúrgico.' };
    }

    const nowIso = new Date().toISOString();
    const canUpdateDates = !isPostSurgeryStatus(existing.status);
    const shouldPromote =
      promoteToScheduledIfEligible &&
      (existing.status === 'em_planejamento' || existing.status === 'preparacao_pre_op');

    const updated: SurgicalCase = {
      ...existing,
      linkedAppointmentId: appt.id,
      plannedDate: canUpdateDates ? appt.date : existing.plannedDate,
      plannedStartTime: canUpdateDates ? appt.startTime : existing.plannedStartTime,
      status: shouldPromote ? 'programada' : existing.status,
      statusHistory: shouldPromote
        ? [
            ...existing.statusHistory,
            {
              id: generateUuid(),
              fromStatus: existing.status,
              toStatus: 'programada',
              changedAt: nowIso,
              note: `Agendamento vinculado (${appt.date} ${appt.startTime}).`,
            },
          ]
        : existing.statusHistory,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      surgicalCases: (store.surgicalCases ?? []).map((c) => (c.id === caseId ? updated : c)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  // ==========================================================================
  // 011-C — PREPARAÇÃO PRÉ-OPERATÓRIA (CHECKLIST, EXAMES, DOCUMENTOS, AVALIAÇÃO)
  // ==========================================================================

  async updateChecklistItem(params: {
    caseId: EntityId;
    itemId: EntityId;
    status: PreOpChecklistItemStatus;
    checkedByProfessionalId?: EntityId;
    checkedByName?: string;
    notApplicableJustification?: string;
    notes?: string;
  }): Promise<RepositoryResult<SurgicalCase>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const existing = (store.surgicalCases ?? []).find((c) => c.id === params.caseId);
    if (!existing) return { ok: false, error: 'Caso cirúrgico não encontrado.' };

    const check = validateChecklistItemUpdate({
      status: params.status,
      notApplicableJustification: params.notApplicableJustification,
    });
    if (!check.valid) return { ok: false, error: check.error };

    const nowIso = new Date().toISOString();
    const updated: SurgicalCase = {
      ...existing,
      preOpChecklist: existing.preOpChecklist.map((item) => {
        if (item.id !== params.itemId) return item;
        return {
          ...item,
          status: params.status,
          checkedByProfessionalId:
            params.status === 'pendente' ? undefined : params.checkedByProfessionalId,
          checkedByName: params.status === 'pendente' ? undefined : params.checkedByName,
          checkedAt: params.status === 'pendente' ? undefined : nowIso,
          notApplicableJustification:
            params.status === 'nao_aplicavel'
              ? params.notApplicableJustification?.trim()
              : undefined,
          notes: params.notes !== undefined ? params.notes.trim() || undefined : item.notes,
        };
      }),
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      surgicalCases: (store.surgicalCases ?? []).map((c) =>
        c.id === params.caseId ? updated : c
      ),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async addCustomChecklistItem(params: {
    caseId: EntityId;
    category: PreOpChecklistCategory;
    description: string;
  }): Promise<RepositoryResult<SurgicalCase>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const existing = (store.surgicalCases ?? []).find((c) => c.id === params.caseId);
    if (!existing) return { ok: false, error: 'Caso cirúrgico não encontrado.' };
    if (!params.description.trim()) {
      return { ok: false, error: 'Informe a descrição do item de checklist.' };
    }

    const newItem: PreOpChecklistItem = {
      id: generateUuid(),
      category: params.category,
      description: params.description.trim(),
      status: 'pendente',
      isCustom: true,
    };

    const updated: SurgicalCase = {
      ...existing,
      preOpChecklist: [...existing.preOpChecklist, newItem],
      updatedAt: new Date().toISOString(),
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      surgicalCases: (store.surgicalCases ?? []).map((c) =>
        c.id === params.caseId ? updated : c
      ),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async savePreOpExam(
    caseId: EntityId,
    exam: Omit<PreOpExamItem, 'id'> & { id?: EntityId }
  ): Promise<RepositoryResult<SurgicalCase>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const existing = (store.surgicalCases ?? []).find((c) => c.id === caseId);
    if (!existing) return { ok: false, error: 'Caso cirúrgico não encontrado.' };
    if (!exam.examName.trim()) {
      return { ok: false, error: 'Informe o nome do exame pré-operatório.' };
    }
    if (exam.requestedDate && !isValidCivilDate(exam.requestedDate)) {
      return { ok: false, error: 'Data de solicitação inválida.' };
    }
    if (exam.performedDate && !isValidCivilDate(exam.performedDate)) {
      return { ok: false, error: 'Data de realização inválida.' };
    }
    if (exam.linkedAttachmentId) {
      const att = (store.clinicalAttachments ?? []).find((a) => a.id === exam.linkedAttachmentId);
      if (!att || att.patientId !== existing.patientId) {
        return { ok: false, error: 'Anexo vinculado não pertence a este paciente.' };
      }
    }

    const nowIso = new Date().toISOString();
    const entry: PreOpExamItem = {
      id: exam.id || generateUuid(),
      examName: exam.examName.trim(),
      requestedDate: exam.requestedDate || undefined,
      performedDate: exam.performedDate || undefined,
      status: exam.status as PreOpExamStatus,
      observations: exam.observations?.trim() || undefined,
      linkedAttachmentId: exam.linkedAttachmentId || undefined,
      referenceLabel: exam.referenceLabel?.trim() || undefined,
      reviewedByProfessionalId:
        exam.status === 'avaliado' ? exam.reviewedByProfessionalId : undefined,
      reviewedByName: exam.status === 'avaliado' ? exam.reviewedByName : undefined,
      reviewedAt: exam.status === 'avaliado' ? exam.reviewedAt ?? nowIso : undefined,
    };

    const nextExams = exam.id
      ? existing.preOpExams.map((e) => (e.id === exam.id ? entry : e))
      : [...existing.preOpExams, entry];

    const updated: SurgicalCase = {
      ...existing,
      preOpExams: nextExams,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      surgicalCases: (store.surgicalCases ?? []).map((c) => (c.id === caseId ? updated : c)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async toggleLinkedDocument(
    caseId: EntityId,
    documentId: EntityId
  ): Promise<RepositoryResult<SurgicalCase>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const existing = (store.surgicalCases ?? []).find((c) => c.id === caseId);
    if (!existing) return { ok: false, error: 'Caso cirúrgico não encontrado.' };

    const doc = (store.clinicalDocuments ?? []).find((d) => d.id === documentId);
    if (!doc || doc.patientId !== existing.patientId) {
      return { ok: false, error: 'Documento clínico não pertence a este paciente.' };
    }

    const alreadyLinked = existing.linkedDocumentIds.includes(documentId);
    const nextIds = alreadyLinked
      ? existing.linkedDocumentIds.filter((id) => id !== documentId)
      : [...existing.linkedDocumentIds, documentId];

    const updated: SurgicalCase = {
      ...existing,
      linkedDocumentIds: nextIds,
      updatedAt: new Date().toISOString(),
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      surgicalCases: (store.surgicalCases ?? []).map((c) => (c.id === caseId ? updated : c)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async saveProfessionalPreOpAssessment(params: {
    caseId: EntityId;
    professionalId: EntityId;
    assessmentText: string;
  }): Promise<RepositoryResult<SurgicalCase>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const existing = (store.surgicalCases ?? []).find((c) => c.id === params.caseId);
    if (!existing) return { ok: false, error: 'Caso cirúrgico não encontrado.' };

    const nowIso = new Date().toISOString();
    const updated: SurgicalCase = {
      ...existing,
      professionalPreOpAssessment: params.assessmentText.trim() || undefined,
      professionalPreOpAssessmentById: params.assessmentText.trim()
        ? params.professionalId
        : undefined,
      professionalPreOpAssessmentAt: params.assessmentText.trim() ? nowIso : undefined,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      surgicalCases: (store.surgicalCases ?? []).map((c) =>
        c.id === params.caseId ? updated : c
      ),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  // ==========================================================================
  // 011-D — REGISTRO TRANSOPERATÓRIO (RASCUNHO, FINALIZADO IMUTÁVEL, RETIFICAÇÃO)
  // ==========================================================================

  async saveOperativeRecord(
    input: OperativeRecordDraftInput,
    existingRecordId?: EntityId
  ): Promise<RepositoryResult<SurgicalOperativeRecord>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const sCase = (store.surgicalCases ?? []).find((c) => c.id === input.surgicalCaseId);
    if (!sCase) return { ok: false, error: 'Caso cirúrgico não encontrado.' };

    const prof = store.professionals.find((p) => p.id === input.responsibleProfessionalId);
    if (!prof) return { ok: false, error: 'Profissional responsável não encontrado.' };

    const records = store.surgicalOperativeRecords ?? [];
    const existing = existingRecordId ? records.find((r) => r.id === existingRecordId) : undefined;

    if (existing && existing.status === 'finalizado') {
      return {
        ok: false,
        error:
          'Registros cirúrgicos finalizados não podem ser sobrescritos ou editados diretamente. Registre uma retificação vinculada para preservar o conteúdo original.',
      };
    }

    const validation = validateOperativeRecordDraft({
      startDateTimeIso: input.startDateTimeIso,
      endDateTimeIso: input.endDateTimeIso,
      proceduresPerformed: input.proceduresPerformed,
      surgicalDescription: input.surgicalDescription,
      finalize: input.finalize,
    });
    if (!validation.valid || validation.actualDurationMinutes === undefined) {
      return { ok: false, error: validation.error };
    }

    const nowIso = new Date().toISOString();
    const record: SurgicalOperativeRecord = {
      id: existing?.id ?? generateUuid(),
      organizationId: sCase.organizationId,
      clinicId: sCase.clinicId,
      surgicalCaseId: sCase.id,
      patientId: sCase.patientId,
      responsibleProfessionalId: prof.id,
      responsibleProfessionalNameSnapshot: prof.name,
      participatingTeamSnapshot: input.participatingTeamSnapshot.trim(),
      locationNameSnapshot: input.locationNameSnapshot.trim() || sCase.locationName,
      startDateTimeIso: input.startDateTimeIso.trim(),
      endDateTimeIso: input.endDateTimeIso.trim(),
      actualDurationMinutes: validation.actualDurationMinutes,
      proceduresPerformed: input.proceduresPerformed.trim(),
      anatomicalRegion: input.anatomicalRegion.trim(),
      anesthesiaTypeRecorded: input.anesthesiaTypeRecorded.trim(),
      surgicalDescription: input.surgicalDescription.trim(),
      intraoperativeFindings: input.intraoperativeFindings.trim(),
      materialsUsedSummary: input.materialsUsedSummary.trim(),
      complications: input.complications.trim(),
      conductAdopted: input.conductAdopted.trim(),
      endCondition: input.endCondition.trim(),
      postOpOrientations: input.postOpOrientations.trim(),
      notes: input.notes?.trim() || undefined,
      status: input.finalize ? 'finalizado' : 'rascunho',
      finalizedAt: input.finalize ? nowIso : undefined,
      finalizedByProfessionalId: input.finalize ? prof.id : undefined,
      amendments: existing?.amendments ?? [],
      createdAt: existing?.createdAt ?? nowIso,
      updatedAt: nowIso,
    };

    const nextRecords = existing
      ? records.map((r) => (r.id === existing.id ? record : r))
      : [...records, record];

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      surgicalOperativeRecords: nextRecords,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: record };
  },

  async deleteOperativeDraft(recordId: EntityId): Promise<RepositoryResult<void>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const existing = (store.surgicalOperativeRecords ?? []).find((r) => r.id === recordId);
    if (!existing) return { ok: false, error: 'Registro cirúrgico não encontrado.' };
    if (existing.status === 'finalizado') {
      return {
        ok: false,
        error: 'Registros cirúrgicos finalizados não podem ser excluídos pela interface.',
      };
    }

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      surgicalOperativeRecords: (store.surgicalOperativeRecords ?? []).filter(
        (r) => r.id !== recordId
      ),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true };
  },

  async addOperativeRecordAmendment(params: {
    recordId: EntityId;
    authorProfessionalId: EntityId;
    reason: string;
    content: string;
  }): Promise<RepositoryResult<SurgicalOperativeRecord>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const existing = (store.surgicalOperativeRecords ?? []).find((r) => r.id === params.recordId);
    if (!existing) return { ok: false, error: 'Registro cirúrgico não encontrado.' };
    if (existing.status !== 'finalizado') {
      return {
        ok: false,
        error: 'Retificações vinculadas aplicam-se apenas a registros cirúrgicos já finalizados.',
      };
    }

    const check = validateOperativeRecordAmendment({
      reason: params.reason,
      content: params.content,
    });
    if (!check.valid) return { ok: false, error: check.error };

    const prof = store.professionals.find((p) => p.id === params.authorProfessionalId);
    if (!prof) return { ok: false, error: 'Profissional autor não encontrado.' };

    const nowIso = new Date().toISOString();
    const amendment: SurgicalRecordAmendment = {
      id: generateUuid(),
      createdAt: nowIso,
      authorProfessionalId: prof.id,
      authorNameSnapshot: prof.name,
      reason: params.reason.trim(),
      content: params.content.trim(),
    };

    const updated: SurgicalOperativeRecord = {
      ...existing,
      amendments: [...existing.amendments, amendment],
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      surgicalOperativeRecords: (store.surgicalOperativeRecords ?? []).map((r) =>
        r.id === params.recordId ? updated : r
      ),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  // ==========================================================================
  // 011-E — RASTREABILIDADE DE IMPLANTES E BIOMATERIAIS + ODONTOGRAMA
  // ==========================================================================

  async saveSurgicalMaterial(
    input: SurgicalMaterialInput,
    existingId?: EntityId
  ): Promise<RepositoryResult<SurgicalMaterialItem>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const sCase = (store.surgicalCases ?? []).find((c) => c.id === input.surgicalCaseId);
    if (!sCase) return { ok: false, error: 'Caso cirúrgico não encontrado.' };

    const check = validateSurgicalMaterialInput({
      productName: input.productName,
      unit: input.unit,
      quantity: input.quantity,
      unitCostCents: input.unitCostCents,
      totalCostCents: input.totalCostCents,
      expirationDate: input.expirationDate,
      usageDate: input.usageDate,
    });
    if (!check.valid) return { ok: false, error: check.error };

    if (input.linkedAttachmentId) {
      const att = (store.clinicalAttachments ?? []).find((a) => a.id === input.linkedAttachmentId);
      if (!att || att.patientId !== sCase.patientId) {
        return { ok: false, error: 'Anexo vinculado não pertence a este paciente.' };
      }
    }

    const items = store.surgicalMaterialItems ?? [];
    const existing = existingId ? items.find((m) => m.id === existingId) : undefined;
    const nowIso = new Date().toISOString();

    const computedTotal =
      input.totalCostCents !== undefined
        ? input.totalCostCents
        : computeMaterialLineTotalCents(input.quantity, input.unitCostCents);

    const record: SurgicalMaterialItem = {
      id: existing?.id ?? generateUuid(),
      organizationId: sCase.organizationId,
      surgicalCaseId: sCase.id,
      patientId: sCase.patientId,
      category: input.category,
      usageStage: input.usageStage,
      productName: input.productName.trim(),
      manufacturer: input.manufacturer?.trim() || undefined,
      brandOrSystem: input.brandOrSystem?.trim() || undefined,
      model: input.model?.trim() || undefined,
      commercialReference: input.commercialReference?.trim() || undefined,
      lotNumber: input.lotNumber?.trim() || undefined,
      serialNumber: input.serialNumber?.trim() || undefined,
      udiCode: input.udiCode?.trim() || undefined,
      sanitaryRegistryUserReported: input.sanitaryRegistryUserReported?.trim() || undefined,
      diameter: input.diameter?.trim() || undefined,
      length: input.length?.trim() || undefined,
      anatomicalRegion: input.anatomicalRegion?.trim() || undefined,
      toothFdi: input.toothFdi?.trim() || undefined,
      expirationDate: input.expirationDate || undefined,
      usageDate: input.usageDate || undefined,
      unit: input.unit.trim(),
      quantity: input.quantity,
      unitCostCents: input.unitCostCents,
      totalCostCents: computedTotal,
      paidDirectlyByPatientToThirdParty: Boolean(input.paidDirectlyByPatientToThirdParty),
      responsibleProfessionalId:
        input.responsibleProfessionalId ?? sCase.responsibleProfessionalId,
      linkedAttachmentId: input.linkedAttachmentId || undefined,
      linkedOdontogramRecordId: existing?.linkedOdontogramRecordId,
      pricingMaterialId: input.pricingMaterialId || undefined,
      inventoryProductId: input.inventoryProductId || existing?.inventoryProductId,
      inventoryVariantId: input.inventoryVariantId || existing?.inventoryVariantId,
      inventoryLotId: input.inventoryLotId || existing?.inventoryLotId,
      inventorySerialId: input.inventorySerialId || existing?.inventorySerialId,
      inventoryLocationId: input.inventoryLocationId || existing?.inventoryLocationId,
      inventoryMovementId: existing?.inventoryMovementId,
      inventoryReservationId: existing?.inventoryReservationId,
      isExternalThirdPartyMaterial:
        input.isExternalThirdPartyMaterial ??
        existing?.isExternalThirdPartyMaterial ??
        Boolean(input.paidDirectlyByPatientToThirdParty),
      inventoryPendingReconciliation:
        input.inventoryPendingReconciliation ?? existing?.inventoryPendingReconciliation,
      inventoryPendingReason: input.inventoryPendingReason ?? existing?.inventoryPendingReason,
      notes: input.notes?.trim() || undefined,
      createdAt: existing?.createdAt ?? nowIso,
      updatedAt: nowIso,
    };

    const nextItems = existing
      ? items.map((m) => (m.id === existing.id ? record : m))
      : [...items, record];

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      surgicalMaterialItems: nextItems,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: record };
  },

  async removeSurgicalMaterial(materialId: EntityId): Promise<RepositoryResult<void>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const existing = (store.surgicalMaterialItems ?? []).find((m) => m.id === materialId);
    if (!existing) return { ok: false, error: 'Material cirúrgico não encontrado.' };

    if (existing.linkedOdontogramRecordId) {
      return {
        ok: false,
        error:
          'Este implante já possui registro vinculado no Odontograma. Altere seu estágio ou mantenha o histórico de rastreabilidade intacto.',
      };
    }

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      surgicalMaterialItems: (store.surgicalMaterialItems ?? []).filter(
        (m) => m.id !== materialId
      ),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true };
  },

  /**
   * Cria um novo registro no Odontograma para um implante efetivamente utilizado,
   * mediante confirmação explícita do usuário, preservando integralmente todos os
   * registros anteriores do dente no Odontograma.
   */
  async registerImplantInOdontogram(params: {
    materialId: EntityId;
    professionalId: EntityId;
    explicitUserConfirmed: boolean;
  }): Promise<RepositoryResult<{ material: SurgicalMaterialItem; odontogramRecord: OdontogramRecord }>> {
    if (!params.explicitUserConfirmed) {
      return {
        ok: false,
        error: 'É necessária confirmação explícita para registrar o implante no Odontograma.',
      };
    }

    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const item = (store.surgicalMaterialItems ?? []).find((m) => m.id === params.materialId);
    if (!item) return { ok: false, error: 'Item de rastreabilidade não encontrado.' };
    if (item.category !== 'implante_dentario' || item.usageStage !== 'utilizado') {
      return {
        ok: false,
        error:
          'Apenas implantes dentários marcados como "Utilizado efetivamente" podem ser vinculados ao Odontograma.',
      };
    }
    if (!item.toothFdi || !/^[1-8][1-8]$/.test(item.toothFdi.trim())) {
      return {
        ok: false,
        error: 'Informe um número dentário FDI válido (ex.: 11, 26, 36) no implante antes de vinculá-lo ao Odontograma.',
      };
    }
    if (item.linkedOdontogramRecordId) {
      return {
        ok: false,
        error: 'Este implante já foi registrado no Odontograma deste paciente.',
      };
    }

    const sCase = (store.surgicalCases ?? []).find((c) => c.id === item.surgicalCaseId);
    if (!sCase) return { ok: false, error: 'Caso cirúrgico vinculado não encontrado.' };

    const nowIso = new Date().toISOString();
    const recordedDate = item.usageDate || sCase.plannedDate || nowIso.slice(0, 10);
    const odoRecord: OdontogramRecord = {
      id: generateUuid(),
      organizationId: sCase.organizationId,
      clinicId: sCase.clinicId ?? store.selectedClinicId,
      patientId: sCase.patientId,
      dentitionMode: 'permanent',
      teeth: [item.toothFdi.trim()],
      surfaces: ['whole'],
      kind: 'implante',
      category: 'procedimento_realizado',
      description: buildOdontogramDescriptionForImplant(item),
      professionalId: params.professionalId,
      recordedAt: `${recordedDate}T12:00`,
      status: 'finalized',
      finalizedAt: nowIso,
      appointmentId: sCase.linkedAppointmentId,
      treatmentPlanId: sCase.treatmentPlanId,
      treatmentStageId: sCase.treatmentStageId,
      procedureId: sCase.primaryProcedureId,
      surgicalCaseId: sCase.id,
      procedureNameSnapshot: sCase.primaryProcedureNameSnapshot,
      isRectification: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const updatedMaterial: SurgicalMaterialItem = {
      ...item,
      linkedOdontogramRecordId: odoRecord.id,
      updatedAt: nowIso,
    };

    // Preserva integralmente os registros anteriores no odontogramRecords (append-only)
    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      odontogramRecords: [...(store.odontogramRecords ?? []), odoRecord],
      surgicalMaterialItems: (store.surgicalMaterialItems ?? []).map((m) =>
        m.id === item.id ? updatedMaterial : m
      ),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };

    return { ok: true, data: { material: updatedMaterial, odontogramRecord: odoRecord } };
  },

  // ==========================================================================
  // 011-F — ACOMPANHAMENTO PÓS-OPERATÓRIO, EVOLUÇÕES, INTERCORRÊNCIAS, CONTATOS
  // ==========================================================================

  async saveFollowUpPlan(params: {
    surgicalCaseId: EntityId;
    responsibleProfessionalId: EntityId;
    procedureDate?: string;
    orientationsRecorded: string;
    notes?: string;
    applyTemplateOffsets?: boolean;
  }): Promise<RepositoryResult<PostOpFollowUpPlan>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const sCase = (store.surgicalCases ?? []).find((c) => c.id === params.surgicalCaseId);
    if (!sCase) return { ok: false, error: 'Caso cirúrgico não encontrado.' };

    if (params.procedureDate && !isValidCivilDate(params.procedureDate)) {
      return { ok: false, error: 'Data do procedimento inválida.' };
    }

    const plans = store.postOpFollowUpPlans ?? [];
    const existing = plans.find((p) => p.surgicalCaseId === sCase.id);
    const nowIso = new Date().toISOString();

    let scheduledReturns: PostOpScheduledReturn[] = existing?.scheduledReturns ?? [];
    if (!existing && params.applyTemplateOffsets && sCase.protocolTemplateId) {
      const tpl = (store.surgicalProtocolTemplates ?? []).find(
        (t) => t.id === sCase.protocolTemplateId
      );
      const baseDate = params.procedureDate || sCase.plannedDate || nowIso.slice(0, 10);
      if (tpl && tpl.followUpDayOffsets.length > 0 && isValidCivilDate(baseDate)) {
        scheduledReturns = tpl.followUpDayOffsets.map((off) => ({
          id: generateUuid(),
          plannedDate: addDaysToIsoDate(baseDate, off.dayOffset),
          followUpType: off.label,
          professionalId: params.responsibleProfessionalId,
          status: 'programado',
        }));
      }
    }

    const plan: PostOpFollowUpPlan = existing
      ? {
          ...existing,
          responsibleProfessionalId: params.responsibleProfessionalId,
          procedureDate: params.procedureDate || existing.procedureDate,
          orientationsRecorded: params.orientationsRecorded.trim(),
          notes: params.notes?.trim() || undefined,
          updatedAt: nowIso,
        }
      : {
          id: generateUuid(),
          organizationId: sCase.organizationId,
          surgicalCaseId: sCase.id,
          patientId: sCase.patientId,
          responsibleProfessionalId: params.responsibleProfessionalId,
          procedureDate: params.procedureDate || sCase.plannedDate,
          orientationsRecorded: params.orientationsRecorded.trim(),
          notes: params.notes?.trim() || undefined,
          status: 'ativo',
          scheduledReturns,
          createdAt: nowIso,
          updatedAt: nowIso,
        };

    const nextPlans = existing
      ? plans.map((p) => (p.id === existing.id ? plan : p))
      : [...plans, plan];

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      postOpFollowUpPlans: nextPlans,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: plan };
  },

  async saveScheduledReturn(
    planId: EntityId,
    ret: Omit<PostOpScheduledReturn, 'id'> & { id?: EntityId }
  ): Promise<RepositoryResult<PostOpFollowUpPlan>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const existing = (store.postOpFollowUpPlans ?? []).find((p) => p.id === planId);
    if (!existing) return { ok: false, error: 'Plano de acompanhamento não encontrado.' };

    if (!isValidCivilDate(ret.plannedDate)) {
      return { ok: false, error: 'Data prevista do retorno inválida.' };
    }
    if (ret.actualDate && !isValidCivilDate(ret.actualDate)) {
      return { ok: false, error: 'Data efetiva do retorno inválida.' };
    }
    if (!ret.followUpType.trim()) {
      return { ok: false, error: 'Informe o tipo/marco do retorno pós-operatório.' };
    }
    if (ret.linkedAppointmentId) {
      const appt = store.appointments.find((a) => a.id === ret.linkedAppointmentId);
      if (!appt || appt.patientId !== existing.patientId) {
        return { ok: false, error: 'Agendamento vinculado ao retorno não pertence a este paciente.' };
      }
    }

    const entry: PostOpScheduledReturn = {
      id: ret.id || generateUuid(),
      plannedDate: ret.plannedDate,
      actualDate: ret.actualDate || undefined,
      followUpType: ret.followUpType.trim(),
      professionalId: ret.professionalId,
      status: ret.status as PostOpReturnStatus,
      linkedAppointmentId: ret.linkedAppointmentId || undefined,
      linkedEvolutionId: ret.linkedEvolutionId || undefined,
      notes: ret.notes?.trim() || undefined,
    };

    const updated: PostOpFollowUpPlan = {
      ...existing,
      scheduledReturns: ret.id
        ? existing.scheduledReturns.map((r) => (r.id === ret.id ? entry : r))
        : [...existing.scheduledReturns, entry],
      updatedAt: new Date().toISOString(),
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      postOpFollowUpPlans: (store.postOpFollowUpPlans ?? []).map((p) =>
        p.id === planId ? updated : p
      ),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async addPostOpEvolution(
    input: PostOpEvolutionInput
  ): Promise<RepositoryResult<PostOpEvolutionEntry>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const plan = (store.postOpFollowUpPlans ?? []).find((p) => p.id === input.followUpPlanId);
    if (!plan || plan.surgicalCaseId !== input.surgicalCaseId) {
      return { ok: false, error: 'Plano de acompanhamento pós-operatório incompatível.' };
    }
    const prof = store.professionals.find((p) => p.id === input.professionalId);
    if (!prof) return { ok: false, error: 'Profissional não encontrado.' };

    // Valida data/hora e escala de dor (preservando null quando não informada)
    const dtCheck = calculateActualSurgeryDurationMinutes(
      input.recordedAt,
      `${input.recordedAt.slice(0, 10)}T23:59`
    );
    if (!isValidCivilDate(input.recordedAt.slice(0, 10)) && !dtCheck.valid) {
      return { ok: false, error: 'Data/horário da evolução pós-operatória inválido.' };
    }
    if (
      input.painScale0To10 !== null &&
      input.painScale0To10 !== undefined &&
      (!Number.isInteger(input.painScale0To10) ||
        input.painScale0To10 < 0 ||
        input.painScale0To10 > 10)
    ) {
      return { ok: false, error: 'A escala de dor deve ser um número inteiro de 0 a 10 ou vazia.' };
    }
    if (input.nextEvaluationDate && !isValidCivilDate(input.nextEvaluationDate)) {
      return { ok: false, error: 'Data da próxima avaliação inválida.' };
    }

    const nowIso = new Date().toISOString();
    const entry: PostOpEvolutionEntry = {
      id: generateUuid(),
      organizationId: plan.organizationId,
      surgicalCaseId: plan.surgicalCaseId,
      followUpPlanId: plan.id,
      patientId: plan.patientId,
      recordedAt: input.recordedAt.trim(),
      professionalId: prof.id,
      professionalNameSnapshot: prof.name,
      sourceOfInfo: input.sourceOfInfo,
      complaints: input.complaints.trim(),
      painScale0To10:
        input.painScale0To10 === undefined ? null : input.painScale0To10,
      edema: input.edema,
      bleeding: input.bleeding,
      sensoryAlteration: input.sensoryAlteration,
      woundCondition: input.woundCondition.trim(),
      hygiene: input.hygiene.trim(),
      diet: input.diet.trim(),
      adherenceToOrientations: input.adherenceToOrientations.trim(),
      reportedMedications: input.reportedMedications.trim(),
      clinicalFindings: input.clinicalFindings.trim(),
      professionalConduct: input.professionalConduct.trim(),
      orientations: input.orientations.trim(),
      nextEvaluationDate: input.nextEvaluationDate || undefined,
      customFields: (input.customFields ?? []).filter((f) => f.label.trim()),
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      postOpEvolutions: [...(store.postOpEvolutions ?? []), entry],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: entry };
  },

  async savePostOpComplication(
    input: {
      id?: EntityId;
      surgicalCaseId: EntityId;
      recordedDate: string;
      description: string;
      findingOrigin: 'relato_paciente' | 'achado_profissional';
      userCategory: string;
      manualPriority: PostOpComplicationPriority;
      conductRecorded: string;
      responsibleProfessionalId: EntityId;
      status: PostOpComplicationStatus;
      reassessmentDate?: string;
      notes?: string;
    }
  ): Promise<RepositoryResult<PostOpComplication>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const sCase = (store.surgicalCases ?? []).find((c) => c.id === input.surgicalCaseId);
    if (!sCase) return { ok: false, error: 'Caso cirúrgico não encontrado.' };
    if (!isValidCivilDate(input.recordedDate)) {
      return { ok: false, error: 'Data de registro da intercorrência inválida.' };
    }
    if (input.reassessmentDate && !isValidCivilDate(input.reassessmentDate)) {
      return { ok: false, error: 'Data de reavaliação inválida.' };
    }
    if (!input.description.trim()) {
      return { ok: false, error: 'Descreva a intercorrência registrada.' };
    }

    const list = store.postOpComplications ?? [];
    const existing = input.id ? list.find((c) => c.id === input.id) : undefined;
    const nowIso = new Date().toISOString();

    const record: PostOpComplication = {
      id: existing?.id ?? generateUuid(),
      organizationId: sCase.organizationId,
      surgicalCaseId: sCase.id,
      patientId: sCase.patientId,
      recordedDate: input.recordedDate,
      description: input.description.trim(),
      findingOrigin: input.findingOrigin,
      userCategory: input.userCategory.trim() || 'Geral',
      manualPriority: input.manualPriority,
      conductRecorded: input.conductRecorded.trim(),
      responsibleProfessionalId: input.responsibleProfessionalId,
      status: input.status,
      reassessmentDate: input.reassessmentDate || undefined,
      notes: input.notes?.trim() || undefined,
      createdAt: existing?.createdAt ?? nowIso,
      updatedAt: nowIso,
    };

    const nextList = existing
      ? list.map((c) => (c.id === existing.id ? record : c))
      : [...list, record];

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      postOpComplications: nextList,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: record };
  },

  async addPostOpContactLog(input: {
    surgicalCaseId: EntityId;
    contactDate: string;
    channel: PostOpContactChannel;
    responsibleProfessionalId: EntityId;
    summary: string;
  }): Promise<RepositoryResult<PostOpContactLog>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const sCase = (store.surgicalCases ?? []).find((c) => c.id === input.surgicalCaseId);
    if (!sCase) return { ok: false, error: 'Caso cirúrgico não encontrado.' };
    if (!isValidCivilDate(input.contactDate)) {
      return { ok: false, error: 'Data do contato inválida.' };
    }
    if (!input.summary.trim()) {
      return { ok: false, error: 'Informe o resumo do contato manual registrado.' };
    }

    const nowIso = new Date().toISOString();
    const log: PostOpContactLog = {
      id: generateUuid(),
      organizationId: sCase.organizationId,
      surgicalCaseId: sCase.id,
      patientId: sCase.patientId,
      contactDate: input.contactDate,
      channel: input.channel,
      responsibleProfessionalId: input.responsibleProfessionalId,
      summary: input.summary.trim(),
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      postOpContacts: [...(store.postOpContacts ?? []), log],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: log };
  },

  async closeFollowUpPlan(params: {
    planId: EntityId;
    professionalId: EntityId;
    closureNotes: string;
    alsoCloseSurgicalCase?: boolean;
  }): Promise<RepositoryResult<PostOpFollowUpPlan>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const existing = (store.postOpFollowUpPlans ?? []).find((p) => p.id === params.planId);
    if (!existing) return { ok: false, error: 'Plano de acompanhamento não encontrado.' };

    const nowIso = new Date().toISOString();
    const updatedPlan: PostOpFollowUpPlan = {
      ...existing,
      status: 'encerrado',
      closedAt: nowIso,
      closedByProfessionalId: params.professionalId,
      closureNotes: params.closureNotes.trim() || undefined,
      updatedAt: nowIso,
    };

    let nextCases = store.surgicalCases ?? [];
    if (params.alsoCloseSurgicalCase) {
      const prof = store.professionals.find((p) => p.id === params.professionalId);
      nextCases = nextCases.map((c) => {
        if (c.id !== existing.surgicalCaseId) return c;
        return {
          ...c,
          status: 'encerrada' as const,
          closedAt: nowIso,
          closedByProfessionalId: params.professionalId,
          closureSummary: params.closureNotes.trim() || c.closureSummary,
          statusHistory: [
            ...c.statusHistory,
            {
              id: generateUuid(),
              fromStatus: c.status,
              toStatus: 'encerrada' as const,
              changedAt: nowIso,
              changedByProfessionalId: params.professionalId,
              changedByName: prof?.name,
              note: params.closureNotes.trim() || 'Encerramento explícito confirmado.',
            },
          ],
          updatedAt: nowIso,
        };
      });
    }

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      postOpFollowUpPlans: (store.postOpFollowUpPlans ?? []).map((p) =>
        p.id === params.planId ? updatedPlan : p
      ),
      surgicalCases: nextCases,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updatedPlan };
  },

  // ==========================================================================
  // 011-G — MODELOS E PROTOCOLOS ESTRUTURAIS (VERSIONAMENTO IMUTÁVEL)
  // ==========================================================================

  async createProtocolTemplate(
    input: SurgicalProtocolTemplateInput
  ): Promise<RepositoryResult<SurgicalProtocolTemplate>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    if (!input.name.trim()) {
      return { ok: false, error: 'Informe o nome do modelo estrutural.' };
    }
    if (!input.specialty.trim()) {
      return { ok: false, error: 'Informe a especialidade do modelo.' };
    }

    const nowIso = new Date().toISOString();
    const created: SurgicalProtocolTemplate = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      name: input.name.trim(),
      specialty: input.specialty.trim(),
      relatedProcedureId: input.relatedProcedureId || undefined,
      versionNumber: 1,
      isCurrentVersion: true,
      active: true,
      defaultLocationType: input.defaultLocationType,
      defaultEstimatedDurationMinutes: input.defaultEstimatedDurationMinutes,
      planningPrompts: input.planningPrompts.map((s) => s.trim()).filter(Boolean),
      checklistTemplateItems: input.checklistTemplateItems.filter((c) => c.description.trim()),
      suggestedDocumentTitles: input.suggestedDocumentTitles.map((s) => s.trim()).filter(Boolean),
      plannedMaterialsBlueprint: input.plannedMaterialsBlueprint.filter(
        (m) => m.productName.trim() && m.quantity > 0
      ),
      operativeRecordSectionPrompts: input.operativeRecordSectionPrompts
        .map((s) => s.trim())
        .filter(Boolean),
      followUpDayOffsets: input.followUpDayOffsets.filter(
        (f) => Number.isFinite(f.dayOffset) && f.dayOffset >= 0 && f.label.trim()
      ),
      notes: input.notes?.trim() || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      surgicalProtocolTemplates: [...(store.surgicalProtocolTemplates ?? []), created],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: created };
  },

  /**
   * Edita criando uma NOVA versão (v+1), preservando a versão anterior intacta para casos já criados.
   */
  async createNewProtocolTemplateVersion(
    baseTemplateId: EntityId,
    input: SurgicalProtocolTemplateInput
  ): Promise<RepositoryResult<SurgicalProtocolTemplate>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const existing = (store.surgicalProtocolTemplates ?? []).find(
      (t) => t.id === baseTemplateId
    );
    if (!existing) return { ok: false, error: 'Modelo cirúrgico original não encontrado.' };
    if (!input.name.trim()) return { ok: false, error: 'Informe o nome do modelo.' };

    const nowIso = new Date().toISOString();
    const newVersion: SurgicalProtocolTemplate = {
      id: generateUuid(),
      organizationId: existing.organizationId,
      name: input.name.trim(),
      specialty: input.specialty.trim() || existing.specialty,
      relatedProcedureId: input.relatedProcedureId || undefined,
      versionNumber: existing.versionNumber + 1,
      previousVersionId: existing.id,
      isCurrentVersion: true,
      active: true,
      defaultLocationType: input.defaultLocationType,
      defaultEstimatedDurationMinutes: input.defaultEstimatedDurationMinutes,
      planningPrompts: input.planningPrompts.map((s) => s.trim()).filter(Boolean),
      checklistTemplateItems: input.checklistTemplateItems.filter((c) => c.description.trim()),
      suggestedDocumentTitles: input.suggestedDocumentTitles.map((s) => s.trim()).filter(Boolean),
      plannedMaterialsBlueprint: input.plannedMaterialsBlueprint.filter(
        (m) => m.productName.trim() && m.quantity > 0
      ),
      operativeRecordSectionPrompts: input.operativeRecordSectionPrompts
        .map((s) => s.trim())
        .filter(Boolean),
      followUpDayOffsets: input.followUpDayOffsets.filter(
        (f) => Number.isFinite(f.dayOffset) && f.dayOffset >= 0 && f.label.trim()
      ),
      notes: input.notes?.trim() || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const nextTemplates = [
      ...(store.surgicalProtocolTemplates ?? []).map((t) =>
        t.id === existing.id ? { ...t, isCurrentVersion: false, updatedAt: nowIso } : t
      ),
      newVersion,
    ];

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      surgicalProtocolTemplates: nextTemplates,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: newVersion };
  },

  async setProtocolTemplateActive(
    templateId: EntityId,
    active: boolean
  ): Promise<RepositoryResult<SurgicalProtocolTemplate>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const existing = (store.surgicalProtocolTemplates ?? []).find((t) => t.id === templateId);
    if (!existing) return { ok: false, error: 'Modelo estrutural não encontrado.' };

    const updated: SurgicalProtocolTemplate = {
      ...existing,
      active,
      updatedAt: new Date().toISOString(),
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      surgicalProtocolTemplates: (store.surgicalProtocolTemplates ?? []).map((t) =>
        t.id === templateId ? updated : t
      ),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async deleteProtocolTemplateIfUnused(templateId: EntityId): Promise<RepositoryResult<void>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const isUsedInCases = (store.surgicalCases ?? []).some(
      (c) => c.protocolTemplateId === templateId
    );
    const hasChildVersion = (store.surgicalProtocolTemplates ?? []).some(
      (t) => t.previousVersionId === templateId
    );

    if (isUsedInCases || hasChildVersion) {
      return {
        ok: false,
        error:
          'Este modelo estrutural já foi utilizado em casos cirúrgicos ou possui versões derivadas e não pode ser excluído. Utilize a opção Inativar.',
      };
    }

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      surgicalProtocolTemplates: (store.surgicalProtocolTemplates ?? []).filter(
        (t) => t.id !== templateId
      ),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true };
  },

  // ==========================================================================
  // 011-H — CUSTOS EXTRAS DO CASO CIRÚRGICO
  // ==========================================================================

  async saveSurgicalExtraCost(
    caseId: EntityId,
    cost: Omit<SurgicalCaseExtraCost, 'id'> & { id?: EntityId }
  ): Promise<RepositoryResult<SurgicalCase>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const existing = (store.surgicalCases ?? []).find((c) => c.id === caseId);
    if (!existing) return { ok: false, error: 'Caso cirúrgico não encontrado.' };

    if (!cost.description.trim()) {
      return { ok: false, error: 'Informe a descrição do custo cirúrgico.' };
    }
    if (!isSafeMoneyCents(cost.estimatedCents) || cost.estimatedCents < 0) {
      return { ok: false, error: 'Valor estimado inválido.' };
    }
    if (
      cost.recordedCents !== undefined &&
      (!isSafeMoneyCents(cost.recordedCents) || cost.recordedCents < 0)
    ) {
      return { ok: false, error: 'Valor registrado inválido.' };
    }
    if (cost.linkedPayableId) {
      const payable = (store.payableTitles ?? []).find((p) => p.id === cost.linkedPayableId);
      if (!payable) {
        return { ok: false, error: 'Título em Contas a Pagar vinculado não encontrado.' };
      }
    }

    const entry: SurgicalCaseExtraCost = {
      id: cost.id || generateUuid(),
      category: cost.category,
      description: cost.description.trim(),
      estimatedCents: cost.estimatedCents,
      recordedCents: cost.recordedCents,
      paidDirectlyByPatientToThirdParty: Boolean(cost.paidDirectlyByPatientToThirdParty),
      linkedPayableId: cost.linkedPayableId || undefined,
      notes: cost.notes?.trim() || undefined,
    };

    const nextCosts = cost.id
      ? existing.extraCosts.map((c) => (c.id === cost.id ? entry : c))
      : [...existing.extraCosts, entry];

    const updated: SurgicalCase = {
      ...existing,
      extraCosts: nextCosts,
      updatedAt: new Date().toISOString(),
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      surgicalCases: (store.surgicalCases ?? []).map((c) => (c.id === caseId ? updated : c)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async removeSurgicalExtraCost(
    caseId: EntityId,
    costId: EntityId
  ): Promise<RepositoryResult<SurgicalCase>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const existing = (store.surgicalCases ?? []).find((c) => c.id === caseId);
    if (!existing) return { ok: false, error: 'Caso cirúrgico não encontrado.' };

    const updated: SurgicalCase = {
      ...existing,
      extraCosts: existing.extraCosts.filter((c) => c.id !== costId),
      updatedAt: new Date().toISOString(),
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      surgicalCases: (store.surgicalCases ?? []).map((c) => (c.id === caseId ? updated : c)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },
};
