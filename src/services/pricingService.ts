import { isSafeMoneyCents } from '@/src/domain/financialMath';
import {
  CareStructureValidationInput,
  validateCareStructureInput,
} from '@/src/domain/pricing/careStructureRules';
import { validateCapacityConfigInput } from '@/src/domain/pricing/capacityRules';
import {
  buildFinancialExpenseImportCandidates,
  computeMonthlyEquivalentCents,
  validatePricingCostInput,
} from '@/src/domain/pricing/costManagementRules';
import {
  computeManualLineItemCostCents,
  computeMaterialUsageCostCents,
  validateMaterialInput,
  validateTechnicalSheetInput,
} from '@/src/domain/pricing/technicalSheetRules';
import { getTodayIsoDate, isValidCivilDate } from '@/src/lib/date';
import { generateUuid } from '@/src/lib/uuid';
import { getIncompatibleCrossModuleWriteError } from '@/src/lib/persistenceMode';
import { clinicStoreRepository } from '@/src/repositories/persistenceAdapter';
import type { PermissionCode } from '@/shared/authContracts';
import {
  AllocationTargetType,
  BasisPoints,
  CareStructureDefaultDeductions,
  CareStructureExpenseResponsibilities,
  CareStructureModelType,
  CareStructureProfile,
  CareStructureRemunerationConfig,
  CostPeriodicity,
  EntityId,
  ExpenseResponsibilityParty,
  FixedCostCategory,
  MoneyCents,
  NegotiationDiscountMode,
  NegotiationMarginZone,
  OccupancyScenarioKind,
  PricingCalculationMemory,
  PricingCalculationSnapshot,
  PricingCostItem,
  PricingCostNature,
  PricingMaterialCategory,
  PricingMaterialItem,
  PricingModuleSettings,
  PricingSimulationScenario,
  PricingSnapshotStatus,
  ProcedureTechnicalSheet,
  ProductiveCapacityConfig,
  ProfessionalRemunerationKind,
  ProportionalDeductionRule,
  RepositoryResult,
  SharedCostAllocationMethod,
  SharedCostAllocationSlice,
  StorageSchemaV1,
  TechnicalSheetLineItem,
} from '@/src/types/models';

export interface SaveCareStructureInput extends CareStructureValidationInput {
  clinicId?: EntityId;
  professionalId?: EntityId;
  description?: string;
  active: boolean;
  responsibilities: CareStructureExpenseResponsibilities;
  notes?: string;
}

export interface SavePricingCostInput {
  clinicId?: EntityId;
  profileId?: EntityId;
  costCenterId?: EntityId;
  category: FixedCostCategory;
  nature: PricingCostNature;
  description: string;
  amountCents: MoneyCents;
  periodicity: CostPeriodicity;
  effectiveDate: string;
  responsibility: ExpenseResponsibilityParty;
  includeInOperationalCost: boolean;
  remunerationKind: ProfessionalRemunerationKind;
  professionalId?: EntityId;
  isSharedCost: boolean;
  allocationMethod?: SharedCostAllocationMethod;
  allocationCriterionNote?: string;
  allocations?: SharedCostAllocationSlice[];
  active: boolean;
  notes?: string;
}

export interface SaveCapacityConfigInput {
  profileId: EntityId;
  monthlyWorkingDays: number;
  dailyAvailableHours: number;
  hoursAlreadyNetOfBreaks: boolean;
  monthlyNonProductiveHours: number;
  monthlyAdminHours: number;
  conservativeOccupancyBp: BasisPoints;
  expectedOccupancyBp: BasisPoints;
  optimisticOccupancyBp: BasisPoints;
  customOccupancyBp: BasisPoints;
  activeScenario: OccupancyScenarioKind;
  useScheduleReference: boolean;
  notes?: string;
}

export interface SaveMaterialInput {
  name: string;
  category: PricingMaterialCategory;
  purchaseUnit: string;
  purchaseQuantity: number;
  purchaseTotalCents: MoneyCents;
  usageUnit: string;
  conversionFactor: number;
  defaultLossBp: BasisPoints;
  futureStockItemCode?: string;
  active: boolean;
  notes?: string;
}

export interface SaveTechnicalSheetInput {
  procedureId: EntityId;
  profileId: EntityId;
  professionalId?: EntityId;
  techniqueLabel: string;
  estimatedDurationMinutes: number;
  directStructureRentalCents: MoneyCents;
  additionalProfessionalRemunerationCents: MoneyCents;
  items: Array<Omit<TechnicalSheetLineItem, 'id' | 'computedCostCents'> & { id?: EntityId }>;
  notes?: string;
  /** Quando true em edição, preserva a versão anterior intacta e cria nova versão incremental (v+1). */
  createNewVersion?: boolean;
}

export interface SavePricingSnapshotInput {
  procedureId: EntityId;
  profileId: EntityId;
  technicalSheetId: EntityId;
  professionalId?: EntityId;
  status: PricingSnapshotStatus;
  approvedPriceCents: MoneyCents;
  occupancyScenario: OccupancyScenarioKind;
  occupancyBpSnapshot: BasisPoints;
  deductionsSnapshot: ProportionalDeductionRule[];
  memory: PricingCalculationMemory;
  notes?: string;
}

