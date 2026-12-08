import type { PermissionCode } from '@/shared/authContracts';
import {
  ProcedureCatalogItemInput,
  isProcedureReferenced,
  validateProcedureInput,
} from '@/src/domain/procedureRules';
import {
  TreatmentPlanInput,
  normalizeTreatmentAlternatives,
  validateTreatmentPlanInput,
} from '@/src/domain/treatmentPlanRules';
import { isValidEntityId } from '@/src/domain/validation/centralValidationRules';
import { getIncompatibleCrossModuleWriteError } from '@/src/lib/persistenceMode';
import { generateUuid } from '@/src/lib/uuid';
import { clinicStoreRepository } from '@/src/repositories/persistenceAdapter';
import {
  EntityId,
  ProcedureCatalogItem,
  RepositoryResult,
  StorageSchemaV1,
  TreatmentPlan,
  TreatmentPlanStage,
  TreatmentPlanStatus,
} from '@/src/types/models';

export interface TreatmentServiceWriteOptions {
  effectivePermissions?: readonly PermissionCode[];
}

function validateActiveScope(store: StorageSchemaV1): string | null {
  const orgId = store.selectedOrganizationId;
  const clinicId = store.selectedClinicId;
  if (!isValidEntityId(orgId) || !isValidEntityId(clinicId)) {
    return 'Contexto ativo de organização ou clínica inválido.';
  }
  const activeOrg = store.organizations.find((o) => o.id === orgId);
  if (!activeOrg) {
    return 'Organização ativa não encontrada no contexto autorizado.';
  }
  const activeClinic = store.clinics.find(
    (c) => c.id === clinicId && c.organizationId === activeOrg.id
  );
  if (!activeClinic) {
    return 'Clínica ativa não encontrada ou incompatível com a organização selecionada.';
  }
  return null;
}

function checkPermission(
  options: TreatmentServiceWriteOptions | undefined,
  required: PermissionCode,
  actionLabel: string
): string | null {
  if (!options?.effectivePermissions) return null;
  if (!options.effectivePermissions.includes(required)) {
    return `Permissão insuficiente (${required}) para ${actionLabel}.`;
  }
  return null;
}

function validateTreatmentPlanRelations(
  store: StorageSchemaV1,
  input: TreatmentPlanInput
): string | null {
  const scopeError = validateActiveScope(store);
  if (scopeError) return scopeError;

  const orgId = store.selectedOrganizationId;
  const clinicId = store.selectedClinicId;

  const patient = store.patients.find((p) => p.id === input.patientId);
  if (!patient) {
    return 'Paciente não encontrado para o plano de tratamento.';
  }
  if (patient.organizationId !== orgId || patient.clinicId !== clinicId) {
    return 'Acesso negado: o paciente não pertence à organização/clínica ativa.';
  }

  const responsibleProf = store.professionals.find(
    (p) => p.id === input.responsibleProfessionalId
  );
  if (!responsibleProf) {
    return 'Profissional responsável não encontrado.';
  }
  if (responsibleProf.organizationId !== orgId || responsibleProf.clinicId !== clinicId) {
    return 'Acesso negado: o profissional responsável não pertence à organização/clínica ativa.';
  }

  for (let i = 0; i < input.stages.length; i += 1) {
    const st = input.stages[i];
    if (st.professionalId) {
      if (!isValidEntityId(st.professionalId)) {
        return `Identificador do profissional inválido na etapa #${i + 1}.`;
      }
      const stageProf = store.professionals.find((p) => p.id === st.professionalId);
      if (!stageProf) {
        return `Profissional da etapa #${i + 1} não encontrado.`;
      }
      if (stageProf.organizationId !== orgId || stageProf.clinicId !== clinicId) {
        return `Acesso negado: o profissional da etapa #${i + 1} não pertence à organização/clínica ativa.`;
      }
    }

    if (st.procedureId) {
      if (!isValidEntityId(st.procedureId)) {
        return `Identificador de procedimento inválido na etapa #${i + 1}.`;
      }
      const proc = (store.procedures ?? []).find((p) => p.id === st.procedureId);
      if (!proc) {
        return `Procedimento da etapa #${i + 1} não encontrado no catálogo.`;
      }
      if (proc.organizationId !== orgId || proc.clinicId !== clinicId) {
        return `Acesso negado: o procedimento da etapa #${i + 1} não pertence à organização/clínica ativa.`;
      }
    }

    if (st.linkedAppointmentId) {
      if (!isValidEntityId(st.linkedAppointmentId)) {
        return `Identificador de agendamento inválido na etapa #${i + 1}.`;
      }
      const appt = store.appointments.find((a) => a.id === st.linkedAppointmentId);
      if (!appt) {
        return `Agendamento vinculado à etapa #${i + 1} não encontrado.`;
      }
      if (appt.organizationId !== orgId || appt.clinicId !== clinicId) {
        return `Acesso negado: o agendamento da etapa #${i + 1} não pertence à organização/clínica ativa.`;
      }
      if (appt.patientId !== input.patientId) {
        return `Vínculo incompatível: o agendamento da etapa #${i + 1} pertence a outro paciente.`;
      }
    }

    if (st.sourceOdontogramRecordId) {
      if (!isValidEntityId(st.sourceOdontogramRecordId)) {
        return `Identificador do registro do odontograma inválido na etapa #${i + 1}.`;
      }
      const odoRec = (store.odontogramRecords ?? []).find(
        (r) => r.id === st.sourceOdontogramRecordId
      );
      if (!odoRec) {
        return `Registro do odontograma vinculado à etapa #${i + 1} não encontrado.`;
      }
      if (odoRec.organizationId !== orgId || odoRec.clinicId !== clinicId) {
        return `Acesso negado: o registro do odontograma da etapa #${i + 1} não pertence à organização/clínica ativa.`;
      }
      if (odoRec.patientId !== input.patientId) {
        return `Vínculo incompatível: o registro do odontograma da etapa #${i + 1} pertence a outro paciente.`;
      }
      if (odoRec.status !== 'finalized') {
        return `A etapa #${i + 1} só pode ser vinculada a um achado do odontograma confirmado (finalizado) pelo profissional.`;
      }
    }
  }

  return null;
}

