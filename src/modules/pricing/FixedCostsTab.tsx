import React, { useMemo, useState } from 'react';
import { AlertTriangle, Download, Edit2, Plus, Power, Share2 } from 'lucide-react';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { InputField, SelectField, TextareaField } from '@/src/components/ui/FormFields';
import { Modal } from '@/src/components/ui/Modal';
import {
  centsToInputValue,
  formatBasisPointsPercent,
  formatCentsBRL,
  parseCurrencyInputToCents,
} from '@/src/domain/financialMath';
import { EXPENSE_RESPONSIBILITY_LABELS } from '@/src/domain/pricing/careStructureRules';
import {
  ALLOCATION_METHOD_LABELS,
  buildAutoAllocationSlices,
  buildFinancialExpenseImportCandidates,
  computeMonthlyEquivalentCents,
  computeProfileAllocatedFixedCosts,
  COST_NATURE_LABELS,
  COST_PERIODICITY_LABELS,
  detectGlobalCostAlerts,
  evaluateSharedCostAllocation,
  FIXED_COST_CATEGORY_LABELS,
  REMUNERATION_KIND_LABELS,
} from '@/src/domain/pricing/costManagementRules';
import { useClinicData } from '@/src/hooks/useClinicData';
import { addDaysToIsoDate, getTodayIsoDate } from '@/src/lib/date';
import { pricingService } from '@/src/services/pricingService';
import {
  CostPeriodicity,
  ExpenseResponsibilityParty,
  FixedCostCategory,
  PricingCostItem,
  PricingCostNature,
  ProfessionalRemunerationKind,
  SharedCostAllocationMethod,
  SharedCostAllocationSlice,
} from '@/src/types/models';