export interface SaveSimulationScenarioInput {
  name: string;
  procedureId: EntityId;
  profileId: EntityId;
  technicalSheetId?: EntityId;
  durationMinutes: number;
  occupancyBp: BasisPoints;
  directVariableCostCents: MoneyCents;
  directStructureRentalCents: MoneyCents;
  additionalRemunerationCents: MoneyCents;
  listPriceCents: MoneyCents;
  discountMode: NegotiationDiscountMode;
  discountValueCents: MoneyCents;
  discountBp: BasisPoints;
  negotiatedPriceCents: MoneyCents;
  paymentMethodId?: EntityId;
  paymentMethodLabel: string;
  installmentsCount: number;
  processingFeeBp: BasisPoints;
  anticipationFeeBp: BasisPoints;
  taxRateBp: BasisPoints;
  clinicShareBp: BasisPoints;
  commissionBp: BasisPoints;
  targetMarginBp: BasisPoints;
  coveragePriceCents: MoneyCents;
  targetPriceCents: MoneyCents;
  contributionMarginCents: MoneyCents;
  contributionMarginBp: BasisPoints;
  operatingResultCents: MoneyCents;
  operatingMarginBp: BasisPoints;
  marginZone: NegotiationMarginZone;
  notes?: string;
}

export interface PricingWriteOptions {
  effectivePermissions?: readonly PermissionCode[];
}

async function withStore<T>(
  mutator: (store: StorageSchemaV1, nowIso: string) => RepositoryResult<{ store?: StorageSchemaV1; result: T }>,
  options?: PricingWriteOptions
): Promise<RepositoryResult<T>> {
  const modeError = getIncompatibleCrossModuleWriteError('pricing');
  if (modeError) return { ok: false, error: modeError };

  if (
    options?.effectivePermissions &&
    !options.effectivePermissions.includes('pricing.view') &&
    !options.effectivePermissions.includes('finance.manage_budgets')
  ) {
    return {
      ok: false,
      error: 'Permissão insuficiente para alterar parâmetros de precificação.',
    };
  }

  const storeRes = await clinicStoreRepository.getStore();
  if (!storeRes.ok || !storeRes.data) {
    return { ok: false, error: storeRes.error ?? 'Erro ao ler armazenamento local.' };
  }
  const nowIso = new Date().toISOString();
  const outcome = mutator(storeRes.data, nowIso);
  if (!outcome.ok || !outcome.data) {
    return { ok: false, error: outcome.error };
  }
  if (outcome.data.store) {
    const saveRes = await clinicStoreRepository.saveStore(outcome.data.store);
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error ?? 'Falha ao persistir alterações.' };
    }
  }
  return { ok: true, data: outcome.data.result };
}

/**
 * Serviço independente do módulo de Precificação, Custos e Rentabilidade (Pacote 010).
 * Regras arquiteturais:
 * - Totalmente desacoplado de clinicService.ts.
 * - Consulta o módulo financeiro somente em modo leitura (NUNCA gera movimentações financeiras).
 * - Preserva histórico de fichas técnicas, snapshots de precificação e orçamentos já emitidos.
 */