export const treatmentService = {
  async createProcedure(
    input: ProcedureCatalogItemInput
  ): Promise<RepositoryResult<ProcedureCatalogItem>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const scopeError = validateActiveScope(store);
    if (scopeError) {
      return { ok: false, error: scopeError };
    }
    const errors = validateProcedureInput(
      input,
      store.procedures ?? [],
      undefined,
      store.selectedOrganizationId,
      store.selectedClinicId
    );
    const firstError = Object.values(errors)[0];
    if (firstError) {
      return { ok: false, error: firstError };
    }

    const now = new Date().toISOString();
    const item: ProcedureCatalogItem = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      code: input.code?.trim() || undefined,
      name: input.name.trim(),
      category: input.category.trim(),
      specialty: input.specialty.trim(),
      classification: input.classification,
      defaultDurationMinutes: Number(input.defaultDurationMinutes),
      description: input.description?.trim() || undefined,
      observations: input.observations?.trim() || undefined,
      active: input.active,
      financialPrep: input.financialPrep,
      createdAt: now,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      procedures: [...(store.procedures ?? []), item],
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: item };
  },

  async updateProcedure(
    procedureId: EntityId,
    input: ProcedureCatalogItemInput
  ): Promise<RepositoryResult<ProcedureCatalogItem>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const scopeError = validateActiveScope(store);
    if (scopeError) {
      return { ok: false, error: scopeError };
    }
    const existing = (store.procedures ?? []).find((p) => p.id === procedureId);
    if (!existing) {
      return { ok: false, error: 'Procedimento não encontrado no catálogo.' };
    }
    if (
      existing.organizationId !== store.selectedOrganizationId ||
      existing.clinicId !== store.selectedClinicId
    ) {
      return {
        ok: false,
        error: 'Acesso negado: o procedimento não pertence à organização/clínica ativa.',
      };
    }

    const errors = validateProcedureInput(
      input,
      store.procedures ?? [],
      procedureId,
      existing.organizationId,
      existing.clinicId
    );
    const firstError = Object.values(errors)[0];
    if (firstError) {
      return { ok: false, error: firstError };
    }

    const updated: ProcedureCatalogItem = {
      ...existing,
      code: input.code?.trim() || undefined,
      name: input.name.trim(),
      category: input.category.trim(),
      specialty: input.specialty.trim(),
      classification: input.classification,
      defaultDurationMinutes: Number(input.defaultDurationMinutes),
      description: input.description?.trim() || undefined,
      observations: input.observations?.trim() || undefined,
      active: input.active,
      financialPrep: input.financialPrep,
      updatedAt: new Date().toISOString(),
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      procedures: (store.procedures ?? []).map((p) => (p.id === procedureId ? updated : p)),
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: updated };
  },

  async toggleProcedureActive(
    procedureId: EntityId,
    active: boolean
  ): Promise<RepositoryResult<ProcedureCatalogItem>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const existing = (store.procedures ?? []).find((p) => p.id === procedureId);
    if (!existing) {
      return { ok: false, error: 'Procedimento não encontrado no catálogo.' };
    }
    if (
      existing.organizationId !== store.selectedOrganizationId ||
      existing.clinicId !== store.selectedClinicId
    ) {
      return {
        ok: false,
        error: 'Acesso negado: o procedimento não pertence à organização/clínica ativa.',
      };
    }

    const updated: ProcedureCatalogItem = {
      ...existing,
      active,
      updatedAt: new Date().toISOString(),
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      procedures: (store.procedures ?? []).map((p) => (p.id === procedureId ? updated : p)),
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: updated };
  },

  async deleteProcedure(procedureId: EntityId): Promise<RepositoryResult<void>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const existing = (store.procedures ?? []).find((p) => p.id === procedureId);
    if (!existing) {
      return { ok: false, error: 'Procedimento não encontrado no catálogo.' };
    }
    if (
      existing.organizationId !== store.selectedOrganizationId ||
      existing.clinicId !== store.selectedClinicId
    ) {
      return {
        ok: false,
        error: 'Acesso negado: o procedimento não pertence à organização/clínica ativa.',
      };
    }

    const refCheck = isProcedureReferenced(
      procedureId,
      store.appointments,
      store.treatmentPlans ?? []
    );
    if (refCheck.referenced) {
      const parts: string[] = [];
      if (refCheck.appointmentCount > 0) {
        parts.push(`${refCheck.appointmentCount} agendamento(s)`);
      }
      if (refCheck.treatmentStageCount > 0) {
        parts.push(`${refCheck.treatmentStageCount} etapa(s) de plano(s) de tratamento`);
      }
      return {
        ok: false,
        error: `Este procedimento está vinculado a ${parts.join(' e ')} e não pode ser excluído definitivamente. Utilize a opção Inativar para preservar o histórico.`,
      };
    }

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      procedures: (store.procedures ?? []).filter((p) => p.id !== procedureId),
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true };
  },

  async createTreatmentPlan(
    input: TreatmentPlanInput,
    options?: TreatmentServiceWriteOptions
  ): Promise<RepositoryResult<TreatmentPlan>> {
    const crossModuleError = getIncompatibleCrossModuleWriteError('clinical_records');
    if (crossModuleError) {
      return { ok: false, error: crossModuleError };
    }
    const permError = checkPermission(
      options,
      'clinical_records.create',
      'criar plano de tratamento'
    );
    if (permError) {
      return { ok: false, error: permError };
    }

    const errors = validateTreatmentPlanInput(input);
    const firstError = Object.values(errors)[0];
    if (firstError) {
      return { ok: false, error: firstError };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error ?? 'Falha ao acessar o armazenamento local.' };
    }
    const store = storeRes.data;
    const relError = validateTreatmentPlanRelations(store, input);
    if (relError) {
      return { ok: false, error: relError };
    }

    const now = new Date().toISOString();

    const stages: TreatmentPlanStage[] = input.stages.map((st, idx) => {
      const proc = st.procedureId
        ? (store.procedures ?? []).find((p) => p.id === st.procedureId)
        : undefined;
      return {
        id: st.id || generateUuid(),
        order: idx + 1,
        procedureId: proc?.id ?? st.procedureId,
        procedureNameSnapshot:
          proc?.name ?? (st.procedureNameSnapshot.trim() || st.title.trim()),
        title: st.title.trim() || proc?.name || st.procedureNameSnapshot.trim(),
        description: st.description?.trim() || undefined,
        professionalId: st.professionalId || undefined,
        plannedDurationMinutes:
          st.plannedDurationMinutes ?? proc?.defaultDurationMinutes ?? undefined,
        status: st.status,
        linkedAppointmentId: st.linkedAppointmentId || undefined,
        completedAt: st.status === 'realizada' ? st.completedAt || now : undefined,
        notes: st.notes?.trim() || undefined,
        alternativeId: st.alternativeId || undefined,
        phaseName: st.phaseName?.trim() || undefined,
        phaseOrder: st.phaseOrder,
        dependsOnStageIds:
          st.dependsOnStageIds && st.dependsOnStageIds.length > 0
            ? Array.from(new Set(st.dependsOnStageIds))
            : undefined,
        anatomicalRegion: st.anatomicalRegion?.trim() || undefined,
        teeth:
          st.teeth && st.teeth.length > 0
            ? Array.from(new Set(st.teeth.map((t) => t.trim())))
            : undefined,
        surfaces:
          st.surfaces && st.surfaces.length > 0 ? Array.from(new Set(st.surfaces)) : undefined,
        sourceOdontogramRecordId: st.sourceOdontogramRecordId || undefined,
      };
    });

    const plan: TreatmentPlan = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      patientId: input.patientId,
      responsibleProfessionalId: input.responsibleProfessionalId,
      title: input.title.trim(),
      objective: input.objective.trim(),
      specialty: input.specialty.trim(),
      status: input.status,
      stages,
      alternatives: normalizeTreatmentAlternatives(input.alternatives),
      selectedAlternativeId: input.selectedAlternativeId || undefined,
      clinicalIndicationAt: now,
      clinicalIndicationByProfessionalId: input.responsibleProfessionalId,
      generalNotes: input.generalNotes?.trim() || undefined,
      acceptedAt: input.status === 'aceito' ? now : undefined,
      concludedAt: input.status === 'concluido' ? now : undefined,
      financialPrep: input.financialPrep,
      createdAt: now,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      treatmentPlans: [plan, ...(store.treatmentPlans ?? [])],
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: plan };
  },

  async updateTreatmentPlan(
    planId: EntityId,
    input: TreatmentPlanInput,
    options?: TreatmentServiceWriteOptions
  ): Promise<RepositoryResult<TreatmentPlan>> {
    const crossModuleError = getIncompatibleCrossModuleWriteError('clinical_records');
    if (crossModuleError) {
      return { ok: false, error: crossModuleError };
    }
    const permError = checkPermission(
      options,
      'clinical_records.create',
      'atualizar plano de tratamento'
    );
    if (permError) {
      return { ok: false, error: permError };
    }
    if (!isValidEntityId(planId)) {
      return { ok: false, error: 'Identificador do plano de tratamento inválido.' };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error ?? 'Falha ao acessar o armazenamento local.' };
    }
    const store = storeRes.data;
    const scopeError = validateActiveScope(store);
    if (scopeError) {
      return { ok: false, error: scopeError };
    }

    const existing = (store.treatmentPlans ?? []).find((p) => p.id === planId);
    if (!existing) {
      return { ok: false, error: 'Plano de tratamento não encontrado.' };
    }
    if (
      existing.organizationId !== store.selectedOrganizationId ||
      existing.clinicId !== store.selectedClinicId
    ) {
      return {
        ok: false,
        error: 'Acesso negado: o plano de tratamento não pertence à organização/clínica ativa.',
      };
    }
    if (input.patientId !== existing.patientId) {
      return {
        ok: false,
        error: 'Não é permitido reatribuir o paciente de um plano de tratamento existente.',
      };
    }

    const errors = validateTreatmentPlanInput(input, existing);
    const firstError = Object.values(errors)[0];
    if (firstError) {
      return { ok: false, error: firstError };
    }

    const relError = validateTreatmentPlanRelations(store, input);
    if (relError) {
      return { ok: false, error: relError };
    }

    const now = new Date().toISOString();
    const existingStageMap = new Map(existing.stages.map((s) => [s.id, s]));

    const stages: TreatmentPlanStage[] = input.stages.map((st, idx) => {
      const prevStage = st.id ? existingStageMap.get(st.id) : undefined;
      const proc = st.procedureId
        ? (store.procedures ?? []).find((p) => p.id === st.procedureId)
        : undefined;

      const snapshotName =
        prevStage && prevStage.procedureId === st.procedureId
          ? prevStage.procedureNameSnapshot
          : proc?.name ?? (st.procedureNameSnapshot.trim() || st.title.trim());

      return {
        id: st.id || generateUuid(),
        order: idx + 1,
        procedureId: proc?.id ?? st.procedureId,
        procedureNameSnapshot: snapshotName,
        title: st.title.trim() || snapshotName,
        description: st.description?.trim() || undefined,
        professionalId: st.professionalId || undefined,
        plannedDurationMinutes:
          st.plannedDurationMinutes ?? proc?.defaultDurationMinutes ?? prevStage?.plannedDurationMinutes,
        status: st.status,
        linkedAppointmentId: st.linkedAppointmentId ?? prevStage?.linkedAppointmentId,
        completedAt:
          st.status === 'realizada'
            ? prevStage?.completedAt || st.completedAt || now
            : undefined,
        notes: st.notes?.trim() || undefined,
        alternativeId: st.alternativeId || undefined,
        phaseName: st.phaseName?.trim() || undefined,
        phaseOrder: st.phaseOrder,
        dependsOnStageIds:
          st.dependsOnStageIds && st.dependsOnStageIds.length > 0
            ? Array.from(new Set(st.dependsOnStageIds))
            : undefined,
        anatomicalRegion: st.anatomicalRegion?.trim() || undefined,
        teeth:
          st.teeth && st.teeth.length > 0
            ? Array.from(new Set(st.teeth.map((t) => t.trim())))
            : undefined,
        surfaces:
          st.surfaces && st.surfaces.length > 0 ? Array.from(new Set(st.surfaces)) : undefined,
        sourceOdontogramRecordId:
          st.sourceOdontogramRecordId ?? prevStage?.sourceOdontogramRecordId,
      };
    });

    const updated: TreatmentPlan = {
      ...existing,
      patientId: existing.patientId,
      responsibleProfessionalId: input.responsibleProfessionalId,
      title: input.title.trim(),
      objective: input.objective.trim(),
      specialty: input.specialty.trim(),
      status: input.status,
      stages,
      alternatives: normalizeTreatmentAlternatives(input.alternatives),
      selectedAlternativeId: input.selectedAlternativeId || undefined,
      clinicalIndicationAt: existing.clinicalIndicationAt ?? existing.createdAt,
      clinicalIndicationByProfessionalId:
        existing.clinicalIndicationByProfessionalId ?? existing.responsibleProfessionalId,
      generalNotes: input.generalNotes?.trim() || undefined,
      acceptedAt: existing.acceptedAt ?? (input.status === 'aceito' ? now : undefined),
      concludedAt: input.status === 'concluido' ? existing.concludedAt ?? now : undefined,
      financialPrep: input.financialPrep,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      treatmentPlans: (store.treatmentPlans ?? []).map((p) => (p.id === planId ? updated : p)),
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: updated };
  },

  async updateTreatmentPlanStatus(
    planId: EntityId,
    status: TreatmentPlanStatus,
    options?: TreatmentServiceWriteOptions
  ): Promise<RepositoryResult<TreatmentPlan>> {
    const crossModuleError = getIncompatibleCrossModuleWriteError('clinical_records');
    if (crossModuleError) {
      return { ok: false, error: crossModuleError };
    }
    const permError = checkPermission(
      options,
      'clinical_records.create',
      'alterar situação do plano de tratamento'
    );
    if (permError) {
      return { ok: false, error: permError };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const scopeError = validateActiveScope(store);
    if (scopeError) {
      return { ok: false, error: scopeError };
    }
    const existing = (store.treatmentPlans ?? []).find((p) => p.id === planId);
    if (!existing) {
      return { ok: false, error: 'Plano de tratamento não encontrado.' };
    }
    if (
      existing.organizationId !== store.selectedOrganizationId ||
      existing.clinicId !== store.selectedClinicId
    ) {
      return {
        ok: false,
        error: 'Acesso negado: o plano de tratamento não pertence à organização/clínica ativa.',
      };
    }

    const now = new Date().toISOString();
    // Commercial/administrative acceptance never mutates stage execution statuses
    const updated: TreatmentPlan = {
      ...existing,
      status,
      acceptedAt: existing.acceptedAt ?? (status === 'aceito' ? now : undefined),
      concludedAt: status === 'concluido' ? existing.concludedAt ?? now : existing.concludedAt,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      treatmentPlans: (store.treatmentPlans ?? []).map((p) => (p.id === planId ? updated : p)),
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: updated };
  },

  async completeTreatmentPlanStage(
    planId: EntityId,
    stageId: EntityId,
    options?: TreatmentServiceWriteOptions
  ): Promise<RepositoryResult<TreatmentPlan>> {
    const crossModuleError = getIncompatibleCrossModuleWriteError('clinical_records');
    if (crossModuleError) {
      return { ok: false, error: crossModuleError };
    }
    const permError = checkPermission(
      options,
      'clinical_records.create',
      'concluir etapa do plano de tratamento'
    );
    if (permError) {
      return { ok: false, error: permError };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const scopeError = validateActiveScope(store);
    if (scopeError) {
      return { ok: false, error: scopeError };
    }
    const existing = (store.treatmentPlans ?? []).find((p) => p.id === planId);
    if (!existing) {
      return { ok: false, error: 'Plano de tratamento não encontrado.' };
    }
    if (
      existing.organizationId !== store.selectedOrganizationId ||
      existing.clinicId !== store.selectedClinicId
    ) {
      return {
        ok: false,
        error: 'Acesso negado: o plano de tratamento não pertence à organização/clínica ativa.',
      };
    }
    if (existing.status === 'cancelado') {
      return {
        ok: false,
        error: 'Não é possível concluir etapas de um plano de tratamento cancelado.',
      };
    }
    const stage = existing.stages.find((s) => s.id === stageId);
    if (!stage) {
      return { ok: false, error: 'Etapa do plano não encontrada.' };
    }
    if (stage.status === 'cancelada') {
      return {
        ok: false,
        error: 'Etapas canceladas não podem ser marcadas diretamente como realizadas.',
      };
    }

    // Validate unmet prerequisite dependencies
    if (stage.dependsOnStageIds && stage.dependsOnStageIds.length > 0) {
      const pendingDeps = stage.dependsOnStageIds
        .map((depId) => existing.stages.find((s) => s.id === depId))
        .filter((dep): dep is TreatmentPlanStage => Boolean(dep && dep.status !== 'realizada'));
      if (pendingDeps.length > 0) {
        return {
          ok: false,
          error: `Esta etapa depende da conclusão prévia de: ${pendingDeps
            .map((d) => `"${d.title}"`)
            .join(', ')}.`,
        };
      }
    }

    const now = new Date().toISOString();
    // Completing a clinical stage stays strictly independent from commercial acceptance/consent
    const updated: TreatmentPlan = {
      ...existing,
      stages: existing.stages.map((s) =>
        s.id === stageId
          ? {
              ...s,
              status: 'realizada' as const,
              completedAt: s.completedAt ?? now,
            }
          : s
      ),
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      treatmentPlans: (store.treatmentPlans ?? []).map((p) => (p.id === planId ? updated : p)),
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: updated };
  },

  async deleteTreatmentPlan(
    planId: EntityId,
    options?: TreatmentServiceWriteOptions
  ): Promise<RepositoryResult<void>> {
    const crossModuleError = getIncompatibleCrossModuleWriteError('clinical_records');
    if (crossModuleError) {
      return { ok: false, error: crossModuleError };
    }
    const permError = checkPermission(
      options,
      'clinical_records.create',
      'excluir plano de tratamento'
    );
    if (permError) {
      return { ok: false, error: permError };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const scopeError = validateActiveScope(store);
    if (scopeError) {
      return { ok: false, error: scopeError };
    }
    const existing = (store.treatmentPlans ?? []).find((p) => p.id === planId);
    if (!existing) {
      return { ok: false, error: 'Plano de tratamento não encontrado.' };
    }
    if (
      existing.organizationId !== store.selectedOrganizationId ||
      existing.clinicId !== store.selectedClinicId
    ) {
      return {
        ok: false,
        error: 'Acesso negado: o plano de tratamento não pertence à organização/clínica ativa.',
      };
    }

    const hasRealized = existing.stages.some((s) => s.status === 'realizada');
    if (hasRealized) {
      return {
        ok: false,
        error:
          'Este plano possui etapa(s) já realizada(s) e não pode ser excluído. Utilize o status "Cancelado" ou "Suspenso" para preservar o histórico.',
      };
    }

    const hasLinkedActiveAppt = existing.stages.some((s) => {
      if (!s.linkedAppointmentId) return false;
      const appt = store.appointments.find((a) => a.id === s.linkedAppointmentId);
      return Boolean(appt && appt.status !== 'cancelado');
    });
    if (hasLinkedActiveAppt) {
      return {
        ok: false,
        error:
          'Este plano possui etapa vinculada a agendamento ativo. Cancele o agendamento ou encerre o plano via status.',
      };
    }

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      treatmentPlans: (store.treatmentPlans ?? []).filter((p) => p.id !== planId),
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true };
  },
};
