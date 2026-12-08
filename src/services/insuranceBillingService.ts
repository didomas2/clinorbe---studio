import type { PermissionCode } from '@/shared/authContracts';
import { buildBrandExportFilename } from '@/shared/brand';
import { allocateInstallmentsCents } from '@/src/domain/financialMath';
import {
  DEMO_GUIDE_PRINT_DISCLAIMER,
  allocateSettlementAcrossInstallments,
  buildCanonicalBillableEventIdentity,
  buildSafeInsuranceCsv,
  buildTissXmlPreparationPreview,
  computeFinancialResponsibilitySplit,
  computeGlosaAppealOutcome,
  computeGlosaBreakdown,
  computeInsuranceDashboardMetrics,
  computeOperatorProfitabilityRows,
  computeReconciliationBalance,
  evaluateBatchReceivableEligibility,
  evaluateCopaymentReceivableEligibility,
  evaluateGuideReceivableEligibility,
  mapGuideFlowToTissFutureType,
  resolveActiveContractualPrice,
  resolveGuideItemCanonicalKey,
  reverseSettlementAcrossInstallments,
  validateAuthorizationConsumption,
  validateBatchGuideInclusion,
  validateGuideForBillingEligibility,
  validateGuideItemExecutionLink,
  validateGuideStatusTransition,
} from '@/src/domain/insurance/insuranceRules';
import { deriveReceivableTitleStatus } from '@/src/domain/receivablesRules';
import { addDaysToIsoDate, getTodayIsoDate, isValidCivilDate } from '@/src/lib/date';
import { DEFAULT_LOCALE_CONFIG } from '@/src/lib/locale';
import { getIncompatibleCrossModuleWriteError } from '@/src/lib/persistenceMode';
import { generateUuid } from '@/src/lib/uuid';
import { clinicStoreRepository } from '@/src/repositories/persistenceAdapter';
import type {
  BillingBatch,
  BillingBatchStatus,
  ClinicDataSnapshot,
  EntityId,
  FinancialMovement,
  FinancialReversal,
  GlosaAppeal,
  GlosaAppealStatus,
  GlosaRecord,
  GuideFlowType,
  GuideItem,
  GuideStatus,
  InsuranceGuide,
  InsuranceReconciliationRecord,
  MoneyCents,
  ReceiptRecord,
  ReceivableInstallment,
  ReceivableTitle,
  ReconciliationDivergenceType,
  ReconciliationInstallmentAllocation,
  ReconciliationTargetKind,
  RepositoryResult,
  StorageSchemaV1,
} from '@/src/types/models';

// ============================================================================
// HEALTHTECH — SERVIÇO DE FATURAMENTO, GUIAS, LOTES, GLOSAS, RECURSOS,
// CONCILIAÇÃO FINANCEIRA E 14 RELATÓRIOS CSV — PACOTE 018 (018-F a 018-J)
// ============================================================================

export interface InsuranceWriteOptions {
  effectivePermissions?: readonly PermissionCode[];
}

function checkInsurancePermission(
  required: PermissionCode,
  options?: InsuranceWriteOptions
): string | null {
  if (!options?.effectivePermissions) return null;
  if (options.effectivePermissions.includes(required)) return null;
  return `Permissão insuficiente para executar esta operação de convênios/faturamento (${required}).`;
}

async function readStoreGuarded(
  requiredPermission?: PermissionCode,
  options?: InsuranceWriteOptions
): Promise<RepositoryResult<StorageSchemaV1>> {
  if (requiredPermission) {
    const permErr = checkInsurancePermission(requiredPermission, options);
    if (permErr) return { ok: false, error: permErr };
  }
  const modeErr = getIncompatibleCrossModuleWriteError('Faturamento e Guias de Convênios');
  if (modeErr) return { ok: false, error: modeErr };
  const res = await clinicStoreRepository.getStore();
  if (!res.ok || !res.data) {
    return { ok: false, error: res.error ?? 'Erro ao carregar dados de faturamento.' };
  }
  return { ok: true, data: res.data };
}

export interface CreateGuideItemInput {
  procedureId: EntityId;
  executionDate: string;
  servicePerformed: boolean;
  quantity: number;
  authorizationItemId?: EntityId;
  appointmentId?: EntityId;
  treatmentPlanId?: EntityId;
  treatmentStageId?: EntityId;
  surgicalCaseId?: EntityId;
  clinicalNoteId?: EntityId;
  executionRecordId?: EntityId;
  toothFdi?: string;
  dentalRegion?: string;
  dentalFaces?: string[];
  /** Opcional: sobrescreve valor unitário manual quando não houver tabela cadastrada */
  manualUnitValueCents?: MoneyCents;
  adjustmentCents?: MoneyCents;
  explicitOperatorShareCents?: MoneyCents;
  explicitPatientCopaymentCents?: MoneyCents;
  /** Referência opcional de rastreio; a unicidade de faturamento usa sempre a identidade canônica de origem (HT-TEC-010). */
  billableItemKey?: string;
}

export interface CreateInsuranceGuideInput {
  flowType: GuideFlowType;
  patientId: EntityId;
  patientInsuranceId: EntityId;
  executingProfessionalId: EntityId;
  serviceLocationId?: EntityId;
  providerContractId?: EntityId;
  authorizationRequestId?: EntityId;
  appointmentId?: EntityId;
  surgicalCaseId?: EntityId;
  treatmentPlanId?: EntityId;
  issueDate?: string;
  executionDate: string;
  relatedDocumentIds?: EntityId[];
  notes?: string;
  createdByName: string;
  items: CreateGuideItemInput[];
}

export interface CreateBillingBatchInput {
  operatorId: EntityId;
  providerContractId?: EntityId;
  periodStart: string;
  periodEnd: string;
  guideIds: EntityId[];
  responsibleName: string;
  notes?: string;
}

export interface RecordGlosaInput {
  guideId: EntityId;
  guideItemId: EntityId;
  approvedValueCents: MoneyCents;
  glosaQuantity?: number;
  reasonDescription: string;
  verifiedGlosaCode?: string;
  glosaCodeVerified?: boolean;
  glosaDate?: string;
  operatorResponse?: string;
  appealDeadlineDate?: string;
  responsibleName: string;
  notes?: string;
}

export interface CreateGlosaAppealInput {
  glosaId: EntityId;
  contestedValueCents: MoneyCents;
  documentationSummary: string;
  relatedDocumentIds?: EntityId[];
  responsibleName: string;
  notes?: string;
}

export interface RecordInsuranceReconciliationInput {
  operatorId: EntityId;
  targetKind: ReconciliationTargetKind;
  batchId?: EntityId;
  guideId?: EntityId;
  guideItemId?: EntityId;
  receivableTitleId?: EntityId;
  /** Obrigatória sempre que houver depósito efetivamente recebido em caixa ou estorno de caixa (HT-BUG-012). */
  financialAccountId?: EntityId;
  paymentMethodId?: EntityId;
  /** Chave de idempotência para impedir conciliações duplicadas. */
  idempotencyKey?: string;
  /** Referência opcional da conciliação original em casos de estorno. */
  reversedReconciliationId?: EntityId;
  expectedValueCents: MoneyCents;
  approvedValueCents: MoneyCents;
  depositedValueCents: MoneyCents;
  retentionCents?: MoneyCents;
  contractualDiscountCents?: MoneyCents;
  glosaCents?: MoneyCents;
  unidentifiedValueCents?: MoneyCents;
  reversalCents?: MoneyCents;
  divergenceType: ReconciliationDivergenceType;
  retentionJustification?: string;
  reconciliationDate?: string;
  responsibleName: string;
  notes?: string;
}

export type InsuranceReportKind =
  | 'operadoras'
  | 'planos'
  | 'beneficiarios'
  | 'autorizacoes'
  | 'guias'
  | 'lotes'
  | 'faturamento'
  | 'glosas'
  | 'recursos'
  | 'recebimentos'
  | 'conciliacao'
  | 'rentabilidade'
  | 'tabelas_contratuais'
  | 'prazos';