export const pricingService = {
  // --------------------------------------------------------------------------
  // INCREMENTO 010-A — ESTRUTURAS DE ATENDIMENTO
  // --------------------------------------------------------------------------
  async createCareStructure(
    input: SaveCareStructureInput
  ): Promise<RepositoryResult<CareStructureProfile>> {
    const errors = validateCareStructureInput(input);
    const firstErr = Object.values(errors)[0];
    if (firstErr) return { ok: false, error: firstErr };

    return withStore((store, nowIso) => {
      if (
        input.professionalId &&
        !store.professionals.some((p) => p.id === input.professionalId)
      ) {
        return { ok: false, error: 'Profissional selecionado não encontrado.' };
      }
      if (input.clinicId && !store.clinics.some((c) => c.id === input.clinicId)) {
        return { ok: false, error: 'Clínica selecionada não encontrada.' };
      }

      const created: CareStructureProfile = {
        id: generateUuid(),
        organizationId: store.selectedOrganizationId,
        clinicId: input.clinicId || undefined,
        locationName: input.locationName.trim(),
        professionalId: input.professionalId || undefined,
        name: input.name.trim(),
        modelType: input.modelType,
        description: input.description?.trim() || undefined,
        currency: 'BRL',
        active: input.active,
        remuneration: { ...input.remuneration },
        responsibilities: { ...input.responsibilities },
        defaultDeductions: { ...input.defaultDeductions },
        notes: input.notes?.trim() || undefined,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      const nextStore: StorageSchemaV1 = {
        ...store,
        careStructureProfiles: [...(store.careStructureProfiles ?? []), created],
      };

      return { ok: true, data: { store: nextStore, result: created } };
    });
  },

  async updateCareStructure(
    profileId: EntityId,
    input: SaveCareStructureInput,
    options?: PricingWriteOptions
  ): Promise<RepositoryResult<CareStructureProfile>> {
    const errors = validateCareStructureInput(input);
    const firstErr = Object.values(errors)[0];
    if (firstErr) return { ok: false, error: firstErr };

    return withStore((store, nowIso) => {
      const list = store.careStructureProfiles ?? [];
      const existing = list.find((p) => p.id === profileId);
      if (!existing || existing.organizationId !== store.selectedOrganizationId) {
        return { ok: false, error: 'Estrutura de atendimento não encontrada na organização ativa.' };
      }

      const updated: CareStructureProfile = {
        ...existing,
        clinicId: input.clinicId || undefined,
        locationName: input.locationName.trim(),
        professionalId: input.professionalId || undefined,
        name: input.name.trim(),
        modelType: input.modelType,
        description: input.description?.trim() || undefined,
        active: input.active,
        remuneration: { ...input.remuneration },
        responsibilities: { ...input.responsibilities },
        defaultDeductions: { ...input.defaultDeductions },
        notes: input.notes?.trim() || undefined,
        updatedAt: nowIso,
      };

      const nextStore: StorageSchemaV1 = {
        ...store,
        careStructureProfiles: list.map((p) => (p.id === profileId ? updated : p)),
      };
      return { ok: true, data: { store: nextStore, result: updated } };
    }, options);
  },

  async toggleCareStructureActive(
    profileId: EntityId,
    active: boolean
  ): Promise<RepositoryResult<CareStructureProfile>> {
    return withStore((store, nowIso) => {
      const list = store.careStructureProfiles ?? [];
      const existing = list.find((p) => p.id === profileId);
      if (!existing) {
        return { ok: false, error: 'Estrutura de atendimento não encontrada.' };
      }
      const updated: CareStructureProfile = {
        ...existing,
        active,
        updatedAt: nowIso,
      };
      return {
        ok: true,
        data: {
          store: {
            ...store,
            careStructureProfiles: list.map((p) => (p.id === profileId ? updated : p)),
          },
          result: updated,
        },
      };
    });
  },

  // --------------------------------------------------------------------------
  // INCREMENTO 010-B — GESTÃO DE CUSTOS E IMPORTAÇÃO SELETIVA DO FINANCEIRO
  // --------------------------------------------------------------------------
  async createPricingCost(input: SavePricingCostInput): Promise<RepositoryResult<PricingCostItem>> {
    const errors = validatePricingCostInput({
      description: input.description,
      amountCents: input.amountCents,
      periodicity: input.periodicity,
      effectiveDate: input.effectiveDate,
      isSharedCost: input.isSharedCost,
      profileId: input.profileId,
      allocations: input.allocations,
    });
    const firstErr = Object.values(errors)[0];
    if (firstErr) return { ok: false, error: firstErr };

    return withStore((store, nowIso) => {
      const profiles = store.careStructureProfiles ?? [];
      if (!input.isSharedCost && input.profileId && !profiles.some((p) => p.id === input.profileId)) {
        return { ok: false, error: 'Estrutura de atendimento selecionada não encontrada.' };
      }

      const monthlyEquivalentCents = computeMonthlyEquivalentCents(
        input.amountCents,
        input.periodicity
      );

      const created: PricingCostItem = {
        id: generateUuid(),
        organizationId: store.selectedOrganizationId,
        clinicId: input.clinicId || undefined,
        profileId: input.isSharedCost ? undefined : input.profileId,
        costCenterId: input.costCenterId || undefined,
        category: input.category,
        nature: input.nature,
        description: input.description.trim(),
        amountCents: Math.round(input.amountCents),
        periodicity: input.periodicity,
        monthlyEquivalentCents,
        effectiveDate: input.effectiveDate,
        origin: 'manual',
        responsibility: input.responsibility,
        includeInOperationalCost:
          input.nature === 'investimento' ? false : input.includeInOperationalCost,
        remunerationKind: input.remunerationKind,
        professionalId: input.professionalId || undefined,
        isSharedCost: input.isSharedCost,
        allocationMethod: input.isSharedCost ? input.allocationMethod ?? 'manual_percentual' : undefined,
        allocationCriterionNote: input.isSharedCost
          ? input.allocationCriterionNote?.trim() || undefined
          : undefined,
        allocations: input.isSharedCost
          ? (input.allocations ?? []).map((s) => ({
              ...s,
              id: s.id || generateUuid(),
            }))
          : undefined,
        active: input.active,
        notes: input.notes?.trim() || undefined,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      return {
        ok: true,
        data: {
          store: {
            ...store,
            pricingCostItems: [...(store.pricingCostItems ?? []), created],
          },
          result: created,
        },
      };
    });
  },

  async updatePricingCost(
    costId: EntityId,
    input: SavePricingCostInput
  ): Promise<RepositoryResult<PricingCostItem>> {
    const errors = validatePricingCostInput({
      description: input.description,
      amountCents: input.amountCents,
      periodicity: input.periodicity,
      effectiveDate: input.effectiveDate,
      isSharedCost: input.isSharedCost,
      profileId: input.profileId,
      allocations: input.allocations,
    });
    const firstErr = Object.values(errors)[0];
    if (firstErr) return { ok: false, error: firstErr };

    return withStore((store, nowIso) => {
      const list = store.pricingCostItems ?? [];
      const existing = list.find((c) => c.id === costId);
      if (!existing) return { ok: false, error: 'Registro de custo não encontrado.' };

      const monthlyEquivalentCents = computeMonthlyEquivalentCents(
        input.amountCents,
        input.periodicity
      );

      const updated: PricingCostItem = {
        ...existing,
        clinicId: input.clinicId || undefined,
        profileId: input.isSharedCost ? undefined : input.profileId,
        costCenterId: input.costCenterId || undefined,
        category: input.category,
        nature: input.nature,
        description: input.description.trim(),
        amountCents: Math.round(input.amountCents),
        periodicity: input.periodicity,
        monthlyEquivalentCents,
        effectiveDate: input.effectiveDate,
        responsibility: input.responsibility,
        includeInOperationalCost: input.includeInOperationalCost,
        remunerationKind: input.remunerationKind,
        professionalId: input.professionalId || undefined,
        isSharedCost: input.isSharedCost,
        allocationMethod: input.isSharedCost ? input.allocationMethod ?? 'manual_percentual' : undefined,
        allocationCriterionNote: input.isSharedCost
          ? input.allocationCriterionNote?.trim() || undefined
          : undefined,
        allocations: input.isSharedCost
          ? (input.allocations ?? []).map((s) => ({
              ...s,
              id: s.id || generateUuid(),
            }))
          : undefined,
        active: input.active,
        notes: input.notes?.trim() || undefined,
        updatedAt: nowIso,
      };

      return {
        ok: true,
        data: {
          store: {
            ...store,
            pricingCostItems: list.map((c) => (c.id === costId ? updated : c)),
          },
          result: updated,
        },
      };
    });
  },

  async togglePricingCostActive(
    costId: EntityId,
    active: boolean
  ): Promise<RepositoryResult<PricingCostItem>> {
    return withStore((store, nowIso) => {
      const list = store.pricingCostItems ?? [];
      const existing = list.find((c) => c.id === costId);
      if (!existing) return { ok: false, error: 'Registro de custo não encontrado.' };
      const updated: PricingCostItem = { ...existing, active, updatedAt: nowIso };
      return {
        ok: true,
        data: {
          store: {
            ...store,
            pricingCostItems: list.map((c) => (c.id === costId ? updated : c)),
          },
          result: updated,
        },
      };
    });
  },

  /**
   * Importação seletiva de despesas do Financeiro (somente leitura sobre o financeiro).
   * Não altera títulos nem cria movimentações financeiras.
   * Impede duplicação exata da mesma categoria/período/perfil.
   */
  async importSelectedFinancialCosts(params: {
    targetProfileId: EntityId;
    periodStart: string;
    periodEnd: string;
    selectedFinancialCategoryIds: EntityId[];
  }): Promise<RepositoryResult<{ importedCount: number; createdItems: PricingCostItem[] }>> {
    if (!isValidCivilDate(params.periodStart) || !isValidCivilDate(params.periodEnd)) {
      return { ok: false, error: 'Informe um período histórico válido (datas civis AAAA-MM-DD).' };
    }
    if (params.periodStart > params.periodEnd) {
      return { ok: false, error: 'A data inicial deve ser anterior ou igual à data final.' };
    }
    if (params.selectedFinancialCategoryIds.length === 0) {
      return { ok: false, error: 'Selecione ao menos uma categoria de despesa para importar.' };
    }

    return withStore((store, nowIso) => {
      const profile = (store.careStructureProfiles ?? []).find(
        (p) => p.id === params.targetProfileId
      );
      if (!profile) {
        return { ok: false, error: 'Estrutura de atendimento de destino não encontrada.' };
      }

      const existing = store.pricingCostItems ?? [];
      const candidates = buildFinancialExpenseImportCandidates({
        payableTitles: store.payableTitles ?? [],
        financialCategories: store.financialCategories ?? [],
        existingCostItems: existing,
        targetProfileId: profile.id,
        periodStart: params.periodStart,
        periodEnd: params.periodEnd,
      });

      const selectedSet = new Set(params.selectedFinancialCategoryIds);
      const chosen = candidates.filter(
        (c) => selectedSet.has(c.financialCategoryId) && !c.alreadyImportedForPeriod
      );

      if (chosen.length === 0) {
        return {
          ok: false,
          error:
            'As categorias selecionadas já foram importadas para este perfil e período ou não possuem títulos válidos.',
        };
      }

      const todayIso = getTodayIsoDate(store.clinics[0]?.timezone ?? 'America/Maceio');
      const createdItems: PricingCostItem[] = chosen.map((c) => ({
        id: generateUuid(),
        organizationId: store.selectedOrganizationId,
        clinicId: profile.clinicId,
        profileId: profile.id,
        category: c.suggestedFixedCategory,
        nature: 'custo_fixo',
        description: `${c.financialCategoryName} (média ${c.monthsInPeriod}m do Financeiro)`,
        amountCents: c.monthlyAverageCents,
        periodicity: 'mensal',
        monthlyEquivalentCents: c.monthlyAverageCents,
        effectiveDate: todayIso,
        origin: 'financeiro_importado',
        importedCategoryId: c.financialCategoryId,
        importedPeriodStart: params.periodStart,
        importedPeriodEnd: params.periodEnd,
        importedPayableIds: c.payableIds,
        responsibility:
          profile.modelType === 'clinica_propria' || profile.modelType === 'consultorio_proprio'
            ? 'clinica'
            : 'profissional',
        includeInOperationalCost: true,
        remunerationKind: 'nenhuma',
        isSharedCost: false,
        active: true,
        notes: `Importação seletiva baseada em ${c.payablesCount} título(s) entre ${params.periodStart} e ${params.periodEnd}. Não altera registros do financeiro.`,
        createdAt: nowIso,
        updatedAt: nowIso,
      }));

      return {
        ok: true,
        data: {
          store: {
            ...store,
            pricingCostItems: [...existing, ...createdItems],
          },
          result: { importedCount: createdItems.length, createdItems },
        },
      };
    });
  },

  // --------------------------------------------------------------------------
  // INCREMENTO 010-C — CAPACIDADE PRODUTIVA
  // --------------------------------------------------------------------------
  async saveCapacityConfig(
    input: SaveCapacityConfigInput
  ): Promise<RepositoryResult<ProductiveCapacityConfig>> {
    const errors = validateCapacityConfigInput(input);
    const firstErr = Object.values(errors)[0];
    if (firstErr) return { ok: false, error: firstErr };

    return withStore((store, nowIso) => {
      const profiles = store.careStructureProfiles ?? [];
      if (!profiles.some((p) => p.id === input.profileId)) {
        return { ok: false, error: 'Estrutura de atendimento não encontrada.' };
      }

      const list = store.productiveCapacityConfigs ?? [];
      const existing = list.find((c) => c.profileId === input.profileId);

      const saved: ProductiveCapacityConfig = existing
        ? {
            ...existing,
            monthlyWorkingDays: input.monthlyWorkingDays,
            dailyAvailableHours: input.dailyAvailableHours,
            hoursAlreadyNetOfBreaks: input.hoursAlreadyNetOfBreaks,
            monthlyNonProductiveHours: input.monthlyNonProductiveHours,
            monthlyAdminHours: input.monthlyAdminHours,
            conservativeOccupancyBp: Math.round(input.conservativeOccupancyBp),
            expectedOccupancyBp: Math.round(input.expectedOccupancyBp),
            optimisticOccupancyBp: Math.round(input.optimisticOccupancyBp),
            customOccupancyBp: Math.round(input.customOccupancyBp),
            activeScenario: input.activeScenario,
            useScheduleReference: input.useScheduleReference,
            notes: input.notes?.trim() || undefined,
            updatedAt: nowIso,
          }
        : {
            id: generateUuid(),
            organizationId: store.selectedOrganizationId,
            profileId: input.profileId,
            monthlyWorkingDays: input.monthlyWorkingDays,
            dailyAvailableHours: input.dailyAvailableHours,
            hoursAlreadyNetOfBreaks: input.hoursAlreadyNetOfBreaks,
            monthlyNonProductiveHours: input.monthlyNonProductiveHours,
            monthlyAdminHours: input.monthlyAdminHours,
            conservativeOccupancyBp: Math.round(input.conservativeOccupancyBp),
            expectedOccupancyBp: Math.round(input.expectedOccupancyBp),
            optimisticOccupancyBp: Math.round(input.optimisticOccupancyBp),
            customOccupancyBp: Math.round(input.customOccupancyBp),
            activeScenario: input.activeScenario,
            useScheduleReference: input.useScheduleReference,
            notes: input.notes?.trim() || undefined,
            createdAt: nowIso,
            updatedAt: nowIso,
          };

      const nextList = existing
        ? list.map((c) => (c.id === existing.id ? saved : c))
        : [...list, saved];

      return {
        ok: true,
        data: {
          store: { ...store, productiveCapacityConfigs: nextList },
          result: saved,
        },
      };
    });
  },

  // --------------------------------------------------------------------------
  // INCREMENTO 010-D — MATERIAIS E FICHAS TÉCNICAS VERSIONADAS
  // --------------------------------------------------------------------------
  async createMaterial(input: SaveMaterialInput): Promise<RepositoryResult<PricingMaterialItem>> {
    const errors = validateMaterialInput(input);
    const firstErr = Object.values(errors)[0];
    if (firstErr) return { ok: false, error: firstErr };

    return withStore((store, nowIso) => {
      const created: PricingMaterialItem = {
        id: generateUuid(),
        organizationId: store.selectedOrganizationId,
        name: input.name.trim(),
        category: input.category,
        purchaseUnit: input.purchaseUnit.trim(),
        purchaseQuantity: input.purchaseQuantity,
        purchaseTotalCents: Math.round(input.purchaseTotalCents),
        usageUnit: input.usageUnit.trim(),
        conversionFactor: input.conversionFactor,
        defaultLossBp: Math.round(input.defaultLossBp),
        futureStockItemCode: input.futureStockItemCode?.trim() || undefined,
        active: input.active,
        notes: input.notes?.trim() || undefined,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      return {
        ok: true,
        data: {
          store: {
            ...store,
            pricingMaterials: [...(store.pricingMaterials ?? []), created],
          },
          result: created,
        },
      };
    });
  },

  /**
   * Atualiza um material no catálogo SEM alterar retroativamente orçamentos,
   * snapshots aprovados ou versões históricas das fichas técnicas (Teste 11).
   */
  async updateMaterial(
    materialId: EntityId,
    input: SaveMaterialInput
  ): Promise<RepositoryResult<PricingMaterialItem>> {
    const errors = validateMaterialInput(input);
    const firstErr = Object.values(errors)[0];
    if (firstErr) return { ok: false, error: firstErr };

    return withStore((store, nowIso) => {
      const list = store.pricingMaterials ?? [];
      const existing = list.find((m) => m.id === materialId);
      if (!existing) return { ok: false, error: 'Material não encontrado.' };

      const updated: PricingMaterialItem = {
        ...existing,
        name: input.name.trim(),
        category: input.category,
        purchaseUnit: input.purchaseUnit.trim(),
        purchaseQuantity: input.purchaseQuantity,
        purchaseTotalCents: Math.round(input.purchaseTotalCents),
        usageUnit: input.usageUnit.trim(),
        conversionFactor: input.conversionFactor,
        defaultLossBp: Math.round(input.defaultLossBp),
        futureStockItemCode: input.futureStockItemCode?.trim() || undefined,
        active: input.active,
        notes: input.notes?.trim() || undefined,
        updatedAt: nowIso,
      };

      return {
        ok: true,
        data: {
          store: {
            ...store,
            pricingMaterials: list.map((m) => (m.id === materialId ? updated : m)),
          },
          result: updated,
        },
      };
    });
  },

  async saveTechnicalSheet(
    input: SaveTechnicalSheetInput,
    existingSheetId?: EntityId
  ): Promise<RepositoryResult<ProcedureTechnicalSheet>> {
    const errors = validateTechnicalSheetInput({
      procedureId: input.procedureId,
      profileId: input.profileId,
      techniqueLabel: input.techniqueLabel,
      estimatedDurationMinutes: input.estimatedDurationMinutes,
      directStructureRentalCents: input.directStructureRentalCents,
      additionalProfessionalRemunerationCents: input.additionalProfessionalRemunerationCents,
    });
    const firstErr = Object.values(errors)[0];
    if (firstErr) return { ok: false, error: firstErr };

    return withStore((store, nowIso) => {
      if (!store.procedures.some((p) => p.id === input.procedureId)) {
        return { ok: false, error: 'Procedimento selecionado não encontrado no catálogo.' };
      }
      if (!(store.careStructureProfiles ?? []).some((p) => p.id === input.profileId)) {
        return { ok: false, error: 'Estrutura de atendimento não encontrada.' };
      }

      const materialMap = new Map((store.pricingMaterials ?? []).map((m) => [m.id, m]));
      const normalizedItems: TechnicalSheetLineItem[] = input.items.map((item) => {
        let computed = computeManualLineItemCostCents(
          item.unitCostCents,
          item.quantity,
          item.lossBp
        );
        let unitCost = Math.round(item.unitCostCents);
        if (item.kind === 'material' && item.materialId) {
          const mat = materialMap.get(item.materialId);
          if (mat) {
            const calc = computeMaterialUsageCostCents({
              material: mat,
              consumedQuantity: item.quantity,
              lossBp: item.lossBp,
            });
            if (calc.valid) {
              computed = calc.costCents;
              unitCost = Math.round(calc.unitCostExactCents);
            }
          }
        }
        return {
          ...item,
          id: item.id || generateUuid(),
          description: item.description.trim(),
          unitLabel: item.unitLabel.trim() || 'un',
          unitCostCents: unitCost,
          computedCostCents: computed,
        };
      });

      const sheets = store.procedureTechnicalSheets ?? [];
      const existing = existingSheetId ? sheets.find((s) => s.id === existingSheetId) : undefined;

      if (existing && input.createNewVersion !== false) {
        // Preserve previous version immutably and create v+1
        const nextVersion: ProcedureTechnicalSheet = {
          id: generateUuid(),
          organizationId: store.selectedOrganizationId,
          procedureId: input.procedureId,
          profileId: input.profileId,
          professionalId: input.professionalId || undefined,
          techniqueLabel: input.techniqueLabel.trim(),
          versionNumber: existing.versionNumber + 1,
          previousVersionId: existing.id,
          isCurrentVersion: true,
          estimatedDurationMinutes: Math.round(input.estimatedDurationMinutes),
          directStructureRentalCents: Math.round(input.directStructureRentalCents),
          additionalProfessionalRemunerationCents: Math.round(
            input.additionalProfessionalRemunerationCents
          ),
          items: normalizedItems,
          notes: input.notes?.trim() || undefined,
          active: true,
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        const updatedSheets = sheets.map((s) =>
          s.id === existing.id ? { ...s, isCurrentVersion: false, updatedAt: nowIso } : s
        );

        return {
          ok: true,
          data: {
            store: {
              ...store,
              procedureTechnicalSheets: [...updatedSheets, nextVersion],
            },
            result: nextVersion,
          },
        };
      }

      if (existing && input.createNewVersion === false) {
        const updated: ProcedureTechnicalSheet = {
          ...existing,
          procedureId: input.procedureId,
          profileId: input.profileId,
          professionalId: input.professionalId || undefined,
          techniqueLabel: input.techniqueLabel.trim(),
          estimatedDurationMinutes: Math.round(input.estimatedDurationMinutes),
          directStructureRentalCents: Math.round(input.directStructureRentalCents),
          additionalProfessionalRemunerationCents: Math.round(
            input.additionalProfessionalRemunerationCents
          ),
          items: normalizedItems,
          notes: input.notes?.trim() || undefined,
          updatedAt: nowIso,
        };
        return {
          ok: true,
          data: {
            store: {
              ...store,
              procedureTechnicalSheets: sheets.map((s) => (s.id === existing.id ? updated : s)),
            },
            result: updated,
          },
        };
      }

      // Brand-new technical sheet
      const created: ProcedureTechnicalSheet = {
        id: generateUuid(),
        organizationId: store.selectedOrganizationId,
        procedureId: input.procedureId,
        profileId: input.profileId,
        professionalId: input.professionalId || undefined,
        techniqueLabel: input.techniqueLabel.trim(),
        versionNumber: 1,
        isCurrentVersion: true,
        estimatedDurationMinutes: Math.round(input.estimatedDurationMinutes),
        directStructureRentalCents: Math.round(input.directStructureRentalCents),
        additionalProfessionalRemunerationCents: Math.round(
          input.additionalProfessionalRemunerationCents
        ),
        items: normalizedItems,
        notes: input.notes?.trim() || undefined,
        active: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      return {
        ok: true,
        data: {
          store: {
            ...store,
            procedureTechnicalSheets: [...sheets, created],
          },
          result: created,
        },
      };
    });
  },

  // --------------------------------------------------------------------------
  // INCREMENTO 010-E — SNAPSHOTS DE PRECIFICAÇÃO & ATUALIZAÇÃO EXPLÍCITA DO CATÁLOGO
  // --------------------------------------------------------------------------
  async savePricingSnapshot(
    input: SavePricingSnapshotInput,
    options?: PricingWriteOptions
  ): Promise<RepositoryResult<PricingCalculationSnapshot>> {
    if (!isSafeMoneyCents(input.approvedPriceCents) || input.approvedPriceCents <= 0) {
      return { ok: false, error: 'Informe um preço aprovado válido maior que zero.' };
    }

    return withStore((store, nowIso) => {
      const proc = store.procedures.find(
        (p) => p.id === input.procedureId && p.organizationId === store.selectedOrganizationId
      );
      if (!proc) return { ok: false, error: 'Procedimento não encontrado na organização ativa.' };

      const profile = (store.careStructureProfiles ?? []).find(
        (p) => p.id === input.profileId && p.organizationId === store.selectedOrganizationId
      );
      if (!profile) return { ok: false, error: 'Estrutura de atendimento não encontrada na organização ativa.' };

      const sheet = (store.procedureTechnicalSheets ?? []).find(
        (s) => s.id === input.technicalSheetId && s.organizationId === store.selectedOrganizationId
      );
      if (!sheet) return { ok: false, error: 'Ficha técnica não encontrada na organização ativa.' };

      const snapshot: PricingCalculationSnapshot = {
        id: generateUuid(),
        organizationId: store.selectedOrganizationId,
        procedureId: proc.id,
        procedureCodeSnapshot: proc.code ?? '',
        procedureNameSnapshot: proc.name,
        profileId: profile.id,
        profileNameSnapshot: profile.name,
        technicalSheetId: sheet.id,
        technicalSheetVersionSnapshot: sheet.versionNumber,
        professionalId: input.professionalId || sheet.professionalId,
        status: input.status,
        approvedAt: input.status === 'aprovada' ? nowIso : undefined,
        approvedPriceCents: Math.round(input.approvedPriceCents),
        currentReferencePriceCents: proc.financialPrep?.referenceFeeCents,
        occupancyScenario: input.occupancyScenario,
        occupancyBpSnapshot: input.occupancyBpSnapshot,
        deductionsSnapshot: input.deductionsSnapshot.map((d) => ({ ...d })),
        memory: structuredClone(input.memory),
        notes: input.notes?.trim() || undefined,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      return {
        ok: true,
        data: {
          store: {
            ...store,
            pricingSnapshots: [snapshot, ...(store.pricingSnapshots ?? [])],
          },
          result: snapshot,
        },
      };
    }, options);
  },

  /**
   * Atualiza o preço de referência futuro de um procedimento no catálogo SOMENTE mediante
   * confirmação explícita do usuário. NUNCA altera orçamentos já emitidos, aceitos ou títulos financeiros.
   */
  async applySnapshotPriceToProcedureCatalog(
    snapshotId: EntityId,
    options?: PricingWriteOptions
  ): Promise<RepositoryResult<{ procedureId: EntityId; updatedReferenceFeeCents: MoneyCents }>> {
    return withStore((store, nowIso) => {
      const snapshot = (store.pricingSnapshots ?? []).find(
        (s) => s.id === snapshotId && s.organizationId === store.selectedOrganizationId
      );
      if (!snapshot) return { ok: false, error: 'Precificação não encontrada na organização ativa.' };

      const proc = store.procedures.find(
        (p) => p.id === snapshot.procedureId && p.organizationId === store.selectedOrganizationId
      );
      if (!proc) return { ok: false, error: 'Procedimento não encontrado no catálogo da organização ativa.' };

      const updatedProcedures = store.procedures.map((p) =>
        p.id === proc.id
          ? {
              ...p,
              financialPrep: {
                ...p.financialPrep,
                referenceFeeCents: snapshot.approvedPriceCents,
                suggestedMinimumPriceCents: snapshot.memory.coveragePriceCents,
                suggestedTargetPriceCents: snapshot.memory.targetPriceCents,
                estimatedContributionMarginBp: snapshot.memory.contributionMarginOnGrossBp,
                standardDurationMinutes: snapshot.memory.durationMinutes,
              },
              updatedAt: nowIso,
            }
          : p
      );

      return {
        ok: true,
        data: {
          store: {
            ...store,
            procedures: updatedProcedures,
          },
          result: {
            procedureId: proc.id,
            updatedReferenceFeeCents: snapshot.approvedPriceCents,
          },
        },
      };
    }, options);
  },

  // --------------------------------------------------------------------------
  // INCREMENTO 010-F — CENÁRIOS SALVOS DO SIMULADOR DE NEGOCIAÇÃO
  // --------------------------------------------------------------------------
  async saveSimulationScenario(
    input: SaveSimulationScenarioInput
  ): Promise<RepositoryResult<PricingSimulationScenario>> {
    if (!input.name.trim()) {
      return { ok: false, error: 'Informe um nome para o cenário de simulação.' };
    }
    return withStore((store, nowIso) => {
      const created: PricingSimulationScenario = {
        ...input,
        id: generateUuid(),
        organizationId: store.selectedOrganizationId,
        name: input.name.trim(),
        notes: input.notes?.trim() || undefined,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      return {
        ok: true,
        data: {
          store: {
            ...store,
            pricingSimulationScenarios: [created, ...(store.pricingSimulationScenarios ?? [])],
          },
          result: created,
        },
      };
    });
  },

  async deleteSimulationScenario(scenarioId: EntityId): Promise<RepositoryResult<void>> {
    return withStore((store) => {
      const list = store.pricingSimulationScenarios ?? [];
      if (!list.some((s) => s.id === scenarioId)) {
        return { ok: false, error: 'Cenário de simulação não encontrado.' };
      }
      return {
        ok: true,
        data: {
          store: {
            ...store,
            pricingSimulationScenarios: list.filter((s) => s.id !== scenarioId),
          },
          result: undefined,
        },
      };
    });
  },

  // --------------------------------------------------------------------------
  // CONFIGURAÇÕES GERAIS DO MÓDULO DE PRECIFICAÇÃO
  // --------------------------------------------------------------------------
  async updatePricingSettings(
    input: Omit<PricingModuleSettings, 'updatedAt' | 'roundingPolicy'>
  ): Promise<RepositoryResult<PricingModuleSettings>> {
    const checkBp = (val: number, label: string, min = 0, max = 9500) =>
      !Number.isFinite(val) || val < min || val > max
        ? `${label} fora da faixa permitida.`
        : null;

    const err =
      checkBp(input.defaultTaxRateBp, 'Tributo padrão') ??
      checkBp(input.defaultTargetMarginBp, 'Margem-alvo padrão') ??
      checkBp(input.defaultLossBp, 'Perda padrão', 0, 5000) ??
      checkBp(input.defaultOccupancyBp, 'Ocupação padrão', 100, 10000) ??
      checkBp(input.lowMarginAlertThresholdBp, 'Limiar de margem insuficiente', 0, 9000);
    if (err) return { ok: false, error: err };

    return withStore((store, nowIso) => {
      const saved: PricingModuleSettings = {
        defaultTaxRateBp: Math.round(input.defaultTaxRateBp),
        defaultTargetMarginBp: Math.round(input.defaultTargetMarginBp),
        defaultLossBp: Math.round(input.defaultLossBp),
        defaultOccupancyBp: Math.round(input.defaultOccupancyBp),
        lowMarginAlertThresholdBp: Math.round(input.lowMarginAlertThresholdBp),
        roundingPolicy: 'ceil_cent',
        updatedAt: nowIso,
      };
      return {
        ok: true,
        data: {
          store: { ...store, pricingSettings: saved },
          result: saved,
        },
      };
    });
  },
};