export function FixedCostsTab() {
  const { snapshot, refresh } = useClinicData();
  const { showToast } = useToast();

  const timezone = snapshot?.clinic.timezone ?? 'America/Maceio';
  const todayIso = getTodayIsoDate(timezone);

  const profiles = snapshot?.careStructureProfiles ?? [];
  const costItems = snapshot?.pricingCostItems ?? [];
  const costCenters = snapshot?.costCenters ?? [];
  const professionals = snapshot?.professionals ?? [];

  const [profileFilter, setProfileFilter] = useState<string>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [editing, setEditing] = useState<PricingCostItem | null>(null);
  const [saving, setSaving] = useState(false);

  // Cost form state
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<FixedCostCategory>('aluguel');
  const [nature, setNature] = useState<PricingCostNature>('custo_fixo');
  const [amountInput, setAmountInput] = useState('');
  const [periodicity, setPeriodicity] = useState<CostPeriodicity>('mensal');
  const [effectiveDate, setEffectiveDate] = useState(todayIso);
  const [profileId, setProfileId] = useState(profiles[0]?.id ?? '');
  const [costCenterId, setCostCenterId] = useState('');
  const [responsibility, setResponsibility] = useState<ExpenseResponsibilityParty>('clinica');
  const [includeInOperationalCost, setIncludeInOperationalCost] = useState(true);
  const [remunerationKind, setRemunerationKind] = useState<ProfessionalRemunerationKind>('nenhuma');
  const [professionalId, setProfessionalId] = useState('');
  const [isSharedCost, setIsSharedCost] = useState(false);
  const [allocationMethod, setAllocationMethod] =
    useState<SharedCostAllocationMethod>('manual_percentual');
  const [allocationCriterionNote, setAllocationCriterionNote] = useState('');
  const [allocations, setAllocations] = useState<SharedCostAllocationSlice[]>([]);
  const [notes, setNotes] = useState('');

  // Financial import state
  const [importProfileId, setImportProfileId] = useState(profiles[0]?.id ?? '');
  const [importStart, setImportStart] = useState(addDaysToIsoDate(todayIso, -90));
  const [importEnd, setImportEnd] = useState(todayIso);
  const [selectedImportCats, setSelectedImportCats] = useState<string[]>([]);

  const profileMap = useMemo(() => new Map(profiles.map((p) => [p.id, p])), [profiles]);
  const globalAlerts = useMemo(
    () => detectGlobalCostAlerts(costItems, profiles),
    [costItems, profiles]
  );

  const profileSummaries = useMemo(
    () =>
      profiles
        .filter((p) => p.active)
        .map((p) => ({
          profile: p,
          breakdown: computeProfileAllocatedFixedCosts(p, costItems),
        })),
    [profiles, costItems]
  );

  const visibleCosts = useMemo(() => {
    if (profileFilter === 'all') return costItems;
    if (profileFilter === 'shared') return costItems.filter((c) => c.isSharedCost);
    return costItems.filter(
      (c) =>
        c.profileId === profileFilter ||
        (c.isSharedCost &&
          (c.allocations ?? []).some((a) => a.targetType === 'profile' && a.targetId === profileFilter))
    );
  }, [costItems, profileFilter]);

  const importCandidates = useMemo(() => {
    if (!snapshot || !importProfileId) return [];
    return buildFinancialExpenseImportCandidates({
      payableTitles: snapshot.payableTitles,
      financialCategories: snapshot.financialCategories,
      existingCostItems: costItems,
      targetProfileId: importProfileId,
      periodStart: importStart,
      periodEnd: importEnd,
    });
  }, [snapshot, costItems, importProfileId, importStart, importEnd]);

  const openCreate = () => {
    setEditing(null);
    setDescription('');
    setCategory('aluguel');
    setNature('custo_fixo');
    setAmountInput('');
    setPeriodicity('mensal');
    setEffectiveDate(todayIso);
    setProfileId(profiles[0]?.id ?? '');
    setCostCenterId('');
    setResponsibility('clinica');
    setIncludeInOperationalCost(true);
    setRemunerationKind('nenhuma');
    setProfessionalId('');
    setIsSharedCost(false);
    setAllocationMethod('manual_percentual');
    setAllocationCriterionNote('');
    setAllocations(
      profiles
        .filter((p) => p.active)
        .slice(0, 2)
        .map((p, idx) => ({
          id: `new-slice-${idx}`,
          targetType: 'profile',
          targetId: p.id,
          targetLabel: p.name,
          percentageBp: idx === 0 ? 6000 : 4000,
        }))
    );
    setNotes('');
    setModalOpen(true);
  };

  const openEdit = (item: PricingCostItem) => {
    setEditing(item);
    setDescription(item.description);
    setCategory(item.category);
    setNature(item.nature);
    setAmountInput(centsToInputValue(item.amountCents));
    setPeriodicity(item.periodicity);
    setEffectiveDate(item.effectiveDate);
    setProfileId(item.profileId ?? profiles[0]?.id ?? '');
    setCostCenterId(item.costCenterId ?? '');
    setResponsibility(item.responsibility);
    setIncludeInOperationalCost(item.includeInOperationalCost);
    setRemunerationKind(item.remunerationKind);
    setProfessionalId(item.professionalId ?? '');
    setIsSharedCost(item.isSharedCost);
    setAllocationMethod(item.allocationMethod ?? 'manual_percentual');
    setAllocationCriterionNote(item.allocationCriterionNote ?? '');
    setAllocations(item.allocations ? item.allocations.map((s) => ({ ...s })) : []);
    setNotes(item.notes ?? '');
    setModalOpen(true);
  };

  const previewAmountCents = parseCurrencyInputToCents(amountInput) ?? 0;
  const previewMonthlyCents = computeMonthlyEquivalentCents(previewAmountCents, periodicity);
  const previewAllocEval = useMemo(
    () => evaluateSharedCostAllocation(previewMonthlyCents, allocations),
    [previewMonthlyCents, allocations]
  );

  const applyEqualSplit = () => {
    const activeProfs = profiles.filter((p) => p.active);
    setAllocations(
      buildAutoAllocationSlices(
        'divisao_igualitaria',
        activeProfs.map((p) => ({
          targetType: 'profile',
          targetId: p.id,
          targetLabel: p.name,
        }))
      )
    );
    setAllocationMethod('divisao_igualitaria');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedAmount = parseCurrencyInputToCents(amountInput);
    if (parsedAmount === null) {
      showToast('error', 'Informe um valor monetário válido no formato pt-BR (ex.: 1.250,00).');
      return;
    }

    setSaving(true);
    const payload = {
      profileId: isSharedCost ? undefined : profileId || undefined,
      costCenterId: costCenterId || undefined,
      category,
      nature,
      description,
      amountCents: parsedAmount,
      periodicity,
      effectiveDate,
      responsibility,
      includeInOperationalCost: nature === 'investimento' ? false : includeInOperationalCost,
      remunerationKind,
      professionalId: professionalId || undefined,
      isSharedCost,
      allocationMethod: isSharedCost ? allocationMethod : undefined,
      allocationCriterionNote: isSharedCost ? allocationCriterionNote : undefined,
      allocations: isSharedCost ? allocations : undefined,
      active: editing ? editing.active : true,
      notes,
    };

    const res = editing
      ? await pricingService.updatePricingCost(editing.id, payload)
      : await pricingService.createPricingCost(payload);
    setSaving(false);

    if (!res.ok) {
      showToast('error', res.error ?? 'Erro ao salvar custo.');
      return;
    }
    await refresh();
    setModalOpen(false);
    showToast('success', editing ? 'Custo atualizado.' : 'Custo cadastrado com sucesso.');
  };

  const handleImportSelected = async () => {
    if (selectedImportCats.length === 0) {
      showToast('error', 'Selecione ao menos uma categoria de despesa para importar.');
      return;
    }
    const res = await pricingService.importSelectedFinancialCosts({
      targetProfileId: importProfileId,
      periodStart: importStart,
      periodEnd: importEnd,
      selectedFinancialCategoryIds: selectedImportCats,
    });
    if (!res.ok) {
      showToast('error', res.error ?? 'Erro na importação seletiva.');
      return;
    }
    await refresh();
    setSelectedImportCats([]);
    setImportModalOpen(false);
    showToast(
      'success',
      `${res.data?.importedCount ?? 0} custo(s) importado(s) do financeiro como média mensal de planejamento.`
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[#142D40]">
            Gestão de custos fixos, compartilhados e remuneração fixa
          </h2>
          <p className="text-xs text-[#64748B] mt-0.5">
            A equivalência mensal serve ao planejamento econômico e não representa desembolso efetivo
            de caixa. Investimentos e custos de terceiros não entram automaticamente.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            onClick={() => {
              setImportProfileId(profiles[0]?.id ?? '');
              setSelectedImportCats([]);
              setImportModalOpen(true);
            }}
          >
            <Download className="w-4 h-4" />
            Importar do Financeiro
          </Button>
          <Button onClick={openCreate}>
            <Plus className="w-4 h-4" />
            Novo custo
          </Button>
        </div>
      </div>

      {/* Summary per structure */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {profileSummaries.map(({ profile, breakdown }) => (
          <div key={profile.id} className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs font-semibold text-[#142D40] truncate">{profile.name}</div>
            <div className="text-lg font-semibold text-[#24677D] mt-1 tabular-nums">
              {formatCentsBRL(breakdown.totalAllocatedFixedMonthlyCents)}
              <span className="text-[11px] font-normal text-[#64748B]"> /mês</span>
            </div>
            <div className="text-[11px] text-[#64748B] mt-1">
              Diretos: {formatCentsBRL(breakdown.directFixedMonthlyCents)} · Rateios:{' '}
              {formatCentsBRL(breakdown.sharedAllocatedMonthlyCents)}
            </div>
          </div>
        ))}
      </div>

      {globalAlerts.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-900">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Alertas de duplicidade ou rateio pendente</span>
          </div>
          <ul className="list-disc list-inside text-xs text-amber-800 space-y-0.5">
            {globalAlerts.map((a, i) => (
              <li key={i}>{a}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Filter */}
      <div className="flex items-center gap-2 flex-wrap">
        <label htmlFor="cost-filter-prof" className="text-xs font-semibold text-[#172B3A]">
          Filtrar por estrutura:
        </label>
        <select
          id="cost-filter-prof"
          value={profileFilter}
          onChange={(e) => setProfileFilter(e.target.value)}
          className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-[#172B3A]"
        >
          <option value="all">Todos os lançamentos ({costItems.length})</option>
          <option value="shared">Somente custos compartilhados</option>
          {profiles.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F4F7FA] border-b border-slate-200 text-[11px] font-semibold text-[#64748B]">
                <th className="px-4 py-2.5">Descrição / Categoria</th>
                <th className="px-4 py-2.5">Natureza / Origem</th>
                <th className="px-4 py-2.5">Alocação / Rateio</th>
                <th className="px-4 py-2.5 text-right">Valor (periodicidade)</th>
                <th className="px-4 py-2.5 text-right">Equiv. mensal</th>
                <th className="px-4 py-2.5 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs text-[#172B3A]">
              {visibleCosts.map((item) => {
                const allocEval = item.isSharedCost
                  ? evaluateSharedCostAllocation(item.monthlyEquivalentCents, item.allocations ?? [])
                  : null;
                return (
                  <tr
                    key={item.id}
                    className={`hover:bg-slate-50/70 ${!item.active ? 'opacity-60' : ''}`}
                  >
                    <td className="px-4 py-3">
                      <div className="font-semibold text-[#142D40]">{item.description}</div>
                      <div className="text-[11px] text-[#64748B]">
                        {FIXED_COST_CATEGORY_LABELS[item.category]} · Resp.:{' '}
                        {EXPENSE_RESPONSIBILITY_LABELS[item.responsibility]}
                        {!item.includeInOperationalCost && (
                          <span className="text-amber-700 font-medium">
                            {' '}
                            · Fora do custo operacional
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div>{COST_NATURE_LABELS[item.nature]}</div>
                      <div className="text-[11px] text-[#64748B]">
                        {item.origin === 'financeiro_importado'
                          ? 'Importado do Financeiro'
                          : 'Planejamento manual'}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {item.isSharedCost ? (
                        <div className="space-y-0.5">
                          <div className="inline-flex items-center gap-1 font-medium text-[#24677D]">
                            <Share2 className="w-3 h-3" />
                            <span>
                              Compartilhado (
                              {formatBasisPointsPercent(allocEval?.totalAllocatedBp ?? 0)})
                            </span>
                          </div>
                          {(allocEval?.sliceAmounts ?? []).map((sa) => (
                            <div key={sa.slice.id} className="text-[11px] text-[#64748B]">
                              {sa.slice.targetLabel}:{' '}
                              {formatBasisPointsPercent(sa.slice.percentageBp)} (
                              {formatCentsBRL(sa.allocatedMonthlyCents)})
                            </div>
                          ))}
                          {allocEval && allocEval.unallocatedBp > 0 && (
                            <div className="text-[11px] text-amber-700">
                              Não distribuído: {formatBasisPointsPercent(allocEval.unallocatedBp)} (
                              {formatCentsBRL(allocEval.unallocatedCents)})
                            </div>
                          )}
                        </div>
                      ) : (
                        <span>
                          {item.profileId
                            ? (profileMap.get(item.profileId)?.name ?? 'Estrutura')
                            : 'Sem vínculo'}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap">
                      <div>{formatCentsBRL(item.amountCents)}</div>
                      <div className="text-[11px] text-[#64748B]">
                        {COST_PERIODICITY_LABELS[item.periodicity]}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums whitespace-nowrap">
                      {formatCentsBRL(item.monthlyEquivalentCents)}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <Button size="sm" variant="ghost" onClick={() => openEdit(item)}>
                          <Edit2 className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={async () => {
                            await pricingService.togglePricingCostActive(item.id, !item.active);
                            await refresh();
                          }}
                          title={item.active ? 'Desativar' : 'Reativar'}
                        >
                          <Power className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {visibleCosts.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-xs text-[#64748B]">
                    Nenhum custo cadastrado para este filtro.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Editar custo de precificação' : 'Novo custo fixo / compartilhado'}
        size="lg"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <InputField
              id="cost-desc"
              label="Descrição"
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ex.: Aluguel da sala clínica"
            />
            <SelectField
              id="cost-cat"
              label="Categoria"
              value={category}
              onChange={(e) => setCategory(e.target.value as FixedCostCategory)}
            >
              {(Object.keys(FIXED_COST_CATEGORY_LABELS) as FixedCostCategory[]).map((k) => (
                <option key={k} value={k}>
                  {FIXED_COST_CATEGORY_LABELS[k]}
                </option>
              ))}
            </SelectField>
            <SelectField
              id="cost-nature"
              label="Classificação econômica"
              value={nature}
              onChange={(e) => {
                const next = e.target.value as PricingCostNature;
                setNature(next);
                if (next === 'investimento') setIncludeInOperationalCost(false);
                if (next === 'custo_compartilhado') setIsSharedCost(true);
              }}
            >
              {(Object.keys(COST_NATURE_LABELS) as PricingCostNature[]).map((k) => (
                <option key={k} value={k}>
                  {COST_NATURE_LABELS[k]}
                </option>
              ))}
            </SelectField>
            <SelectField
              id="cost-resp"
              label="Responsabilidade financeira"
              value={responsibility}
              onChange={(e) => setResponsibility(e.target.value as ExpenseResponsibilityParty)}
            >
              {(Object.keys(EXPENSE_RESPONSIBILITY_LABELS) as ExpenseResponsibilityParty[]).map(
                (k) => (
                  <option key={k} value={k}>
                    {EXPENSE_RESPONSIBILITY_LABELS[k]}
                  </option>
                )
              )}
            </SelectField>
            <InputField
              id="cost-amt"
              label="Valor na periodicidade (R$)"
              required
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              placeholder="1.250,00"
              hint={`Equivalência mensal estimada: ${formatCentsBRL(previewMonthlyCents)}`}
            />
            <SelectField
              id="cost-period"
              label="Periodicidade"
              value={periodicity}
              onChange={(e) => setPeriodicity(e.target.value as CostPeriodicity)}
            >
              {(Object.keys(COST_PERIODICITY_LABELS) as CostPeriodicity[]).map((k) => (
                <option key={k} value={k}>
                  {COST_PERIODICITY_LABELS[k]}
                </option>
              ))}
            </SelectField>
            <InputField
              id="cost-eff"
              label="Data de vigência"
              type="date"
              required
              value={effectiveDate}
              onChange={(e) => setEffectiveDate(e.target.value)}
            />
            <SelectField
              id="cost-cc"
              label="Centro de custo (opcional)"
              value={costCenterId}
              onChange={(e) => setCostCenterId(e.target.value)}
            >
              <option value="">Sem centro de custo</option>
              {costCenters.map((cc) => (
                <option key={cc.id} value={cc.id}>
                  {cc.name}
                </option>
              ))}
            </SelectField>
            <SelectField
              id="cost-rem-kind"
              label="Remuneração profissional (se aplicável)"
              value={remunerationKind}
              onChange={(e) => setRemunerationKind(e.target.value as ProfessionalRemunerationKind)}
            >
              {(Object.keys(REMUNERATION_KIND_LABELS) as ProfessionalRemunerationKind[]).map((k) => (
                <option key={k} value={k}>
                  {REMUNERATION_KIND_LABELS[k]}
                </option>
              ))}
            </SelectField>
            {remunerationKind !== 'nenhuma' && (
              <SelectField
                id="cost-prof-link"
                label="Profissional remunerado"
                value={professionalId}
                onChange={(e) => setProfessionalId(e.target.value)}
              >
                <option value="">Selecione</option>
                {professionals.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </SelectField>
            )}
          </div>

          <div className="space-y-2 pt-1">
            <label className="flex items-center gap-2 text-xs text-[#172B3A] cursor-pointer">
              <input
                type="checkbox"
                checked={includeInOperationalCost}
                disabled={nature === 'investimento'}
                onChange={(e) => setIncludeInOperationalCost(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>
                Incluir no custo operacional mensal de precificação (investimentos são excluídos
                automaticamente).
              </span>
            </label>
            <label className="flex items-center gap-2 text-xs text-[#172B3A] cursor-pointer">
              <input
                type="checkbox"
                checked={isSharedCost}
                onChange={(e) => setIsSharedCost(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>Custo compartilhado entre estruturas (aplicar rateio sem duplicidade).</span>
            </label>
          </div>

          {!isSharedCost ? (
            <SelectField
              id="cost-profile"
              label="Estrutura de atendimento"
              required
              value={profileId}
              onChange={(e) => setProfileId(e.target.value)}
            >
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </SelectField>
          ) : (
            <div className="bg-[#F4F7FA] border border-slate-200 rounded-lg p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="text-xs font-semibold text-[#142D40]">
                  Distribuição do custo compartilhado (máximo 100%)
                </div>
                <Button type="button" size="sm" variant="secondary" onClick={applyEqualSplit}>
                  Divisão igualitária
                </Button>
              </div>
              <SelectField
                id="cost-alloc-method"
                label="Método de rateio"
                value={allocationMethod}
                onChange={(e) => setAllocationMethod(e.target.value as SharedCostAllocationMethod)}
              >
                {(Object.keys(ALLOCATION_METHOD_LABELS) as SharedCostAllocationMethod[]).map(
                  (m) => (
                    <option key={m} value={m}>
                      {ALLOCATION_METHOD_LABELS[m]}
                    </option>
                  )
                )}
              </SelectField>

              <div className="space-y-2">
                {profiles
                  .filter((p) => p.active)
                  .map((p) => {
                    const existingSlice = allocations.find((a) => a.targetId === p.id);
                    const pctStr = existingSlice
                      ? String(existingSlice.percentageBp / 100)
                      : '0';
                    return (
                      <div key={p.id} className="flex items-center justify-between gap-3 text-xs">
                        <span className="text-[#172B3A] truncate">{p.name}</span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            step={0.5}
                            value={pctStr}
                            onChange={(e) => {
                              const num = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                              const bp = Math.round(num * 100);
                              setAllocations((prev) => {
                                const without = prev.filter((s) => s.targetId !== p.id);
                                if (bp === 0) return without;
                                return [
                                  ...without,
                                  {
                                    id: existingSlice?.id ?? `slice-${p.id}`,
                                    targetType: 'profile',
                                    targetId: p.id,
                                    targetLabel: p.name,
                                    percentageBp: bp,
                                  },
                                ];
                              });
                            }}
                            className="w-20 h-8 rounded-md border border-slate-300 bg-white px-2 text-right text-xs"
                          />
                          <span className="text-[#64748B]">%</span>
                        </div>
                      </div>
                    );
                  })}
              </div>

              <div
                className={`text-xs pt-2 border-t border-slate-200 ${
                  previewAllocEval.valid ? 'text-[#172B3A]' : 'text-red-700 font-medium'
                }`}
              >
                {previewAllocEval.valid ? (
                  <span>
                    Total alocado: <strong>{formatBasisPointsPercent(previewAllocEval.totalAllocatedBp)}</strong>{' '}
                    ({formatCentsBRL(previewAllocEval.allocatedTotalCents)}) · Não distribuído:{' '}
                    <strong>{formatBasisPointsPercent(previewAllocEval.unallocatedBp)}</strong> (
                    {formatCentsBRL(previewAllocEval.unallocatedCents)})
                  </span>
                ) : (
                  <span>{previewAllocEval.error}</span>
                )}
              </div>
            </div>
          )}

          <TextareaField
            id="cost-notes"
            label="Observações"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
          />

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Salvando...' : editing ? 'Salvar alterações' : 'Cadastrar custo'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Selective Financial Import Modal */}
      <Modal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        title="Importação seletiva de despesas do Financeiro"
        size="lg"
      >
        <div className="space-y-4">
          <p className="text-xs text-[#64748B]">
            Consulta apenas as contas a pagar registradas no módulo Financeiro no período escolhido
            para sugerir médias mensais de planejamento. Nenhuma movimentação financeira é criada ou
            modificada.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <SelectField
              id="imp-prof"
              label="Estrutura de destino"
              value={importProfileId}
              onChange={(e) => setImportProfileId(e.target.value)}
            >
              {profiles.filter((p) => p.active).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </SelectField>
            <InputField
              id="imp-start"
              label="Período inicial"
              type="date"
              value={importStart}
              onChange={(e) => setImportStart(e.target.value)}
            />
            <InputField
              id="imp-end"
              label="Período final"
              type="date"
              value={importEnd}
              onChange={(e) => setImportEnd(e.target.value)}
            />
          </div>

          <div className="border border-slate-200 rounded-lg divide-y divide-slate-200 max-h-72 overflow-y-auto">
            {importCandidates.map((cand) => {
              const checked = selectedImportCats.includes(cand.financialCategoryId);
              return (
                <label
                  key={cand.financialCategoryId}
                  className={`flex items-start justify-between gap-3 p-3 text-xs ${
                    cand.alreadyImportedForPeriod
                      ? 'bg-slate-50 opacity-60'
                      : 'hover:bg-slate-50 cursor-pointer'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <input
                      type="checkbox"
                      disabled={cand.alreadyImportedForPeriod}
                      checked={checked}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedImportCats((prev) => [...prev, cand.financialCategoryId]);
                        } else {
                          setSelectedImportCats((prev) =>
                            prev.filter((id) => id !== cand.financialCategoryId)
                          );
                        }
                      }}
                      className="mt-0.5 rounded border-slate-300"
                    />
                    <div>
                      <div className="font-semibold text-[#142D40]">
                        {cand.financialCategoryName}
                      </div>
                      <div className="text-[11px] text-[#64748B]">
                        {cand.payablesCount} título(s) · Total no período:{' '}
                        {formatCentsBRL(cand.periodTotalCents)} ({cand.monthsInPeriod} mês/meses)
                      </div>
                      {cand.potentialDuplicateWithManual && (
                        <div className="text-[11px] text-amber-700 font-medium mt-0.5">
                          Possível duplicidade: já existe lançamento manual na categoria "
                          {FIXED_COST_CATEGORY_LABELS[cand.suggestedFixedCategory]}".
                        </div>
                      )}
                      {cand.alreadyImportedForPeriod && (
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          Já importado para este perfil e período.
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <div className="font-semibold text-[#24677D]">
                      {formatCentsBRL(cand.monthlyAverageCents)}
                    </div>
                    <div className="text-[10px] text-[#64748B]">média/mês</div>
                  </div>
                </label>
              );
            })}
            {importCandidates.length === 0 && (
              <div className="p-4 text-center text-xs text-[#64748B]">
                Nenhuma conta a pagar elegível encontrada no período informado.
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <Button type="button" variant="secondary" onClick={() => setImportModalOpen(false)}>
              Fechar
            </Button>
            <Button
              type="button"
              disabled={selectedImportCats.length === 0}
              onClick={handleImportSelected}
            >
              Importar selecionadas ({selectedImportCats.length})
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