export const insuranceBillingService = {
  // --------------------------------------------------------------------------
  // 018-F: EMISSÃO E GESTÃO DE GUIAS MÉDICAS E ODONTOLÓGICAS
  // --------------------------------------------------------------------------

  async createGuide(
    input: CreateInsuranceGuideInput,
    options?: InsuranceWriteOptions
  ): Promise<RepositoryResult<InsuranceGuide>> {
    if (input.items.length === 0) {
      return { ok: false, error: 'Inclua ao menos um procedimento na guia.' };
    }
    if (!isValidCivilDate(input.executionDate)) {
      return { ok: false, error: 'Data de execução da guia inválida.' };
    }

    const storeRes = await readStoreGuarded('insurance.guides.manage', options);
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
        error: 'Convênio do beneficiário não encontrado ou incompatível com a organização ativa.',
      };
    }

    const plan = (store.insurancePlans ?? []).find(
      (p) => p.id === patIns.planId && p.organizationId === orgId
    );
    const prof = store.professionals.find(
      (p) => p.id === input.executingProfessionalId && p.organizationId === orgId
    );
    if (!prof) return { ok: false, error: 'Profissional executor incompatível com a organização.' };

    const contract = input.providerContractId
      ? (store.insuranceProviderContracts ?? []).find(
          (c) =>
            c.id === input.providerContractId &&
            c.organizationId === orgId &&
            c.operatorId === patIns.operatorId
        )
      : (store.insuranceProviderContracts ?? []).find(
          (c) =>
            c.organizationId === orgId &&
            c.operatorId === patIns.operatorId &&
            c.status === 'vigente'
        );

    // Validação dos vínculos de origem da guia (HT-TEC-010)
    if (input.appointmentId) {
      const appt = (store.appointments ?? []).find(
        (a) =>
          a.id === input.appointmentId &&
          a.organizationId === orgId &&
          a.patientId === patIns.patientId
      );
      if (!appt) {
        return {
          ok: false,
          error: 'Atendimento/agendamento informado não pertence ao paciente ou à organização ativa.',
        };
      }
    }
    if (input.treatmentPlanId) {
      const tp = (store.treatmentPlans ?? []).find(
        (t) =>
          t.id === input.treatmentPlanId &&
          t.organizationId === orgId &&
          t.patientId === patIns.patientId
      );
      if (!tp) {
        return {
          ok: false,
          error: 'Plano de tratamento informado não pertence ao paciente ou à organização ativa.',
        };
      }
    }
    if (input.surgicalCaseId) {
      const sc = (store.surgicalCases ?? []).find(
        (s) =>
          s.id === input.surgicalCaseId &&
          s.organizationId === orgId &&
          s.patientId === patIns.patientId
      );
      if (!sc) {
        return {
          ok: false,
          error: 'Caso cirúrgico informado não pertence ao paciente ou à organização ativa.',
        };
      }
    }

    // Validação rigorosa da autorização vinculada (HT-BUG-014)
    let authReq = undefined;
    if (input.authorizationRequestId) {
      const foundAuth = (store.authorizationRequests ?? []).find(
        (a) => a.id === input.authorizationRequestId
      );
      if (!foundAuth || foundAuth.organizationId !== orgId) {
        return {
          ok: false,
          error: 'Autorização prévia não encontrada ou pertencente a outra organização.',
        };
      }
      if (foundAuth.patientId !== patIns.patientId) {
        return {
          ok: false,
          error: 'Autorização prévia incompatível: pertence a outro paciente.',
        };
      }
      if (foundAuth.patientInsuranceId !== patIns.id) {
        return {
          ok: false,
          error: 'Autorização prévia incompatível: pertence a outro convênio/vínculo do beneficiário.',
        };
      }
      if (foundAuth.operatorId !== patIns.operatorId) {
        return {
          ok: false,
          error: 'Autorização prévia incompatível: pertence a outra operadora.',
        };
      }
      if (foundAuth.planId !== patIns.planId) {
        return {
          ok: false,
          error: 'Autorização prévia incompatível: pertence a outro plano de convênio.',
        };
      }
      authReq = foundAuth;
    }

    const existingActiveKeys = new Set<string>();
    const existingActiveCanonicalKeys = new Set<string>();
    const existingActiveExecutionRecordIds = new Set<EntityId>();
    for (const g of store.insuranceGuides ?? []) {
      if (g.organizationId !== orgId || g.status === 'cancelada') continue;
      for (const it of g.items) {
        existingActiveKeys.add(it.billableItemKey);
        existingActiveCanonicalKeys.add(resolveGuideItemCanonicalKey(g, it));
        if (it.executionRecordId) {
          existingActiveExecutionRecordIds.add(it.executionRecordId);
        }
      }
    }

    const nowIso = new Date().toISOString();
    const todayIso = getTodayIsoDate(DEFAULT_LOCALE_CONFIG.defaultTimezone);
    const guideId = generateUuid();
    const pendingReasons: string[] = [];
    const builtItems: GuideItem[] = [];
    const localKeys = new Set<string>();
    const localCanonicalKeys = new Set<string>();
    const localExecutionRecordIds = new Set<EntityId>();
    let updatedAuth = authReq
      ? { ...authReq, items: [...authReq.items], usageRecords: [...authReq.usageRecords] }
      : undefined;

    for (const rawItem of input.items) {
      if (!Number.isFinite(rawItem.quantity) || rawItem.quantity <= 0) {
        return { ok: false, error: 'Quantidade do procedimento deve ser maior que zero.' };
      }
      if (!isValidCivilDate(rawItem.executionDate)) {
        return { ok: false, error: 'Data de execução do procedimento inválida.' };
      }
      const proc = (store.procedures ?? []).find(
        (p) => p.id === rawItem.procedureId && p.organizationId === orgId
      );
      if (!proc) return { ok: false, error: 'Procedimento incompatível com a organização ativa.' };

      // Validação dos vínculos de origem por item (HT-TEC-010)
      const resolvedAppointmentId = rawItem.appointmentId ?? input.appointmentId;
      const resolvedTreatmentPlanId = rawItem.treatmentPlanId ?? input.treatmentPlanId;
      const resolvedSurgicalCaseId = rawItem.surgicalCaseId ?? input.surgicalCaseId;

      if (rawItem.appointmentId && rawItem.appointmentId !== input.appointmentId) {
        const appt = (store.appointments ?? []).find(
          (a) =>
            a.id === rawItem.appointmentId &&
            a.organizationId === orgId &&
            a.patientId === patIns.patientId
        );
        if (!appt) {
          return {
            ok: false,
            error: `Atendimento vinculado ao item "${proc.name}" não pertence ao paciente ou à organização ativa.`,
          };
        }
      }
      if (rawItem.treatmentPlanId && rawItem.treatmentPlanId !== input.treatmentPlanId) {
        const tp = (store.treatmentPlans ?? []).find(
          (t) =>
            t.id === rawItem.treatmentPlanId &&
            t.organizationId === orgId &&
            t.patientId === patIns.patientId
        );
        if (!tp) {
          return {
            ok: false,
            error: `Plano de tratamento vinculado ao item "${proc.name}" não pertence ao paciente ou à organização ativa.`,
          };
        }
      }
      if (rawItem.treatmentStageId) {
        const matchingPlan = (store.treatmentPlans ?? []).find(
          (t) =>
            t.organizationId === orgId &&
            t.patientId === patIns.patientId &&
            (!resolvedTreatmentPlanId || t.id === resolvedTreatmentPlanId) &&
            t.stages.some((st) => st.id === rawItem.treatmentStageId)
        );
        if (!matchingPlan) {
          return {
            ok: false,
            error: `Etapa de plano de tratamento vinculada ao item "${proc.name}" não encontrada para este paciente.`,
          };
        }
      }
      if (rawItem.surgicalCaseId && rawItem.surgicalCaseId !== input.surgicalCaseId) {
        const sc = (store.surgicalCases ?? []).find(
          (s) =>
            s.id === rawItem.surgicalCaseId &&
            s.organizationId === orgId &&
            s.patientId === patIns.patientId
        );
        if (!sc) {
          return {
            ok: false,
            error: `Caso cirúrgico vinculado ao item "${proc.name}" não pertence ao paciente ou à organização ativa.`,
          };
        }
      }
      if (rawItem.clinicalNoteId) {
        const cn = (store.clinicalNotes ?? []).find(
          (n) =>
            n.id === rawItem.clinicalNoteId &&
            n.organizationId === orgId &&
            n.patientId === patIns.patientId
        );
        if (!cn) {
          return {
            ok: false,
            error: `Registro clínico vinculado ao item "${proc.name}" não pertence ao paciente ou à organização ativa.`,
          };
        }
      }

      // Validação explícita de execução de procedimento confirmada (HT-DEV-CZ-I011)
      if (rawItem.executionRecordId) {
        if (
          existingActiveExecutionRecordIds.has(rawItem.executionRecordId) ||
          localExecutionRecordIds.has(rawItem.executionRecordId)
        ) {
          return {
            ok: false,
            error: `Guia duplicada bloqueada: a execução clínica vinculada a "${proc.name}" já está incluída em uma guia ativa.`,
          };
        }
        const execValidation = validateGuideItemExecutionLink({
          executionRecordId: rawItem.executionRecordId,
          executionRecords: store.procedureExecutions ?? [],
          organizationId: orgId,
          expectedPatientId: patIns.patientId,
          expectedProcedureId: proc.id,
          expectedProfessionalId: prof.id,
          expectedClinicId: store.selectedClinicId,
          expectedServiceLocationId: input.serviceLocationId,
          expectedAppointmentId: resolvedAppointmentId,
          expectedTreatmentPlanId: resolvedTreatmentPlanId,
          expectedTreatmentStageId: rawItem.treatmentStageId,
          servicePerformed: rawItem.servicePerformed,
          existingActiveGuides: store.insuranceGuides ?? [],
        });
        if (!execValidation.valid) {
          return { ok: false, error: execValidation.error };
        }
        localExecutionRecordIds.add(rawItem.executionRecordId);
      }

      // Identidade canônica independente de billableItemKey arbitrário (HT-TEC-010)
      const canonicalEventKey = buildCanonicalBillableEventIdentity({
        patientId: patIns.patientId,
        procedureId: proc.id,
        executionDate: rawItem.executionDate,
        appointmentId: resolvedAppointmentId,
        treatmentPlanId: resolvedTreatmentPlanId,
        treatmentStageId: rawItem.treatmentStageId,
        surgicalCaseId: resolvedSurgicalCaseId,
        clinicalNoteId: rawItem.clinicalNoteId,
        executionRecordId: rawItem.executionRecordId,
        toothFdi: rawItem.toothFdi,
        dentalRegion: rawItem.dentalRegion,
        dentalFaces: rawItem.dentalFaces,
      });

      const billableKey = rawItem.billableItemKey?.trim() || canonicalEventKey;

      if (
        existingActiveCanonicalKeys.has(canonicalEventKey) ||
        localCanonicalKeys.has(canonicalEventKey) ||
        existingActiveKeys.has(billableKey) ||
        localKeys.has(billableKey)
      ) {
        return {
          ok: false,
          error: `Guia duplicada bloqueada: o evento faturável de "${proc.name}" (${canonicalEventKey}) já foi incluído em uma guia ativa.`,
        };
      }
      localKeys.add(billableKey);
      localCanonicalKeys.add(canonicalEventKey);

      const activeTermMap = (store.procedureTerminologyMappings ?? []).find(
        (m) => m.organizationId === orgId && m.procedureId === proc.id && m.active
      );

      // Congela preço contratual vigente na data de execução (Cenário F — preservação histórica)
      const contractualPrice = resolveActiveContractualPrice({
        entries: store.contractualPriceEntries ?? [],
        organizationId: orgId,
        operatorId: patIns.operatorId,
        planId: patIns.planId,
        procedureId: proc.id,
        professionalId: prof.id,
        serviceLocationId: input.serviceLocationId,
        executionDate: rawItem.executionDate,
      });

      const unitCents =
        contractualPrice?.unitValueCents ?? rawItem.manualUnitValueCents ?? 0;
      const qty = Math.round(rawItem.quantity);
      const adj = Math.round(rawItem.adjustmentCents ?? 0);
      const totalCents = Math.max(0, unitCents * qty + adj);

      const split = computeFinancialResponsibilitySplit({
        totalContractualCents: totalCents,
        explicitOperatorShareCents:
          rawItem.explicitOperatorShareCents ??
          (contractualPrice?.operatorShareCents !== undefined
            ? contractualPrice.operatorShareCents * qty + adj
            : undefined),
        explicitPatientCopaymentCents:
          rawItem.explicitPatientCopaymentCents ??
          (contractualPrice?.patientCopaymentCents !== undefined
            ? contractualPrice.patientCopaymentCents * qty
            : undefined),
        plan,
      });
      if (!split.valid) return { ok: false, error: split.error };

      // Validação rigorosa de item de autorização (HT-BUG-014)
      if (rawItem.authorizationItemId) {
        if (!updatedAuth) {
          const inferredAuth = (store.authorizationRequests ?? []).find((a) =>
            a.items.some((ai) => ai.id === rawItem.authorizationItemId)
          );
          if (!inferredAuth || inferredAuth.organizationId !== orgId) {
            return {
              ok: false,
              error: 'Item de autorização não encontrado na organização ativa.',
            };
          }
          if (
            inferredAuth.patientId !== patIns.patientId ||
            inferredAuth.patientInsuranceId !== patIns.id ||
            inferredAuth.operatorId !== patIns.operatorId ||
            inferredAuth.planId !== patIns.planId
          ) {
            return {
              ok: false,
              error:
                'Item de autorização incompatível: a solicitação pertence a outro paciente, convênio, operadora ou plano.',
            };
          }
          updatedAuth = {
            ...inferredAuth,
            items: [...inferredAuth.items],
            usageRecords: [...inferredAuth.usageRecords],
          };
        }

        const matchedAuthItem = updatedAuth.items.find(
          (ai) => ai.id === rawItem.authorizationItemId
        );
        if (!matchedAuthItem) {
          return {
            ok: false,
            error: `Item de autorização informado não pertence à solicitação ${updatedAuth.requestProtocol ?? updatedAuth.id}.`,
          };
        }
        if (matchedAuthItem.procedureId !== proc.id) {
          return {
            ok: false,
            error: `Item autorizado ("${matchedAuthItem.procedureNameSnapshot}") pertence a um procedimento diferente de "${proc.name}".`,
          };
        }
      }

      if (!rawItem.servicePerformed) {
        pendingReasons.push(
          `Procedimento "${proc.name}" ainda não marcado como realizado (apenas agendado) — saldo de autorização não consumido.`
        );
      }

      if (contractualPrice?.requiresAuthorization && !updatedAuth) {
        pendingReasons.push(`Procedimento "${proc.name}" exige autorização prévia.`);
      }

      // Nunca consumir autorização para procedimento não realizado (HT-BUG-014)
      if (rawItem.servicePerformed && updatedAuth && rawItem.authorizationItemId) {
        const usageKey = `guide:${guideId}:item:${canonicalEventKey}`;
        const authCheck = validateAuthorizationConsumption({
          authorization: updatedAuth,
          authorizationItemId: rawItem.authorizationItemId,
          requestedQuantity: qty,
          usageKey,
          referenceDate: rawItem.executionDate,
          expectedOrganizationId: orgId,
          expectedPatientId: patIns.patientId,
          expectedPatientInsuranceId: patIns.id,
          expectedOperatorId: patIns.operatorId,
          expectedPlanId: patIns.planId,
          expectedProcedureId: proc.id,
          servicePerformed: rawItem.servicePerformed,
        });
        if (!authCheck.allowed) {
          // Preserva o registro clínico/guia em pendência administrativa sem sobrescrever nada
          pendingReasons.push(
            authCheck.administrativePendingReason ?? authCheck.error ?? 'Pendência de autorização.'
          );
        } else {
          updatedAuth = {
            ...updatedAuth,
            items: updatedAuth.items.map((ai) =>
              ai.id === rawItem.authorizationItemId
                ? { ...ai, usedQuantity: ai.usedQuantity + qty }
                : ai
            ),
            usageRecords: [
              ...updatedAuth.usageRecords,
              {
                id: generateUuid(),
                authorizationItemId: rawItem.authorizationItemId,
                guideId,
                appointmentId: resolvedAppointmentId,
                quantityUsed: qty,
                usedAt: rawItem.executionDate,
                usageKey,
              },
            ],
            updatedAt: nowIso,
          };
        }
      }

      builtItems.push({
        id: generateUuid(),
        procedureId: proc.id,
        procedureNameSnapshot: proc.name,
        terminologyEntryId: activeTermMap?.terminologyEntryId,
        terminologyCodeSnapshot: activeTermMap?.codeSnapshot,
        terminologyTableSnapshot: activeTermMap?.sourceTableSnapshot,
        terminologyVerifiedSnapshot:
          activeTermMap?.verificationStatusSnapshot === 'oficial_verificado',
        authorizationRequestId: updatedAuth?.id,
        authorizationItemId: rawItem.authorizationItemId,
        appointmentId: resolvedAppointmentId,
        treatmentPlanId: resolvedTreatmentPlanId,
        treatmentStageId: rawItem.treatmentStageId,
        surgicalCaseId: resolvedSurgicalCaseId,
        clinicalNoteId: rawItem.clinicalNoteId,
        executionRecordId: rawItem.executionRecordId,
        toothFdi: rawItem.toothFdi?.trim() || undefined,
        dentalRegion: rawItem.dentalRegion?.trim() || undefined,
        dentalFaces: rawItem.dentalFaces?.length ? [...rawItem.dentalFaces] : undefined,
        executionDate: rawItem.executionDate,
        servicePerformed: rawItem.servicePerformed,
        quantity: qty,
        contractualPriceEntryId: contractualPrice?.id,
        unitContractualValueCents: unitCents,
        adjustmentCents: adj,
        totalContractualValueCents: totalCents,
        operatorShareCents: split.operatorShareCents,
        patientCopaymentCents: split.patientCopaymentCents,
        billableItemKey: billableKey,
        canonicalEventKey,
      });
    }

    const totalContractualCents = builtItems.reduce((s, i) => s + i.unitContractualValueCents * i.quantity, 0);
    const totalAdjustmentCents = builtItems.reduce((s, i) => s + i.adjustmentCents, 0);
    const totalOperatorShareCents = builtItems.reduce((s, i) => s + i.operatorShareCents, 0);
    const totalPatientCopaymentCents = builtItems.reduce((s, i) => s + i.patientCopaymentCents, 0);
    const totalGuideCents = totalOperatorShareCents + totalPatientCopaymentCents;

    const allPerformed = builtItems.every((i) => i.servicePerformed);
    const initialStatus: GuideStatus =
      pendingReasons.length === 0 && allPerformed
        ? 'pronta_para_faturamento'
        : !allPerformed
          ? 'rascunho'
          : pendingReasons.some((r) => r.toLowerCase().includes('autoriza'))
            ? 'aguardando_autorizacao'
            : 'rascunho';

    const seq = (store.insuranceGuides ?? []).filter((g) => g.organizationId === orgId).length + 1;
    const guide: InsuranceGuide = {
      id: guideId,
      organizationId: orgId,
      clinicId: store.selectedClinicId,
      guideNumber: `GUIA-DEMO-${todayIso.slice(0, 4)}-${String(seq).padStart(4, '0')}`,
      flowType: input.flowType,
      tissFutureMapping: mapGuideFlowToTissFutureType(input.flowType),
      operatorId: patIns.operatorId,
      planId: patIns.planId,
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      beneficiaryNumberSnapshot: patIns.beneficiaryNumber,
      providerContractId: contract?.id,
      providerCodeSnapshot: contract?.providerCodeAtOperator,
      executingProfessionalId: prof.id,
      serviceLocationId: input.serviceLocationId || undefined,
      authorizationRequestId: updatedAuth?.id,
      authorizationPasswordSnapshot: updatedAuth?.authorizationPassword,
      appointmentId: input.appointmentId || undefined,
      surgicalCaseId: input.surgicalCaseId || undefined,
      treatmentPlanId: input.treatmentPlanId || undefined,
      issueDate: input.issueDate || todayIso,
      executionDate: input.executionDate,
      items: builtItems,
      totalContractualCents,
      totalAdjustmentCents,
      totalOperatorShareCents,
      totalPatientCopaymentCents,
      totalGuideCents,
      relatedDocumentIds: input.relatedDocumentIds ?? [],
      administrativePendingReasons: pendingReasons,
      status: initialStatus,
      versionNumber: 1,
      statusHistory: [
        {
          toStatus: initialStatus,
          changedAt: nowIso,
          changedByName: input.createdByName.trim() || 'Faturamento Demo',
          reason:
            pendingReasons.length > 0
              ? `Guia criada com pendência(s): ${pendingReasons.join(' ')}`
              : 'Guia emitida com valores contratuais congelados.',
        },
      ],
      notes: input.notes?.trim() || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const nextAuths = updatedAuth
      ? (store.authorizationRequests ?? []).map((a) => (a.id === updatedAuth!.id ? updatedAuth! : a))
      : (store.authorizationRequests ?? []);

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      insuranceGuides: [...(store.insuranceGuides ?? []), guide],
      authorizationRequests: nextAuths,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: guide };
  },

  async transitionGuideStatus(
    input: {
      guideId: EntityId;
      nextStatus: GuideStatus;
      changedByName: string;
      reason?: string;
    },
    options?: InsuranceWriteOptions
  ): Promise<RepositoryResult<InsuranceGuide>> {
    const storeRes = await readStoreGuarded('insurance.guides.manage', options);
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const orgId = store.selectedOrganizationId;
    const allGuides = store.insuranceGuides ?? [];
    const existing = allGuides.find(
      (g) => g.id === input.guideId && g.organizationId === orgId
    );
    if (!existing) return { ok: false, error: 'Guia não encontrada.' };

    // Verificação de vínculos operacionais, financeiros e de autorização (HT-BUG-011)
    const activeBatches = (store.billingBatches ?? []).filter(
      (b) =>
        b.organizationId === orgId &&
        b.status !== 'cancelado' &&
        (b.id === existing.batchId || b.guideIds.includes(existing.id))
    );
    const hasActiveBatch = activeBatches.length > 0;
    const hasSubmittedBatch = activeBatches.some(
      (b) =>
        (b.status === 'envio_informado' ||
          b.status === 'em_analise' ||
          b.status === 'retorno_parcial' ||
          b.status === 'retorno_completo') &&
        Boolean(b.submissionDate)
    );

    const activeReceivables = (store.receivableTitles ?? []).filter(
      (t) => t.organizationId === orgId && t.status !== 'cancelada' && !t.canceledAt
    );
    const hasActiveOperatorReceivable = activeReceivables.some(
      (t) =>
        t.id === existing.receivableTitleId ||
        (t.origin === 'convenio_guia' && t.insuranceGuideId === existing.id)
    );
    const hasActiveCopaymentReceivable = activeReceivables.some(
      (t) =>
        t.id === existing.patientCopaymentReceivableId ||
        (t.origin === 'convenio_coparticipacao' && t.insuranceGuideId === existing.id)
    );
    const hasActiveParentBatchReceivable = activeBatches.some(
      (b) =>
        Boolean(b.receivableTitleId) &&
        activeReceivables.some((t) => t.id === b.receivableTitleId)
    );
    const hasReconciliations = (store.insuranceReconciliations ?? []).some(
      (r) =>
        r.organizationId === orgId &&
        (r.guideId === existing.id ||
          (existing.batchId !== undefined && r.batchId === existing.batchId))
    );
    const hasConsumedAuthorizationUsage = (store.authorizationRequests ?? []).some(
      (a) =>
        a.organizationId === orgId &&
        a.usageRecords.some((u) => u.guideId === existing.id)
    );

    const otherActiveCanonicalKeys = new Set<string>();
    for (const g of allGuides) {
      if (g.id === existing.id || g.organizationId !== orgId || g.status === 'cancelada') continue;
      for (const it of g.items) {
        otherActiveCanonicalKeys.add(resolveGuideItemCanonicalKey(g, it));
      }
    }
    const hasDuplicateCanonicalKeyInActiveGuides = existing.items.some((it) =>
      otherActiveCanonicalKeys.has(resolveGuideItemCanonicalKey(existing, it))
    );

    const check = validateGuideStatusTransition({
      guide: existing,
      nextStatus: input.nextStatus,
      reason: input.reason,
      hasActiveBatch,
      hasSubmittedBatch,
      hasActiveOperatorReceivable,
      hasActiveCopaymentReceivable,
      hasActiveParentBatchReceivable,
      hasReconciliations,
      hasConsumedAuthorizationUsage,
      hasDuplicateCanonicalKeyInActiveGuides,
      allGuides,
    });
    if (!check.allowed) {
      return { ok: false, error: check.error };
    }

    const nowIso = new Date().toISOString();
    const updated: InsuranceGuide = {
      ...existing,
      status: input.nextStatus,
      versionNumber: existing.versionNumber + 1,
      statusHistory: [
        ...existing.statusHistory,
        {
          fromStatus: existing.status,
          toStatus: input.nextStatus,
          changedAt: nowIso,
          changedByName: input.changedByName.trim() || 'Faturamento Demo',
          reason: input.reason?.trim() || undefined,
        },
      ],
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      insuranceGuides: allGuides.map((g) => (g.id === updated.id ? updated : g)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  buildPrintableGuideSummary(input: {
    guide: InsuranceGuide;
    operatorName: string;
    planName: string;
    patientName: string;
    professionalName: string;
  }): string {
    const lines = [
      DEMO_GUIDE_PRINT_DISCLAIMER,
      '================================================================',
      `GUIA INTERNA: ${input.guide.guideNumber} (Versão ${input.guide.versionNumber})`,
      `Mapeamento futuro TISS: ${input.guide.tissFutureMapping} | Situação: ${input.guide.status}`,
      `Operadora: ${input.operatorName} | Plano: ${input.planName}`,
      `Beneficiário: ${input.patientName} (${input.guide.beneficiaryNumberSnapshot})`,
      `Profissional executor: ${input.professionalName} | Data execução: ${input.guide.executionDate}`,
      input.guide.authorizationPasswordSnapshot
        ? `Senha autorização: ${input.guide.authorizationPasswordSnapshot}`
        : 'Senha autorização: Não informada',
      '----------------------------------------------------------------',
      'PROCEDIMENTOS:',
      ...input.guide.items.map(
        (it, idx) =>
          `${idx + 1}. ${it.procedureNameSnapshot} [${it.terminologyCodeSnapshot ?? 'SEM-COD'}${it.terminologyVerifiedSnapshot ? '' : ' - sintético'}] | Qtd: ${it.quantity}${it.toothFdi ? ` | Dente FDI: ${it.toothFdi}` : ''} | Total: R$ ${(it.totalContractualValueCents / 100).toFixed(2)} (Operadora: R$ ${(it.operatorShareCents / 100).toFixed(2)} / Paciente: R$ ${(it.patientCopaymentCents / 100).toFixed(2)})`
      ),
      '----------------------------------------------------------------',
      `Total Operadora: R$ ${(input.guide.totalOperatorShareCents / 100).toFixed(2)}`,
      `Total Coparticipação Paciente: R$ ${(input.guide.totalPatientCopaymentCents / 100).toFixed(2)}`,
      `Total Geral da Guia: R$ ${(input.guide.totalGuideCents / 100).toFixed(2)}`,
      '================================================================',
      DEMO_GUIDE_PRINT_DISCLAIMER,
    ];
    return lines.join('\n');
  },

  // --------------------------------------------------------------------------
  // 018-G: LOTES DE FATURAMENTO, ENVIO/RETORNO MANUAL E PREPARAÇÃO XML
  // --------------------------------------------------------------------------

  async createBillingBatch(
    input: CreateBillingBatchInput,
    options?: InsuranceWriteOptions
  ): Promise<RepositoryResult<BillingBatch>> {
    if (!isValidCivilDate(input.periodStart) || !isValidCivilDate(input.periodEnd) || input.periodEnd < input.periodStart) {
      return { ok: false, error: 'Período do lote inválido.' };
    }
    const storeRes = await readStoreGuarded('insurance.billing.manage', options);
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const orgId = store.selectedOrganizationId;

    const validation = validateBatchGuideInclusion({
      operatorId: input.operatorId,
      organizationId: orgId,
      guideIds: input.guideIds,
      guides: store.insuranceGuides ?? [],
      existingBatches: store.billingBatches ?? [],
    });
    if (!validation.valid) {
      return { ok: false, error: validation.errors.join(' ') };
    }

    const nowIso = new Date().toISOString();
    const todayIso = getTodayIsoDate(DEFAULT_LOCALE_CONFIG.defaultTimezone);
    const batchId = generateUuid();
    const seq = (store.billingBatches ?? []).filter((b) => b.organizationId === orgId).length + 1;
    const totalPresentedCents = validation.resolvedGuides.reduce(
      (sum, g) => sum + g.totalOperatorShareCents,
      0
    );

    const batch: BillingBatch = {
      id: batchId,
      organizationId: orgId,
      clinicId: store.selectedClinicId,
      batchCode: `LOTE-DEMO-${todayIso.slice(0, 4)}-${String(seq).padStart(3, '0')}`,
      operatorId: input.operatorId,
      providerContractId: input.providerContractId || validation.resolvedGuides[0]?.providerContractId,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      guideIds: validation.resolvedGuides.map((g) => g.id),
      totalPresentedCents,
      totalApprovedCents: 0,
      totalGlosaCents: 0,
      responsibleName: input.responsibleName.trim() || 'Faturamento Demo',
      createdDate: todayIso,
      status: 'validado',
      xmlPreparationVersion: 'TISS-PREP-DEMO-NO-XSD',
      notes: input.notes?.trim() || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const includedIds = new Set(batch.guideIds);
    const nextGuides = (store.insuranceGuides ?? []).map((g) =>
      includedIds.has(g.id)
        ? {
            ...g,
            batchId: batch.id,
            status: 'incluida_em_lote' as const,
            statusHistory: [
              ...g.statusHistory,
              {
                fromStatus: g.status,
                toStatus: 'incluida_em_lote' as const,
                changedAt: nowIso,
                changedByName: batch.responsibleName,
                reason: `Incluída no lote ${batch.batchCode}.`,
              },
            ],
            updatedAt: nowIso,
          }
        : g
    );

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      billingBatches: [...(store.billingBatches ?? []), batch],
      insuranceGuides: nextGuides,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: batch };
  },

  async registerBatchManualSubmission(
    input: {
      batchId: EntityId;
      submissionDate: string;
      submissionProtocol: string;
      submissionChannel: string;
      responsibleName: string;
    },
    options?: InsuranceWriteOptions
  ): Promise<RepositoryResult<BillingBatch>> {
    if (!isValidCivilDate(input.submissionDate)) {
      return { ok: false, error: 'Data de envio informada inválida.' };
    }
    if (!input.submissionProtocol.trim()) {
      return { ok: false, error: 'Informe o protocolo manual de envio.' };
    }
    const storeRes = await readStoreGuarded('insurance.billing.manage', options);
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const orgId = store.selectedOrganizationId;
    const existing = (store.billingBatches ?? []).find(
      (b) => b.id === input.batchId && b.organizationId === orgId
    );
    if (!existing) return { ok: false, error: 'Lote não encontrado.' };

    const nowIso = new Date().toISOString();
    const updatedBatch: BillingBatch = {
      ...existing,
      status: 'envio_informado',
      submissionDate: input.submissionDate,
      submissionProtocol: input.submissionProtocol.trim(),
      submissionChannel: input.submissionChannel.trim() || 'Portal da operadora (registro manual)',
      updatedAt: nowIso,
    };

    const guideSet = new Set(existing.guideIds);
    const nextGuides = (store.insuranceGuides ?? []).map((g) =>
      guideSet.has(g.id) && g.status !== 'cancelada'
        ? {
            ...g,
            status: 'envio_informado' as const,
            statusHistory: [
              ...g.statusHistory,
              {
                fromStatus: g.status,
                toStatus: 'envio_informado' as const,
                changedAt: nowIso,
                changedByName: input.responsibleName.trim() || 'Faturamento Demo',
                reason: `Envio manual registrado (${updatedBatch.submissionProtocol}).`,
              },
            ],
            updatedAt: nowIso,
          }
        : g
    );

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      billingBatches: (store.billingBatches ?? []).map((b) =>
        b.id === updatedBatch.id ? updatedBatch : b
      ),
      insuranceGuides: nextGuides,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updatedBatch };
  },

  async registerBatchManualReturn(
    input: {
      batchId: EntityId;
      responseDate: string;
      totalApprovedCents: MoneyCents;
      totalGlosaCents: MoneyCents;
      status: BillingBatchStatus;
      operatorResponseSummary: string;
      rejectionReasons?: string;
      responsibleName: string;
    },
    options?: InsuranceWriteOptions
  ): Promise<RepositoryResult<BillingBatch>> {
    const storeRes = await readStoreGuarded('insurance.billing.manage', options);
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const orgId = store.selectedOrganizationId;
    const existing = (store.billingBatches ?? []).find(
      (b) => b.id === input.batchId && b.organizationId === orgId
    );
    if (!existing) return { ok: false, error: 'Lote não encontrado.' };

    const nowIso = new Date().toISOString();
    const updated: BillingBatch = {
      ...existing,
      status: input.status,
      operatorResponseDate: input.responseDate,
      totalApprovedCents: Math.max(0, Math.round(input.totalApprovedCents)),
      totalGlosaCents: Math.max(0, Math.round(input.totalGlosaCents)),
      operatorResponseSummary: input.operatorResponseSummary.trim(),
      rejectionReasons: input.rejectionReasons?.trim() || undefined,
      updatedAt: nowIso,
    };

    const targetGuideStatus: GuideStatus =
      input.status === 'rejeitado'
        ? 'glosada'
        : input.totalGlosaCents > 0 && input.totalApprovedCents > 0
          ? 'parcialmente_glosada'
          : input.totalGlosaCents > 0
            ? 'glosada'
            : 'aprovada';

    const guideSet = new Set(existing.guideIds);
    const nextGuides = (store.insuranceGuides ?? []).map((g) =>
      guideSet.has(g.id) && g.status !== 'cancelada'
        ? {
            ...g,
            status: targetGuideStatus,
            statusHistory: [
              ...g.statusHistory,
              {
                fromStatus: g.status,
                toStatus: targetGuideStatus,
                changedAt: nowIso,
                changedByName: input.responsibleName.trim() || 'Faturamento Demo',
                reason: `Retorno manual do lote ${existing.batchCode}: ${input.operatorResponseSummary.trim()}`,
              },
            ],
            updatedAt: nowIso,
          }
        : g
    );

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      billingBatches: (store.billingBatches ?? []).map((b) => (b.id === updated.id ? updated : b)),
      insuranceGuides: nextGuides,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  buildBatchXmlPreparationPreview(snapshot: ClinicDataSnapshot, batchId: EntityId) {
    const batch = (snapshot.billingBatches ?? []).find((b) => b.id === batchId);
    if (!batch) return null;
    const guides = (snapshot.insuranceGuides ?? []).filter((g) => batch.guideIds.includes(g.id));
    const operator = (snapshot.insuranceOperators ?? []).find((o) => o.id === batch.operatorId);
    return buildTissXmlPreparationPreview({
      batch,
      guides,
      operator,
      settings: snapshot.insuranceSettings,
    });
  },

  // --------------------------------------------------------------------------
  // 018-H: GLOSAS E RECURSOS
  // --------------------------------------------------------------------------

  async recordGlosa(
    input: RecordGlosaInput,
    options?: InsuranceWriteOptions
  ): Promise<RepositoryResult<GlosaRecord>> {
    if (!input.reasonDescription.trim()) {
      return { ok: false, error: 'Informe o motivo da glosa registrada.' };
    }
    const storeRes = await readStoreGuarded('insurance.glosas.manage', options);
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const orgId = store.selectedOrganizationId;
    const guide = (store.insuranceGuides ?? []).find(
      (g) => g.id === input.guideId && g.organizationId === orgId
    );
    if (!guide) return { ok: false, error: 'Guia não encontrada na organização ativa.' };
    if (guide.status === 'cancelada') {
      return {
        ok: false,
        error: 'Não é possível registrar glosa em uma guia cancelada.',
      };
    }

    const item = guide.items.find((i) => i.id === input.guideItemId);
    if (!item) return { ok: false, error: 'Item da guia não encontrado.' };

    const breakdown = computeGlosaBreakdown(item.operatorShareCents, input.approvedValueCents);
    if (!breakdown.valid) return { ok: false, error: breakdown.error };
    if (breakdown.glosaValueCents <= 0) {
      return { ok: false, error: 'Para registrar glosa, o valor aprovado deve ser menor que o apresentado.' };
    }

    const nowIso = new Date().toISOString();
    const todayIso = getTodayIsoDate(DEFAULT_LOCALE_CONFIG.defaultTimezone);

    const glosa: GlosaRecord = {
      id: generateUuid(),
      organizationId: orgId,
      clinicId: guide.clinicId,
      operatorId: guide.operatorId,
      batchId: guide.batchId,
      guideId: guide.id,
      guideItemId: item.id,
      presentedValueCents: item.operatorShareCents,
      approvedValueCents: Math.round(input.approvedValueCents),
      glosaValueCents: breakdown.glosaValueCents,
      glosaQuantity: Math.max(1, Math.round(input.glosaQuantity ?? item.quantity)),
      reasonDescription: input.reasonDescription.trim(),
      verifiedGlosaCode: input.verifiedGlosaCode?.trim() || undefined,
      glosaCodeVerified: Boolean(input.glosaCodeVerified && input.verifiedGlosaCode?.trim()),
      glosaDate: input.glosaDate || todayIso,
      operatorResponse: input.operatorResponse?.trim() || undefined,
      appealDeadlineDate: input.appealDeadlineDate || addDaysToIsoDate(todayIso, 30),
      responsibleName: input.responsibleName.trim() || 'Faturamento Demo',
      recoveredValueCents: 0,
      definitiveGlosaCents: breakdown.glosaValueCents,
      status: 'aberta',
      // Regra inviolável: nunca transferir glosa automaticamente ao paciente
      transferredToPatient: false,
      notes: input.notes?.trim() || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const nextGuideStatus: GuideStatus =
      input.approvedValueCents === 0 ? 'glosada' : 'parcialmente_glosada';

    const nextGuides = (store.insuranceGuides ?? []).map((g) => {
      if (g.id !== guide.id) return g;
      return {
        ...g,
        items: g.items.map((it) =>
          it.id === item.id
            ? {
                ...it,
                approvedValueCents: Math.round(input.approvedValueCents),
                glosaValueCents: breakdown.glosaValueCents,
              }
            : it
        ),
        status: nextGuideStatus,
        statusHistory: [
          ...g.statusHistory,
          {
            fromStatus: g.status,
            toStatus: nextGuideStatus,
            changedAt: nowIso,
            changedByName: glosa.responsibleName,
            reason: `Glosa registrada: R$ ${(breakdown.glosaValueCents / 100).toFixed(2)} (${glosa.reasonDescription}).`,
          },
        ],
        updatedAt: nowIso,
      };
    });

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      glosaRecords: [...(store.glosaRecords ?? []), glosa],
      insuranceGuides: nextGuides,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: glosa };
  },

  async createGlosaAppeal(
    input: CreateGlosaAppealInput,
    options?: InsuranceWriteOptions
  ): Promise<RepositoryResult<GlosaAppeal>> {
    const storeRes = await readStoreGuarded('insurance.appeals.manage', options);
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const orgId = store.selectedOrganizationId;
    const glosa = (store.glosaRecords ?? []).find(
      (g) => g.id === input.glosaId && g.organizationId === orgId
    );
    if (!glosa) return { ok: false, error: 'Glosa não encontrada.' };
    if (
      glosa.status === 'recuperada_integralmente' ||
      glosa.status === 'glosa_definitiva'
    ) {
      return {
        ok: false,
        error: 'Não é possível abrir recurso para uma glosa já encerrada.',
      };
    }

    if (input.contestedValueCents <= 0 || input.contestedValueCents > glosa.glosaValueCents) {
      return {
        ok: false,
        error: 'Valor contestado deve ser positivo e não exceder o valor glosado original.',
      };
    }

    const nowIso = new Date().toISOString();
    const appeal: GlosaAppeal = {
      id: generateUuid(),
      organizationId: orgId,
      clinicId: glosa.clinicId,
      glosaId: glosa.id,
      guideId: glosa.guideId,
      operatorId: glosa.operatorId,
      contestedValueCents: Math.round(input.contestedValueCents),
      recoveredValueCents: 0,
      documentationSummary: input.documentationSummary.trim() || 'Documentação de recurso em preparação.',
      relatedDocumentIds: input.relatedDocumentIds ?? [],
      status: 'rascunho',
      history: [
        {
          status: 'rascunho',
          changedAt: nowIso,
          changedByName: input.responsibleName.trim() || 'Faturamento Demo',
          note: 'Recurso criado preservando valores originais da glosa.',
        },
      ],
      notes: input.notes?.trim() || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const nextGlosas = (store.glosaRecords ?? []).map((g) =>
      g.id === glosa.id ? { ...g, status: 'em_recurso' as const, updatedAt: nowIso } : g
    );

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      glosaAppeals: [...(store.glosaAppeals ?? []), appeal],
      glosaRecords: nextGlosas,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: appeal };
  },

  async updateGlosaAppealOutcome(
    input: {
      appealId: EntityId;
      status: GlosaAppealStatus;
      recoveredValueCents?: MoneyCents;
      protocolNumber?: string;
      submissionDate?: string;
      responseDate?: string;
      operatorDecisionNotes?: string;
      responsibleName: string;
    },
    options?: InsuranceWriteOptions
  ): Promise<RepositoryResult<{ appeal: GlosaAppeal; glosa: GlosaRecord }>> {
    const storeRes = await readStoreGuarded('insurance.appeals.manage', options);
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const orgId = store.selectedOrganizationId;
    const appeal = (store.glosaAppeals ?? []).find(
      (a) => a.id === input.appealId && a.organizationId === orgId
    );
    if (!appeal) return { ok: false, error: 'Recurso de glosa não encontrado.' };

    const glosa = (store.glosaRecords ?? []).find(
      (g) => g.id === appeal.glosaId && g.organizationId === orgId
    );
    if (!glosa) return { ok: false, error: 'Glosa vinculada não encontrada.' };

    const recovered = Math.round(input.recoveredValueCents ?? appeal.recoveredValueCents);
    const outcome = computeGlosaAppealOutcome({
      glosaValueCents: glosa.glosaValueCents,
      contestedValueCents: appeal.contestedValueCents,
      recoveredValueCents: recovered,
    });
    if (!outcome.valid) return { ok: false, error: outcome.error };

    const nowIso = new Date().toISOString();
    const updatedAppeal: GlosaAppeal = {
      ...appeal,
      status: input.status,
      recoveredValueCents: recovered,
      protocolNumber: input.protocolNumber?.trim() || appeal.protocolNumber,
      submissionDate: input.submissionDate || appeal.submissionDate,
      responseDate: input.responseDate || appeal.responseDate,
      operatorDecisionNotes: input.operatorDecisionNotes?.trim() || appeal.operatorDecisionNotes,
      history: [
        ...appeal.history,
        {
          status: input.status,
          changedAt: nowIso,
          changedByName: input.responsibleName.trim() || 'Faturamento Demo',
          note:
            input.operatorDecisionNotes?.trim() ||
            `Atualização para "${input.status}" (recuperado: R$ ${(recovered / 100).toFixed(2)}).`,
        },
      ],
      updatedAt: nowIso,
    };

    const nextGlosaStatus =
      input.status === 'aceito_integralmente'
        ? ('recuperada_integralmente' as const)
        : input.status === 'aceito_parcialmente'
          ? ('recuperada_parcialmente' as const)
          : input.status === 'negado' || input.status === 'encerrado'
            ? recovered > 0
              ? ('recuperada_parcialmente' as const)
              : ('glosa_definitiva' as const)
            : ('em_recurso' as const);

    const updatedGlosa: GlosaRecord = {
      ...glosa,
      recoveredValueCents: recovered,
      definitiveGlosaCents: outcome.definitiveGlosaCents,
      status: nextGlosaStatus,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      glosaAppeals: (store.glosaAppeals ?? []).map((a) =>
        a.id === updatedAppeal.id ? updatedAppeal : a
      ),
      glosaRecords: (store.glosaRecords ?? []).map((g) =>
        g.id === updatedGlosa.id ? updatedGlosa : g
      ),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: { appeal: updatedAppeal, glosa: updatedGlosa } };
  },

  // --------------------------------------------------------------------------
  // 018-I: CONTAS A RECEBER (ANTI-DUPLICIDADE), COPARTICIPAÇÃO E CONCILIAÇÃO
  // --------------------------------------------------------------------------

  async generateReceivableForGuideOrBatch(
    input: {
      targetKind: 'guia' | 'lote';
      targetId: EntityId;
      confirmed: boolean;
      dueDate?: string;
      installmentCount?: number;
      intervalDays?: number;
      notes?: string;
    },
    options?: InsuranceWriteOptions
  ): Promise<RepositoryResult<ReceivableTitle>> {
    if (!input.confirmed) {
      return {
        ok: false,
        error: 'Confirme explicitamente a geração do título a receber antes de prosseguir.',
      };
    }

    const installmentCount = Math.round(input.installmentCount ?? 1);
    if (!Number.isInteger(installmentCount) || installmentCount < 1 || installmentCount > 12) {
      return {
        ok: false,
        error: 'Quantidade de parcelas inválida (permitido de 1 a 12 parcelas).',
      };
    }
    const intervalDays = Math.max(1, Math.round(input.intervalDays ?? 30));

    const storeRes = await readStoreGuarded('insurance.reconciliation.manage', options);
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const orgId = store.selectedOrganizationId;
    const todayIso = getTodayIsoDate(DEFAULT_LOCALE_CONFIG.defaultTimezone);
    const nowIso = new Date().toISOString();

    const defaultCategory =
      (store.financialCategories ?? []).find(
        (c) => c.organizationId === orgId && c.kind === 'income' && c.active
      ) ?? (store.financialCategories ?? [])[0];
    if (!defaultCategory) {
      return { ok: false, error: 'Nenhuma categoria de receita disponível no módulo financeiro.' };
    }

    const buildInstallments = (
      amountCents: MoneyCents,
      firstDueDate: string
    ): ReceivableInstallment[] => {
      const amounts = allocateInstallmentsCents(amountCents, installmentCount);
      return amounts.map((amt, idx) => ({
        id: generateUuid(),
        installmentNumber: idx + 1,
        totalInstallments: installmentCount,
        dueDate: idx === 0 ? firstDueDate : addDaysToIsoDate(firstDueDate, idx * intervalDays),
        amountCents: amt,
        paidAmountCents: 0,
        status: 'aberto',
      }));
    };

    if (input.targetKind === 'guia') {
      const guide = (store.insuranceGuides ?? []).find(
        (g) => g.id === input.targetId && g.organizationId === orgId
      );
      if (!guide) return { ok: false, error: 'Guia não encontrada.' };

      // Política de reconhecimento financeiro (HT-BUG-013)
      const recognition = evaluateGuideReceivableEligibility(guide, store.glosaRecords ?? []);
      if (!recognition.eligible) {
        return { ok: false, error: recognition.error };
      }

      // Bloqueia duplicidade por guia OU se o lote pai já gerou título consolidado
      const duplicateByGuide = (store.receivableTitles ?? []).some(
        (t) =>
          t.organizationId === orgId &&
          t.status !== 'cancelada' &&
          !t.canceledAt &&
          t.origin === 'convenio_guia' &&
          t.insuranceGuideId === guide.id
      );
      if (guide.receivableTitleId || duplicateByGuide) {
        return {
          ok: false,
          error: `Duplicidade bloqueada: a guia ${guide.guideNumber} já possui título a receber ativo.`,
        };
      }
      if (guide.batchId) {
        const parentBatch = (store.billingBatches ?? []).find((b) => b.id === guide.batchId);
        if (parentBatch?.receivableTitleId) {
          return {
            ok: false,
            error: `Duplicidade bloqueada: o lote ${parentBatch.batchCode} desta guia já possui título a receber consolidado.`,
          };
        }
      }

      const operator = (store.insuranceOperators ?? []).find((o) => o.id === guide.operatorId);
      const amountCents = recognition.exigibleCents;

      const dueDate = input.dueDate || addDaysToIsoDate(todayIso, operator?.paymentTermDays ?? 30);
      if (!isValidCivilDate(dueDate)) {
        return { ok: false, error: 'Data de vencimento inválida.' };
      }

      const titleId = generateUuid();
      const installments = buildInstallments(amountCents, dueDate);
      const title: ReceivableTitle = {
        id: titleId,
        organizationId: orgId,
        clinicId: guide.clinicId,
        patientId: guide.patientId,
        professionalId: guide.executingProfessionalId,
        appointmentId: guide.appointmentId,
        insuranceOperatorId: guide.operatorId,
        insuranceGuideId: guide.id,
        categoryId: defaultCategory.id,
        origin: 'convenio_guia',
        description: `Convênio ${operator?.tradeName ?? 'Operadora'} — Guia ${guide.guideNumber}`,
        grossAmountCents: amountCents,
        discountCents: 0,
        additionCents: 0,
        netAmountCents: amountCents,
        issueDate: todayIso,
        competenceDate: guide.executionDate,
        dueDate,
        financialResponsibleName: operator?.tradeName,
        installments,
        status: deriveReceivableTitleStatus(installments, false, todayIso),
        notes:
          input.notes?.trim() ||
          `Título gerado a partir da guia ${guide.guideNumber} (valor exigível: R$ ${(amountCents / 100).toFixed(2)}; apresentado: R$ ${(recognition.presentedCents / 100).toFixed(2)}; coparticipação separada).`,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      const saveRes = await clinicStoreRepository.saveStore({
        ...store,
        receivableTitles: [...(store.receivableTitles ?? []), title],
        receivableInstallments: [...(store.receivableInstallments ?? []), ...installments],
        insuranceGuides: (store.insuranceGuides ?? []).map((g) =>
          g.id === guide.id ? { ...g, receivableTitleId: title.id, updatedAt: nowIso } : g
        ),
      });
      if (!saveRes.ok) return { ok: false, error: saveRes.error };
      return { ok: true, data: title };
    }

    // Geração por lote (HT-BUG-013)
    const batch = (store.billingBatches ?? []).find(
      (b) => b.id === input.targetId && b.organizationId === orgId
    );
    if (!batch) return { ok: false, error: 'Lote não encontrado.' };

    const batchGuides = (store.insuranceGuides ?? []).filter(
      (g) => g.organizationId === orgId && batch.guideIds.includes(g.id)
    );
    const batchRecognition = evaluateBatchReceivableEligibility(
      batch,
      batchGuides,
      store.glosaRecords ?? []
    );
    if (!batchRecognition.eligible) {
      return { ok: false, error: batchRecognition.error };
    }

    const duplicateBatchTitle = (store.receivableTitles ?? []).some(
      (t) =>
        t.organizationId === orgId &&
        t.status !== 'cancelada' &&
        !t.canceledAt &&
        t.origin === 'convenio_lote' &&
        t.billingBatchId === batch.id
    );
    if (batch.receivableTitleId || duplicateBatchTitle) {
      return {
        ok: false,
        error: `Duplicidade bloqueada: o lote ${batch.batchCode} já possui título a receber ativo.`,
      };
    }

    // Impede dupla receita caso alguma guia do lote já tenha título individual
    const conflictingGuide = (store.insuranceGuides ?? []).find(
      (g) => batch.guideIds.includes(g.id) && Boolean(g.receivableTitleId)
    );
    if (conflictingGuide) {
      return {
        ok: false,
        error: `Duplicidade bloqueada: a guia ${conflictingGuide.guideNumber} deste lote já possui título individual.`,
      };
    }

    const operator = (store.insuranceOperators ?? []).find((o) => o.id === batch.operatorId);
    const amountCents = batchRecognition.exigibleCents;

    const dueDate = input.dueDate || addDaysToIsoDate(todayIso, operator?.paymentTermDays ?? 30);
    if (!isValidCivilDate(dueDate)) {
      return { ok: false, error: 'Data de vencimento inválida.' };
    }

    const titleId = generateUuid();
    const installments = buildInstallments(amountCents, dueDate);
    const title: ReceivableTitle = {
      id: titleId,
      organizationId: orgId,
      clinicId: batch.clinicId,
      insuranceOperatorId: batch.operatorId,
      billingBatchId: batch.id,
      categoryId: defaultCategory.id,
      origin: 'convenio_lote',
      description: `Convênio ${operator?.tradeName ?? 'Operadora'} — Lote ${batch.batchCode}`,
      grossAmountCents: amountCents,
      discountCents: 0,
      additionCents: 0,
      netAmountCents: amountCents,
      issueDate: todayIso,
      competenceDate: batch.periodEnd,
      dueDate,
      financialResponsibleName: operator?.tradeName,
      installments,
      status: deriveReceivableTitleStatus(installments, false, todayIso),
      notes:
        input.notes?.trim() ||
        `Título consolidado do lote ${batch.batchCode} (valor exigível: R$ ${(amountCents / 100).toFixed(2)}; apresentado: R$ ${(batchRecognition.presentedCents / 100).toFixed(2)}).`,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      receivableTitles: [...(store.receivableTitles ?? []), title],
      receivableInstallments: [...(store.receivableInstallments ?? []), ...installments],
      billingBatches: (store.billingBatches ?? []).map((b) =>
        b.id === batch.id ? { ...b, receivableTitleId: title.id, updatedAt: nowIso } : b
      ),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: title };
  },

  /**
   * 018-I Seção 34 + HT-BUG-013: Gera título de coparticipação estritamente da parcela do paciente
   * (sem duplicar parcela da operadora, bloqueando guias canceladas/não realizadas/com pendência
   * e exigindo fundamento contratual registrado + confirmação).
   */
  async generatePatientCopaymentReceivable(
    input: {
      guideId: EntityId;
      contractualBasis: string;
      confirmed: boolean;
      dueDate?: string;
    },
    options?: InsuranceWriteOptions
  ): Promise<RepositoryResult<ReceivableTitle>> {
    if (!input.confirmed) {
      return { ok: false, error: 'Confirme explicitamente a cobrança de coparticipação do paciente.' };
    }
    if (!input.contractualBasis.trim()) {
      return {
        ok: false,
        error: 'Informe o fundamento contratual registrado para cobrança de coparticipação.',
      };
    }

    const storeRes = await readStoreGuarded('insurance.reconciliation.manage', options);
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const orgId = store.selectedOrganizationId;
    const guide = (store.insuranceGuides ?? []).find(
      (g) => g.id === input.guideId && g.organizationId === orgId
    );
    if (!guide) return { ok: false, error: 'Guia não encontrada.' };

    const copayCheck = evaluateCopaymentReceivableEligibility(guide);
    if (!copayCheck.eligible) {
      return { ok: false, error: copayCheck.error };
    }

    const duplicateCopay = (store.receivableTitles ?? []).some(
      (t) =>
        t.organizationId === orgId &&
        t.status !== 'cancelada' &&
        !t.canceledAt &&
        t.origin === 'convenio_coparticipacao' &&
        t.insuranceGuideId === guide.id
    );
    if (guide.patientCopaymentReceivableId || duplicateCopay) {
      return {
        ok: false,
        error: 'Duplicidade bloqueada: a coparticipação desta guia já possui título financeiro.',
      };
    }

    const defaultCategory =
      (store.financialCategories ?? []).find(
        (c) => c.organizationId === orgId && c.kind === 'income' && c.active
      ) ?? (store.financialCategories ?? [])[0];
    if (!defaultCategory) {
      return { ok: false, error: 'Categoria financeira de receita não encontrada.' };
    }

    const todayIso = getTodayIsoDate(DEFAULT_LOCALE_CONFIG.defaultTimezone);
    const nowIso = new Date().toISOString();
    const dueDate = input.dueDate || addDaysToIsoDate(todayIso, 7);
    const patient = store.patients.find((p) => p.id === guide.patientId);

    const inst: ReceivableInstallment = {
      id: generateUuid(),
      installmentNumber: 1,
      totalInstallments: 1,
      dueDate,
      amountCents: copayCheck.copaymentCents,
      paidAmountCents: 0,
      status: 'aberto',
    };
    const title: ReceivableTitle = {
      id: generateUuid(),
      organizationId: orgId,
      clinicId: guide.clinicId,
      patientId: guide.patientId,
      professionalId: guide.executingProfessionalId,
      insuranceOperatorId: guide.operatorId,
      insuranceGuideId: guide.id,
      categoryId: defaultCategory.id,
      origin: 'convenio_coparticipacao',
      description: `Coparticipação paciente — Guia ${guide.guideNumber}`,
      grossAmountCents: copayCheck.copaymentCents,
      discountCents: 0,
      additionCents: 0,
      netAmountCents: copayCheck.copaymentCents,
      issueDate: todayIso,
      competenceDate: guide.executionDate,
      dueDate,
      financialResponsibleName: patient?.fullName,
      installments: [inst],
      status: 'aberto',
      notes: `Fundamento contratual: ${input.contractualBasis.trim()}`,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      receivableTitles: [...(store.receivableTitles ?? []), title],
      receivableInstallments: [...(store.receivableInstallments ?? []), inst],
      insuranceGuides: (store.insuranceGuides ?? []).map((g) =>
        g.id === guide.id
          ? { ...g, patientCopaymentReceivableId: title.id, updatedAt: nowIso }
          : g
      ),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: title };
  },

  async recordReconciliation(
    input: RecordInsuranceReconciliationInput,
    options?: InsuranceWriteOptions
  ): Promise<RepositoryResult<InsuranceReconciliationRecord>> {
    const retentionCents = Math.round(input.retentionCents ?? 0);
    const contractualDiscountCents = Math.round(input.contractualDiscountCents ?? 0);
    const glosaCents = Math.round(input.glosaCents ?? 0);
    const unidentifiedValueCents = Math.round(input.unidentifiedValueCents ?? 0);
    const reversalCents = Math.round(input.reversalCents ?? 0);
    const depositedValueCents = Math.round(input.depositedValueCents);
    const expectedValueCents = Math.round(input.expectedValueCents);
    const approvedValueCents = Math.round(input.approvedValueCents);

    if (retentionCents > 0 && !input.retentionJustification?.trim()) {
      return {
        ok: false,
        error: 'Documente a justificativa/origem da retenção financeira para distingui-la de glosa.',
      };
    }

    const storeRes = await readStoreGuarded('insurance.reconciliation.manage', options);
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const orgId = store.selectedOrganizationId;
    const nowIso = new Date().toISOString();
    const todayIso = getTodayIsoDate(DEFAULT_LOCALE_CONFIG.defaultTimezone);
    const reconDate = input.reconciliationDate || todayIso;

    if (!isValidCivilDate(reconDate)) {
      return { ok: false, error: 'Data de conciliação inválida.' };
    }

    const operator = (store.insuranceOperators ?? []).find(
      (o) => o.id === input.operatorId && o.organizationId === orgId
    );
    if (!operator) return { ok: false, error: 'Operadora incompatível com a organização ativa.' };

    // Validação rigorosa de vínculos entre operadora, lote, guia, item e título financeiro (HT-BUG-012)
    let linkedBatch: BillingBatch | undefined;
    if (input.batchId) {
      linkedBatch = (store.billingBatches ?? []).find(
        (b) => b.id === input.batchId && b.organizationId === orgId
      );
      if (!linkedBatch) {
        return { ok: false, error: 'Lote vinculado à conciliação não encontrado na organização ativa.' };
      }
      if (linkedBatch.operatorId !== operator.id) {
        return {
          ok: false,
          error: `Lote ${linkedBatch.batchCode} pertence a outra operadora de convênio.`,
        };
      }
    }

    let linkedGuide: InsuranceGuide | undefined;
    if (input.guideId) {
      linkedGuide = (store.insuranceGuides ?? []).find(
        (g) => g.id === input.guideId && g.organizationId === orgId
      );
      if (!linkedGuide) {
        return { ok: false, error: 'Guia vinculada à conciliação não encontrada na organização ativa.' };
      }
      if (linkedGuide.operatorId !== operator.id) {
        return {
          ok: false,
          error: `Guia ${linkedGuide.guideNumber} pertence a outra operadora de convênio.`,
        };
      }
      if (
        linkedBatch &&
        linkedGuide.batchId !== linkedBatch.id &&
        !linkedBatch.guideIds.includes(linkedGuide.id)
      ) {
        return {
          ok: false,
          error: `Guia ${linkedGuide.guideNumber} não pertence ao lote ${linkedBatch.batchCode}.`,
        };
      }
    }

    if (input.guideItemId) {
      if (!linkedGuide) {
        return {
          ok: false,
          error: 'Informe a guia correspondente para conciliar um item específico.',
        };
      }
      const itemExists = linkedGuide.items.some((it) => it.id === input.guideItemId);
      if (!itemExists) {
        return {
          ok: false,
          error: `Item ${input.guideItemId} não pertence à guia ${linkedGuide.guideNumber}.`,
        };
      }
    }

    let linkedTitle: ReceivableTitle | undefined;
    if (input.receivableTitleId) {
      linkedTitle = (store.receivableTitles ?? []).find(
        (t) => t.id === input.receivableTitleId && t.organizationId === orgId
      );
      if (!linkedTitle) {
        return {
          ok: false,
          error: 'Título a receber vinculado não encontrado na organização ativa.',
        };
      }
      if (linkedTitle.status === 'cancelada' || linkedTitle.canceledAt) {
        return {
          ok: false,
          error: 'Não é permitido conciliar um título a receber cancelado.',
        };
      }
      if (linkedTitle.origin !== 'convenio_guia' && linkedTitle.origin !== 'convenio_lote') {
        return {
          ok: false,
          error:
            'A conciliação de convênio só pode ser vinculada a títulos de operadora (guia ou lote), nunca a títulos particulares ou de coparticipação.',
        };
      }
      if (linkedTitle.insuranceOperatorId !== operator.id) {
        return {
          ok: false,
          error:
            'Título a receber incompatível: pertence a outra operadora de convênio.',
        };
      }
      if (
        linkedGuide &&
        linkedTitle.insuranceGuideId &&
        linkedTitle.insuranceGuideId !== linkedGuide.id
      ) {
        return {
          ok: false,
          error: 'Título a receber vinculado pertence a outra guia.',
        };
      }
      if (
        linkedBatch &&
        linkedTitle.billingBatchId &&
        linkedTitle.billingBatchId !== linkedBatch.id
      ) {
        return {
          ok: false,
          error: 'Título a receber vinculado pertence a outro lote.',
        };
      }
      if (
        linkedGuide &&
        linkedTitle.origin === 'convenio_lote' &&
        linkedTitle.billingBatchId &&
        linkedGuide.batchId !== linkedTitle.billingBatchId
      ) {
        return {
          ok: false,
          error: 'Guia informada não pertence ao lote do título a receber selecionado.',
        };
      }
    }

    if (input.reversedReconciliationId) {
      const origRec = (store.insuranceReconciliations ?? []).find(
        (r) =>
          r.id === input.reversedReconciliationId &&
          r.organizationId === orgId &&
          r.operatorId === operator.id
      );
      if (!origRec) {
        return {
          ok: false,
          error: 'Conciliação original de referência para estorno não encontrada para esta operadora.',
        };
      }
    }

    // Exige conta financeira ativa sempre que houver depósito efetivo ou estorno de caixa (HT-BUG-012)
    let financialAccount = undefined;
    if (depositedValueCents > 0 || reversalCents > 0) {
      if (!input.financialAccountId?.trim()) {
        return {
          ok: false,
          error:
            'Selecione a conta financeira de destino/origem para registrar o depósito recebido ou estorno em caixa.',
        };
      }
      financialAccount = (store.financialAccounts ?? []).find(
        (a) =>
          a.id === input.financialAccountId &&
          a.organizationId === orgId &&
          a.active
      );
      if (!financialAccount) {
        return {
          ok: false,
          error: 'Conta financeira selecionada não encontrada ou inativa na organização ativa.',
        };
      }
    } else if (input.financialAccountId?.trim()) {
      financialAccount = (store.financialAccounts ?? []).find(
        (a) => a.id === input.financialAccountId && a.organizationId === orgId
      );
      if (!financialAccount) {
        return { ok: false, error: 'Conta financeira incompatível com a organização ativa.' };
      }
    }

    const paymentMethod =
      (input.paymentMethodId
        ? (store.paymentMethods ?? []).find(
            (pm) => pm.id === input.paymentMethodId && pm.organizationId === orgId
          )
        : undefined) ??
      (store.paymentMethods ?? []).find(
        (pm) =>
          pm.organizationId === orgId &&
          pm.active &&
          (pm.kind === 'transferencia' || pm.kind === 'pix' || pm.kind === 'boleto')
      ) ??
      (store.paymentMethods ?? []).find((pm) => pm.organizationId === orgId && pm.active) ??
      (store.paymentMethods ?? [])[0];

    const balance = computeReconciliationBalance({
      approvedValueCents,
      depositedValueCents,
      retentionCents,
      contractualDiscountCents,
      glosaCents,
      reversalCents,
    });
    if (!balance.valid) return { ok: false, error: balance.error };

    // Idempotência para impedir conciliações duplicadas (HT-BUG-012)
    const normalizedIdempotencyKey = input.idempotencyKey?.trim() || undefined;
    const existingRecons = (store.insuranceReconciliations ?? []).filter(
      (r) => r.organizationId === orgId
    );

    if (normalizedIdempotencyKey) {
      const duplicateByKey = existingRecons.some(
        (r) => r.idempotencyKey === normalizedIdempotencyKey
      );
      if (duplicateByKey) {
        return {
          ok: false,
          error: `Conciliação duplicada bloqueada pela chave de idempotência "${normalizedIdempotencyKey}".`,
        };
      }
    } else {
      const duplicateByPayload = existingRecons.some(
        (r) =>
          !r.idempotencyKey &&
          r.operatorId === operator.id &&
          r.targetKind === input.targetKind &&
          (r.batchId ?? '') === (input.batchId ?? '') &&
          (r.guideId ?? '') === (input.guideId ?? '') &&
          (r.guideItemId ?? '') === (input.guideItemId ?? '') &&
          (r.receivableTitleId ?? '') === (input.receivableTitleId ?? '') &&
          r.reconciliationDate === reconDate &&
          r.depositedValueCents === depositedValueCents &&
          r.retentionCents === retentionCents &&
          r.contractualDiscountCents === contractualDiscountCents &&
          r.glosaCents === glosaCents &&
          r.reversalCents === reversalCents &&
          r.divergenceType === input.divergenceType &&
          (r.notes ?? '') === (input.notes?.trim() ?? '')
      );
      if (duplicateByPayload) {
        return {
          ok: false,
          error:
            'Conciliação duplicada bloqueada: já existe lançamento idêntico para esta operação. Informe uma chave de idempotência distinta caso se trate de um novo lançamento.',
        };
      }
    }

    // Valida limite de estorno sobre título já liquidado quando for estorno puro
    if (linkedTitle && reversalCents > 0 && depositedValueCents === 0) {
      const totalPaidBefore = linkedTitle.installments.reduce((s, i) => s + i.paidAmountCents, 0);
      if (reversalCents > totalPaidBefore) {
        return {
          ok: false,
          error: `Valor de estorno (R$ ${(reversalCents / 100).toFixed(2)}) excede o saldo já liquidado do título (R$ ${(totalPaidBefore / 100).toFixed(2)}).`,
        };
      }
    }

    const recordId = generateUuid();
    const responsibleName = input.responsibleName.trim() || 'Financeiro Demo';
    const createdReceipts: ReceiptRecord[] = [];
    const createdMovements: FinancialMovement[] = [];
    let createdReversal: FinancialReversal | undefined;
    let updatedReceipts = [...(store.receiptRecords ?? [])];
    let updatedReceivables = [...(store.receivableTitles ?? [])];
    let allocations: ReconciliationInstallmentAllocation[] = [];
    let finalSurplusCents = balance.surplusCents;
    let finalOutstandingCents = balance.outstandingBalanceCents;
    const nonCashSettlementCents = retentionCents + contractualDiscountCents;

    if (linkedTitle) {
      let workingInstallments = [...linkedTitle.installments];

      // 1) Aplica depósito efetivo + liquidação documental não-caixa (retenções/descontos) distribuídos entre parcelas
      if (depositedValueCents > 0 || nonCashSettlementCents > 0) {
        const allocRes = allocateSettlementAcrossInstallments({
          installments: workingInstallments,
          cashCents: depositedValueCents,
          nonCashCents: nonCashSettlementCents,
          paymentDate: reconDate,
          todayIso,
        });
        workingInstallments = allocRes.updatedInstallments;
        allocations = allocRes.allocations;
        finalSurplusCents = allocRes.unallocatedCashSurplusCents;

        // Gera ReceiptRecord + FinancialMovement APENAS para o caixa efetivamente recebido (nunca retenção/desconto/glosa!)
        if (depositedValueCents > 0 && financialAccount) {
          for (const alloc of allocations) {
            if (alloc.cashAppliedCents <= 0) continue;
            const receiptId = generateUuid();
            const receipt: ReceiptRecord = {
              id: receiptId,
              organizationId: orgId,
              clinicId: linkedTitle.clinicId,
              receivableTitleId: linkedTitle.id,
              installmentId: alloc.installmentId,
              paymentMethodId: paymentMethod?.id ?? 'pm-demo-transfer',
              financialAccountId: financialAccount.id,
              receivedAt: reconDate,
              grossAmountCents: alloc.cashAppliedCents,
              feeCents: 0,
              netAmountCents: alloc.cashAppliedCents,
              isCardPendingSettlement: false,
              reversedAmountCents: 0,
              notes:
                alloc.nonCashAppliedCents > 0
                  ? `Conciliação convênio ${operator.tradeName} (caixa R$ ${(alloc.cashAppliedCents / 100).toFixed(2)}; retenção/desconto documental R$ ${(alloc.nonCashAppliedCents / 100).toFixed(2)} sem entrada de caixa).`
                  : `Conciliação convênio ${operator.tradeName} — Parc. ${alloc.installmentNumber}/${workingInstallments.length}.`,
              recordedByName: responsibleName,
              createdAt: nowIso,
              updatedAt: nowIso,
            };
            createdReceipts.push(receipt);

            const mov: FinancialMovement = {
              id: generateUuid(),
              organizationId: orgId,
              clinicId: linkedTitle.clinicId,
              accountId: financialAccount.id,
              direction: 'in',
              origin: 'recebimento',
              amountCents: alloc.cashAppliedCents,
              occurredAt: reconDate,
              competenceDate: linkedTitle.competenceDate,
              categoryId: linkedTitle.categoryId,
              costCenterId: linkedTitle.costCenterId,
              patientId: linkedTitle.patientId,
              professionalId: linkedTitle.professionalId,
              paymentMethodId: paymentMethod?.id,
              sourceType: 'receipt',
              sourceId: receiptId,
              description: `Recebimento convênio ${operator.tradeName} (${alloc.installmentNumber}/${workingInstallments.length}) — ${linkedTitle.description}`,
              isTransfer: false,
              isReversal: false,
              affectsOperationalResult: true,
              recordedByName: responsibleName,
              createdAt: nowIso,
              updatedAt: nowIso,
            };
            createdMovements.push(mov);
          }

          if (allocRes.unallocatedCashSurplusCents > 0) {
            createdMovements.push({
              id: generateUuid(),
              organizationId: orgId,
              clinicId: linkedTitle.clinicId,
              accountId: financialAccount.id,
              direction: 'in',
              origin: 'recebimento',
              amountCents: allocRes.unallocatedCashSurplusCents,
              occurredAt: reconDate,
              competenceDate: linkedTitle.competenceDate,
              categoryId: linkedTitle.categoryId,
              costCenterId: linkedTitle.costCenterId,
              paymentMethodId: paymentMethod?.id,
              sourceType: 'insurance_reconciliation_surplus',
              sourceId: recordId,
              description: `Excedente em depósito de convênio ${operator.tradeName} — ${linkedTitle.description}`,
              isTransfer: false,
              isReversal: false,
              affectsOperationalResult: true,
              recordedByName: responsibleName,
              createdAt: nowIso,
              updatedAt: nowIso,
            });
          }
        }
      }

      // 2) Aplica estorno preservando histórico e lançando movimento compensatório de saída
      if (reversalCents > 0 && financialAccount) {
        const revRes = reverseSettlementAcrossInstallments({
          installments: workingInstallments,
          reversalAmountCents: reversalCents,
          todayIso,
        });
        workingInstallments = revRes.updatedInstallments;

        const reversalId = generateUuid();
        const revMovementId = generateUuid();
        const revReason =
          input.notes?.trim() ||
          `Estorno registrado na conciliação de convênio ${operator.tradeName}.`;

        createdMovements.push({
          id: revMovementId,
          organizationId: orgId,
          clinicId: linkedTitle.clinicId,
          accountId: financialAccount.id,
          direction: 'out',
          origin: 'estorno',
          amountCents: reversalCents,
          occurredAt: reconDate,
          competenceDate: linkedTitle.competenceDate,
          categoryId: linkedTitle.categoryId,
          costCenterId: linkedTitle.costCenterId,
          patientId: linkedTitle.patientId,
          professionalId: linkedTitle.professionalId,
          paymentMethodId: paymentMethod?.id,
          sourceType: 'reversal',
          sourceId: reversalId,
          description: `Estorno convênio ${operator.tradeName} — ${linkedTitle.description}`,
          justification: revReason,
          isTransfer: false,
          isReversal: true,
          affectsOperationalResult: true,
          recordedByName: responsibleName,
          createdAt: nowIso,
          updatedAt: nowIso,
        });

        // Atualiza saldo estornado nos recebimentos vinculados ao título preservando histórico
        let remainingToMarkReversed = reversalCents;
        const candidateReceiptIds = [
          ...createdReceipts.map((r) => r.id),
          ...updatedReceipts
            .filter((r) => r.receivableTitleId === linkedTitle!.id && r.organizationId === orgId)
            .map((r) => r.id),
        ];
        const primaryTargetReceiptId = candidateReceiptIds[0] ?? linkedTitle.id;

        for (let i = 0; i < createdReceipts.length && remainingToMarkReversed > 0; i++) {
          const r = createdReceipts[i]!;
          const avail = Math.max(0, r.netAmountCents - r.reversedAmountCents);
          if (avail <= 0) continue;
          const delta = Math.min(avail, remainingToMarkReversed);
          createdReceipts[i] = { ...r, reversedAmountCents: r.reversedAmountCents + delta, updatedAt: nowIso };
          remainingToMarkReversed -= delta;
        }
        updatedReceipts = updatedReceipts.map((r) => {
          if (
            remainingToMarkReversed <= 0 ||
            r.receivableTitleId !== linkedTitle!.id ||
            r.organizationId !== orgId
          ) {
            return r;
          }
          const avail = Math.max(0, r.netAmountCents - r.reversedAmountCents);
          if (avail <= 0) return r;
          const delta = Math.min(avail, remainingToMarkReversed);
          remainingToMarkReversed -= delta;
          return { ...r, reversedAmountCents: r.reversedAmountCents + delta, updatedAt: nowIso };
        });

        createdReversal = {
          id: reversalId,
          organizationId: orgId,
          clinicId: linkedTitle.clinicId,
          targetType: 'receipt',
          targetId: primaryTargetReceiptId,
          accountId: financialAccount.id,
          amountCents: reversalCents,
          reversedAt: reconDate,
          reason: revReason,
          compensatingMovementId: revMovementId,
          recordedByName: responsibleName,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
      }

      const nextTitleStatus = deriveReceivableTitleStatus(workingInstallments, false, todayIso);
      finalOutstandingCents = workingInstallments.reduce(
        (sum, inst) => sum + Math.max(0, inst.amountCents - inst.paidAmountCents),
        0
      );

      updatedReceivables = updatedReceivables.map((t) =>
        t.id === linkedTitle!.id
          ? {
              ...t,
              installments: workingInstallments,
              status: nextTitleStatus,
              updatedAt: nowIso,
            }
          : t
      );
    } else {
      // Conciliação sem título vinculado ainda registra movimentação de caixa real para depósito/estorno
      if (depositedValueCents > 0 && financialAccount) {
        createdMovements.push({
          id: generateUuid(),
          organizationId: orgId,
          clinicId: store.selectedClinicId,
          accountId: financialAccount.id,
          direction: 'in',
          origin: 'recebimento',
          amountCents: depositedValueCents,
          occurredAt: reconDate,
          competenceDate: reconDate,
          paymentMethodId: paymentMethod?.id,
          sourceType: 'insurance_reconciliation',
          sourceId: recordId,
          description: `Depósito convênio ${operator.tradeName} (conciliação avulsa)`,
          isTransfer: false,
          isReversal: false,
          affectsOperationalResult: true,
          recordedByName: responsibleName,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }
      if (reversalCents > 0 && financialAccount) {
        const reversalId = generateUuid();
        const revMovementId = generateUuid();
        const revReason =
          input.notes?.trim() ||
          `Estorno registrado na conciliação de convênio ${operator.tradeName}.`;

        createdMovements.push({
          id: revMovementId,
          organizationId: orgId,
          clinicId: store.selectedClinicId,
          accountId: financialAccount.id,
          direction: 'out',
          origin: 'estorno',
          amountCents: reversalCents,
          occurredAt: reconDate,
          competenceDate: reconDate,
          paymentMethodId: paymentMethod?.id,
          sourceType: 'reversal',
          sourceId: reversalId,
          description: `Estorno convênio ${operator.tradeName} (conciliação avulsa)`,
          justification: revReason,
          isTransfer: false,
          isReversal: true,
          affectsOperationalResult: true,
          recordedByName: responsibleName,
          createdAt: nowIso,
          updatedAt: nowIso,
        });

        createdReversal = {
          id: reversalId,
          organizationId: orgId,
          clinicId: store.selectedClinicId,
          targetType: 'receipt',
          targetId: input.reversedReconciliationId ?? recordId,
          accountId: financialAccount.id,
          amountCents: reversalCents,
          reversedAt: reconDate,
          reason: revReason,
          compensatingMovementId: revMovementId,
          recordedByName: responsibleName,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
      }
    }

    const record: InsuranceReconciliationRecord = {
      id: recordId,
      organizationId: orgId,
      clinicId: store.selectedClinicId,
      operatorId: operator.id,
      targetKind: input.targetKind,
      batchId: input.batchId || undefined,
      guideId: input.guideId || undefined,
      guideItemId: input.guideItemId || undefined,
      receivableTitleId: input.receivableTitleId || undefined,
      receiptRecordId: createdReceipts[0]?.id,
      receiptRecordIds: createdReceipts.length > 0 ? createdReceipts.map((r) => r.id) : undefined,
      financialAccountId: financialAccount?.id,
      paymentMethodId: paymentMethod?.id,
      financialMovementIds:
        createdMovements.length > 0 ? createdMovements.map((m) => m.id) : undefined,
      financialReversalId: createdReversal?.id,
      reversedReconciliationId: input.reversedReconciliationId || undefined,
      idempotencyKey: normalizedIdempotencyKey,
      settledInstallmentAllocations: allocations.length > 0 ? allocations : undefined,
      expectedValueCents,
      approvedValueCents,
      depositedValueCents,
      retentionCents,
      contractualDiscountCents,
      glosaCents,
      surplusCents: finalSurplusCents,
      unidentifiedValueCents,
      reversalCents,
      outstandingBalanceCents: finalOutstandingCents,
      divergenceType: input.divergenceType,
      retentionJustification: input.retentionJustification?.trim() || undefined,
      reconciliationDate: reconDate,
      responsibleName,
      notes: input.notes?.trim() || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    // Atualiza a situação da guia vinculada com base no saldo real pós-conciliação/estorno (HT-BUG-011 & HT-BUG-012)
    const nextGuides = linkedGuide
      ? (store.insuranceGuides ?? []).map((g) => {
          if (g.id !== linkedGuide!.id || g.organizationId !== orgId) return g;
          if (
            finalOutstandingCents === 0 &&
            (depositedValueCents > 0 || nonCashSettlementCents > 0) &&
            reversalCents === 0
          ) {
            return {
              ...g,
              status: 'conciliada' as const,
              versionNumber: g.versionNumber + 1,
              statusHistory: [
                ...g.statusHistory,
                {
                  fromStatus: g.status,
                  toStatus: 'conciliada' as const,
                  changedAt: nowIso,
                  changedByName: responsibleName,
                  reason: `Conciliação financeira integral (caixa R$ ${(depositedValueCents / 100).toFixed(2)}, retenção documental R$ ${(retentionCents / 100).toFixed(2)}, desconto R$ ${(contractualDiscountCents / 100).toFixed(2)}).`,
                },
              ],
              updatedAt: nowIso,
            };
          }
          if (reversalCents > 0 && finalOutstandingCents > 0 && (g.status === 'conciliada' || g.status === 'paga')) {
            const revertedStatus: GuideStatus = g.batchId ? 'aprovada' : 'pronta_para_faturamento';
            return {
              ...g,
              status: revertedStatus,
              versionNumber: g.versionNumber + 1,
              statusHistory: [
                ...g.statusHistory,
                {
                  fromStatus: g.status,
                  toStatus: revertedStatus,
                  changedAt: nowIso,
                  changedByName: responsibleName,
                  reason: `Reabertura de saldo por estorno financeiro (R$ ${(reversalCents / 100).toFixed(2)}). Saldo pendente: R$ ${(finalOutstandingCents / 100).toFixed(2)}.`,
                },
              ],
              updatedAt: nowIso,
            };
          }
          return g;
        })
      : (store.insuranceGuides ?? []);

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      insuranceReconciliations: [...(store.insuranceReconciliations ?? []), record],
      receivableTitles: updatedReceivables,
      receivableInstallments: updatedReceivables.flatMap((t) => t.installments),
      receiptRecords: [...createdReceipts, ...updatedReceipts],
      financialMovements: [...createdMovements, ...(store.financialMovements ?? [])],
      financialReversals: createdReversal
        ? [createdReversal, ...(store.financialReversals ?? [])]
        : (store.financialReversals ?? []),
      insuranceGuides: nextGuides,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: record };
  },

  // --------------------------------------------------------------------------
  // 018-J: 14 RELATÓRIOS CSV SEGUROS (PROTEÇÃO CONTRA INJEÇÃO DE FÓRMULAS)
  // --------------------------------------------------------------------------

  exportInsuranceReportCsv(
    snapshot: ClinicDataSnapshot,
    kind: InsuranceReportKind
  ): { filename: string; csvContent: string; rowCount: number } {
    const todayIso = getTodayIsoDate(DEFAULT_LOCALE_CONFIG.defaultTimezone);
    const opById = new Map((snapshot.insuranceOperators ?? []).map((o) => [o.id, o]));
    const planById = new Map((snapshot.insurancePlans ?? []).map((p) => [p.id, p]));
    const patientById = new Map(snapshot.patients.map((p) => [p.id, p]));
    const procById = new Map((snapshot.procedures ?? []).map((p) => [p.id, p]));
    const guideById = new Map((snapshot.insuranceGuides ?? []).map((g) => [g.id, g]));

    const money = (cents: MoneyCents) => (cents / 100).toFixed(2).replace('.', ',');

    let headers: string[] = [];
    let rows: (string | number | boolean | null | undefined)[][] = [];

    switch (kind) {
      case 'operadoras':
        headers = ['Nome Comercial', 'Razão Social', 'Registro ANS (não verificado)', 'Categoria', 'Prazo Pagamento (dias)', 'Prazo Apresentação (dias)', 'Situação'];
        rows = (snapshot.insuranceOperators ?? []).map((o) => [
          o.tradeName, o.legalName, o.ansRegistrationNumber ?? '', o.category, o.paymentTermDays, o.submissionDeadlineDays, o.status,
        ]);
        break;
      case 'planos':
        headers = ['Operadora', 'Plano', 'Categoria', 'Exige Autorização', 'Coparticipação', 'Vigência Início', 'Situação'];
        rows = (snapshot.insurancePlans ?? []).map((p) => [
          opById.get(p.operatorId)?.tradeName ?? '', p.name, p.category, p.requiresAuthorization ? 'Sim' : 'Não', p.hasCopayment ? 'Sim' : 'Não', p.effectiveFrom, p.status,
        ]);
        break;
      case 'beneficiarios':
        headers = ['Paciente', 'Operadora', 'Plano', 'Beneficiário', 'Carteirinha', 'Validade', 'Dependência', 'Principal', 'Situação'];
        rows = (snapshot.patientInsurances ?? []).map((pi) => [
          patientById.get(pi.patientId)?.fullName ?? '', opById.get(pi.operatorId)?.tradeName ?? '', planById.get(pi.planId)?.name ?? '', pi.beneficiaryNumber, pi.cardNumber, pi.cardExpirationDate ?? '', pi.holderRelationship, pi.isPrimary ? 'Sim' : 'Não', pi.status,
        ]);
        break;
      case 'autorizacoes':
        headers = ['Protocolo', 'Paciente', 'Operadora', 'Senha', 'Validade', 'Situação', 'Itens Solicitados', 'Itens Autorizados'];
        rows = (snapshot.authorizationRequests ?? []).map((a) => [
          a.requestProtocol ?? '', patientById.get(a.patientId)?.fullName ?? '', opById.get(a.operatorId)?.tradeName ?? '', a.authorizationPassword ?? '', a.validUntil ?? '', a.status, a.items.reduce((s, i) => s + i.requestedQuantity, 0), a.items.reduce((s, i) => s + i.authorizedQuantity, 0),
        ]);
        break;
      case 'guias':
        headers = ['Número Guia', 'Tipo', 'Mapeamento TISS Futuro', 'Paciente', 'Operadora', 'Execução', 'Operadora (R$)', 'Coparticipação (R$)', 'Total (R$)', 'Situação'];
        rows = (snapshot.insuranceGuides ?? []).map((g) => [
          g.guideNumber, g.flowType, g.tissFutureMapping, patientById.get(g.patientId)?.fullName ?? '', opById.get(g.operatorId)?.tradeName ?? '', g.executionDate, money(g.totalOperatorShareCents), money(g.totalPatientCopaymentCents), money(g.totalGuideCents), g.status,
        ]);
        break;
      case 'lotes':
        headers = ['Código Lote', 'Operadora', 'Período Início', 'Período Fim', 'Guias', 'Apresentado (R$)', 'Aprovado (R$)', 'Glosado (R$)', 'Protocolo', 'Situação'];
        rows = (snapshot.billingBatches ?? []).map((b) => [
          b.batchCode, opById.get(b.operatorId)?.tradeName ?? '', b.periodStart, b.periodEnd, b.guideIds.length, money(b.totalPresentedCents), money(b.totalApprovedCents), money(b.totalGlosaCents), b.submissionProtocol ?? '', b.status,
        ]);
        break;
      case 'faturamento': {
        const metrics = computeInsuranceDashboardMetrics({
          todayIso,
          operators: snapshot.insuranceOperators ?? [],
          patientInsurances: snapshot.patientInsurances ?? [],
          authorizations: snapshot.authorizationRequests ?? [],
          guides: snapshot.insuranceGuides ?? [],
          batches: snapshot.billingBatches ?? [],
          glosas: snapshot.glosaRecords ?? [],
          appeals: snapshot.glosaAppeals ?? [],
          reconciliations: snapshot.insuranceReconciliations ?? [],
        });
        headers = ['Indicador', 'Valor', 'Fórmula / Critério'];
        rows = [
          ['Faturado Total (R$)', money(metrics.totalBilledCents), 'Soma parcela operadora de guias faturadas'],
          ['Aprovado Total (R$)', money(metrics.totalApprovedCents), 'Valores aprovados em guias analisadas'],
          ['Recebido Líquido (R$)', money(metrics.totalReceivedCents), 'Depósitos menos estornos conciliados'],
          ['Glosado Total (R$)', money(metrics.totalGlosaCents), 'Soma das glosas ativas'],
          ['Taxa de Glosa por Valor (%)', metrics.glosaRateByValue.available ? `${metrics.glosaRateByValue.ratePercent}%` : 'Indisponível (denominador 0)', metrics.glosaRateByValue.formulaLabel],
          ['Taxa de Recuperação (%)', metrics.recoveryRate.available ? `${metrics.recoveryRate.ratePercent}%` : 'Indisponível (denominador 0)', metrics.recoveryRate.formulaLabel],
          ['Taxa de Recebimento (%)', metrics.receiptRate.available ? `${metrics.receiptRate.ratePercent}%` : 'Indisponível (denominador 0)', metrics.receiptRate.formulaLabel],
        ];
        break;
      }
      case 'glosas':
        headers = ['Guia', 'Operadora', 'Data', 'Apresentado (R$)', 'Aprovado (R$)', 'Glosado (R$)', 'Recuperado (R$)', 'Definitiva (R$)', 'Prazo Recurso', 'Motivo', 'Situação'];
        rows = (snapshot.glosaRecords ?? []).map((g) => [
          guideById.get(g.guideId)?.guideNumber ?? '', opById.get(g.operatorId)?.tradeName ?? '', g.glosaDate, money(g.presentedValueCents), money(g.approvedValueCents), money(g.glosaValueCents), money(g.recoveredValueCents), money(g.definitiveGlosaCents), g.appealDeadlineDate ?? '', g.reasonDescription, g.status,
        ]);
        break;
      case 'recursos':
        headers = ['Protocolo', 'Guia', 'Operadora', 'Contestado (R$)', 'Recuperado (R$)', 'Envio', 'Resposta', 'Situação'];
        rows = (snapshot.glosaAppeals ?? []).map((a) => [
          a.protocolNumber ?? '', guideById.get(a.guideId)?.guideNumber ?? '', opById.get(a.operatorId)?.tradeName ?? '', money(a.contestedValueCents), money(a.recoveredValueCents), a.submissionDate ?? '', a.responseDate ?? '', a.status,
        ]);
        break;
      case 'recebimentos':
        headers = ['Data Conciliação', 'Operadora', 'Alvo', 'Aprovado (R$)', 'Depositado (R$)', 'Retenção (R$)', 'Estorno (R$)', 'Saldo Pendente (R$)'];
        rows = (snapshot.insuranceReconciliations ?? []).map((r) => [
          r.reconciliationDate, opById.get(r.operatorId)?.tradeName ?? '', r.targetKind, money(r.approvedValueCents), money(r.depositedValueCents), money(r.retentionCents), money(r.reversalCents), money(r.outstandingBalanceCents),
        ]);
        break;
      case 'conciliacao':
        headers = ['Data', 'Operadora', 'Divergência', 'Esperado (R$)', 'Aprovado (R$)', 'Depositado (R$)', 'Retenção (R$)', 'Desconto (R$)', 'Glosa (R$)', 'Excedente (R$)', 'Saldo (R$)', 'Justificativa Retenção'];
        rows = (snapshot.insuranceReconciliations ?? []).map((r) => [
          r.reconciliationDate, opById.get(r.operatorId)?.tradeName ?? '', r.divergenceType, money(r.expectedValueCents), money(r.approvedValueCents), money(r.depositedValueCents), money(r.retentionCents), money(r.contractualDiscountCents), money(r.glosaCents), money(r.surplusCents), money(r.outstandingBalanceCents), r.retentionJustification ?? '',
        ]);
        break;
      case 'rentabilidade': {
        const profRows = computeOperatorProfitabilityRows({
          operators: snapshot.insuranceOperators ?? [],
          guides: snapshot.insuranceGuides ?? [],
          batches: snapshot.billingBatches ?? [],
          glosas: snapshot.glosaRecords ?? [],
          reconciliations: snapshot.insuranceReconciliations ?? [],
          pricingSnapshots: snapshot.pricingSnapshots ?? [],
          feeCalculationRecords: snapshot.feeCalculationRecords ?? [],
        });
        headers = ['Operadora', 'Guias', 'Receita Própria (R$)', 'Recebido (R$)', 'Custo Direto Estimado (R$)', 'Honorários (R$)', 'Impacto Glosas (R$)', 'Margem Estimada (R$)', 'Prazo Médio (dias)'];
        rows = profRows.map((p) => [
          p.operatorName, p.guidesCount, money(p.recognizedOwnRevenueCents), money(p.receivedCents), money(p.estimatedDirectCostCents), money(p.professionalFeesCents), money(p.glosaImpactCents), money(p.contributionMarginEstimatedCents), p.averagePaymentTermDays ?? 'Indisponível',
        ]);
        break;
      }
      case 'tabelas_contratuais':
        headers = ['Operadora', 'Plano', 'Procedimento', 'Valor Unitário (R$)', 'Operadora (R$)', 'Coparticipação (R$)', 'Exige Autorização', 'Vigência Início', 'Versão'];
        rows = (snapshot.contractualPriceEntries ?? []).map((e) => [
          opById.get(e.operatorId)?.tradeName ?? '', e.planId ? (planById.get(e.planId)?.name ?? '') : 'Geral', procById.get(e.procedureId)?.name ?? '', money(e.unitValueCents), money(e.operatorShareCents ?? e.unitValueCents), money(e.patientCopaymentCents ?? 0), e.requiresAuthorization ? 'Sim' : 'Não', e.effectiveFrom, e.versionNumber,
        ]);
        break;
      case 'prazos':
        headers = ['Operadora', 'Prazo Contratual Pagamento (dias)', 'Prazo Apresentação (dias)', 'Lotes Enviados', 'Último Envio'];
        rows = (snapshot.insuranceOperators ?? []).map((o) => {
          const opBatches = (snapshot.billingBatches ?? []).filter(
            (b) => b.operatorId === o.id && b.submissionDate
          );
          const lastSub = opBatches
            .map((b) => b.submissionDate!)
            .sort()
            .at(-1);
          return [o.tradeName, o.paymentTermDays, o.submissionDeadlineDays, opBatches.length, lastSub ?? '—'];
        });
        break;
    }

    return {
      filename: buildBrandExportFilename(`convenios-${kind}-${todayIso}`, 'csv'),
      csvContent: buildSafeInsuranceCsv(headers, rows),
      rowCount: rows.length,
    };
  },
};
