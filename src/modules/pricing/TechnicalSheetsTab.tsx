import React, { useMemo, useState } from 'react';
import { Activity, Edit2, History, Package, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { InputField, SelectField, TextareaField } from '@/src/components/ui/FormFields';
import { Modal } from '@/src/components/ui/Modal';
import {
  centsToInputValue,
  formatBasisPointsPercent,
  formatCentsBRL,
  parseCurrencyInputToCents,
  parseOptionalCurrencyInputToCents,
} from '@/src/domain/financialMath';
import { EXPENSE_RESPONSIBILITY_LABELS } from '@/src/domain/pricing/careStructureRules';
import {
  computeMaterialUnitCost,
  computeMaterialUsageCostCents,
  MATERIAL_CATEGORY_LABELS,
  recalculateSheetItemsWithLatestMaterials,
  summarizeTechnicalSheetCosts,
  TECHNICAL_SHEET_ITEM_KIND_LABELS,
} from '@/src/domain/pricing/technicalSheetRules';
import { useClinicData } from '@/src/hooks/useClinicData';
import { pricingService } from '@/src/services/pricingService';
import { deriveMovingWeightedAverageState } from '@/src/domain/inventory/stockLedgerRules';
import {
  ExpenseResponsibilityParty,
  PricingMaterialCategory,
  PricingMaterialItem,
  ProcedureTechnicalSheet,
  TechnicalSheetItemKind,
} from '@/src/types/models';

interface DraftSheetLine {
  localId: string;
  kind: TechnicalSheetItemKind;
  materialId: string;
  inventoryProductId: string;
  description: string;
  quantity: string;
  unitLabel: string;
  unitCostInput: string;
  lossPct: string;
  paidDirectlyByPatientToThirdParty: boolean;
  responsibility: ExpenseResponsibilityParty;
  isVariableCost: boolean;
}

export function TechnicalSheetsTab() {
  const { snapshot, refresh } = useClinicData();
  const { showToast } = useToast();

  const [subView, setSubView] = useState<'fichas' | 'materiais'>('fichas');
  const [showHistorical, setShowHistorical] = useState(false);

  const materials = snapshot?.pricingMaterials ?? [];
  const inventoryProducts = useMemo(
    () => (snapshot?.inventoryProducts ?? []).filter((p) => p.active),
    [snapshot]
  );
  const inventoryMovements = snapshot?.inventoryMovements ?? [];
  const sheets = snapshot?.procedureTechnicalSheets ?? [];
  const procedures = snapshot?.procedures ?? [];
  const profiles = snapshot?.careStructureProfiles ?? [];
  const professionals = snapshot?.professionals ?? [];

  const procMap = useMemo(() => new Map(procedures.map((p) => [p.id, p])), [procedures]);
  const profileMap = useMemo(() => new Map(profiles.map((p) => [p.id, p])), [profiles]);
  const matMap = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);
  const invProdMap = useMemo(
    () => new Map(inventoryProducts.map((p) => [p.id, p])),
    [inventoryProducts]
  );

  // Material modal state
  const [matModalOpen, setMatModalOpen] = useState(false);
  const [editingMat, setEditingMat] = useState<PricingMaterialItem | null>(null);
  const [matName, setMatName] = useState('');
  const [matCategory, setMatCategory] = useState<PricingMaterialCategory>('material_clinico');
  const [purchaseUnit, setPurchaseUnit] = useState('caixa');
  const [purchaseQty, setPurchaseQty] = useState('1');
  const [purchaseTotalInput, setPurchaseTotalInput] = useState('');
  const [usageUnit, setUsageUnit] = useState('unidade');
  const [conversionFactor, setConversionFactor] = useState('100');
  const [defaultLossPct, setDefaultLossPct] = useState('0');
  const [stockCode, setStockCode] = useState('');
  const [matNotes, setMatNotes] = useState('');

  // Technical Sheet modal state
  const [sheetModalOpen, setSheetModalOpen] = useState(false);
  const [editingSheet, setEditingSheet] = useState<ProcedureTechnicalSheet | null>(null);
  const [sheetProcedureId, setSheetProcedureId] = useState('');
  const [sheetProfileId, setSheetProfileId] = useState('');
  const [sheetProfId, setSheetProfId] = useState('');
  const [techniqueLabel, setTechniqueLabel] = useState('');
  const [durationMin, setDurationMin] = useState('60');
  const [directRentalInput, setDirectRentalInput] = useState('0,00');
  const [addRemunInput, setAddRemunInput] = useState('0,00');
  const [createNewVersion, setCreateNewVersion] = useState(true);
  const [sheetNotes, setSheetNotes] = useState('');
  const [lines, setLines] = useState<DraftSheetLine[]>([]);
  const [saving, setSaving] = useState(false);

  const visibleSheets = useMemo(
    () => (showHistorical ? sheets : sheets.filter((s) => s.isCurrentVersion)),
    [sheets, showHistorical]
  );

  // Material Modal Helpers
  const openCreateMat = () => {
    setEditingMat(null);
    setMatName('');
    setMatCategory('material_clinico');
    setPurchaseUnit('caixa');
    setPurchaseQty('1');
    setPurchaseTotalInput('');
    setUsageUnit('unidade');
    setConversionFactor('100');
    setDefaultLossPct('0');
    setStockCode('');
    setMatNotes('');
    setMatModalOpen(true);
  };

  const openEditMat = (mat: PricingMaterialItem) => {
    setEditingMat(mat);
    setMatName(mat.name);
    setMatCategory(mat.category);
    setPurchaseUnit(mat.purchaseUnit);
    setPurchaseQty(String(mat.purchaseQuantity));
    setPurchaseTotalInput(centsToInputValue(mat.purchaseTotalCents));
    setUsageUnit(mat.usageUnit);
    setConversionFactor(String(mat.conversionFactor));
    setDefaultLossPct(String(mat.defaultLossBp / 100));
    setStockCode(mat.futureStockItemCode ?? '');
    setMatNotes(mat.notes ?? '');
    setMatModalOpen(true);
  };

  const handleSaveMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    const totalCents = parseCurrencyInputToCents(purchaseTotalInput);
    if (totalCents === null) {
      showToast('error', 'Informe o valor total adquirido no formato pt-BR (ex.: 80,00).');
      return;
    }
    setSaving(true);
    const payload = {
      name: matName,
      category: matCategory,
      purchaseUnit,
      purchaseQuantity: Number(purchaseQty.replace(',', '.')) || 0,
      purchaseTotalCents: totalCents,
      usageUnit,
      conversionFactor: Number(conversionFactor.replace(',', '.')) || 0,
      defaultLossBp: Math.round((Number(defaultLossPct.replace(',', '.')) || 0) * 100),
      futureStockItemCode: stockCode || undefined,
      active: editingMat ? editingMat.active : true,
      notes: matNotes,
    };
    const res = editingMat
      ? await pricingService.updateMaterial(editingMat.id, payload)
      : await pricingService.createMaterial(payload);
    setSaving(false);
    if (!res.ok) {
      showToast('error', res.error ?? 'Erro ao salvar material.');
      return;
    }
    await refresh();
    setMatModalOpen(false);
    showToast(
      'success',
      editingMat
        ? 'Material atualizado (orçamentos e versões históricas preservados).'
        : 'Material cadastrado com sucesso.'
    );
  };

  // Sheet Modal Helpers
  const openCreateSheet = () => {
    setEditingSheet(null);
    setSheetProcedureId(procedures[0]?.id ?? '');
    setSheetProfileId(profiles[0]?.id ?? '');
    setSheetProfId('');
    setTechniqueLabel('Protocolo Econômico Padrão');
    setDurationMin(String(procedures[0]?.defaultDurationMinutes ?? 60));
    setDirectRentalInput('0,00');
    setAddRemunInput('0,00');
    setCreateNewVersion(true);
    setSheetNotes('');
    setLines([]);
    setSheetModalOpen(true);
  };

  const openEditSheet = (sheet: ProcedureTechnicalSheet) => {
    setEditingSheet(sheet);
    setSheetProcedureId(sheet.procedureId);
    setSheetProfileId(sheet.profileId);
    setSheetProfId(sheet.professionalId ?? '');
    setTechniqueLabel(sheet.techniqueLabel);
    setDurationMin(String(sheet.estimatedDurationMinutes));
    setDirectRentalInput(centsToInputValue(sheet.directStructureRentalCents));
    setAddRemunInput(centsToInputValue(sheet.additionalProfessionalRemunerationCents));
    setCreateNewVersion(true);
    setSheetNotes(sheet.notes ?? '');
    setLines(
      sheet.items.map((it) => ({
        localId: it.id,
        kind: it.kind,
        materialId: it.materialId ?? '',
        inventoryProductId: it.inventoryProductId ?? '',
        description: it.description,
        quantity: String(it.quantity),
        unitLabel: it.unitLabel,
        unitCostInput: centsToInputValue(it.unitCostCents),
        lossPct: String(it.lossBp / 100),
        paidDirectlyByPatientToThirdParty: it.paidDirectlyByPatientToThirdParty,
        responsibility: it.responsibility,
        isVariableCost: it.isVariableCost,
      }))
    );
    setSheetModalOpen(true);
  };

  const addSheetLine = (kind: TechnicalSheetItemKind = 'material') => {
    const firstMat = materials[0];
    setLines((prev) => [
      ...prev,
      {
        localId: `ln-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        kind,
        materialId: kind === 'material' ? (firstMat?.id ?? '') : '',
        inventoryProductId: '',
        description: kind === 'material' ? (firstMat?.name ?? '') : '',
        quantity: '1',
        unitLabel: kind === 'material' ? (firstMat?.usageUnit ?? 'un') : 'ato',
        unitCostInput:
          kind === 'material' && firstMat
            ? centsToInputValue(computeMaterialUnitCost(firstMat).unitCostRoundedCents)
            : '0,00',
        lossPct: kind === 'material' && firstMat ? String(firstMat.defaultLossBp / 100) : '0',
        paidDirectlyByPatientToThirdParty: kind === 'taxa_hospitalar',
        responsibility: kind === 'taxa_hospitalar' ? 'hospital' : 'clinica',
        isVariableCost: true,
      },
    ]);
  };

  const handleRecalculateFromCatalog = () => {
    const updated = recalculateSheetItemsWithLatestMaterials(
      lines.map((l) => ({
        id: l.localId,
        kind: l.kind,
        materialId: l.materialId || undefined,
        inventoryProductId: l.inventoryProductId || undefined,
        description: l.description,
        quantity: Number(l.quantity.replace(',', '.')) || 0,
        unitLabel: l.unitLabel,
        unitCostCents: parseCurrencyInputToCents(l.unitCostInput) ?? 0,
        lossBp: Math.round((Number(l.lossPct.replace(',', '.')) || 0) * 100),
        computedCostCents: 0,
        paidDirectlyByPatientToThirdParty: l.paidDirectlyByPatientToThirdParty,
        responsibility: l.responsibility,
        isVariableCost: l.isVariableCost,
      })),
      materials
    );
    setLines(
      updated.map((u) => {
        let nextUnitCostCents = u.unitCostCents;
        if (u.inventoryProductId && !u.materialId && snapshot) {
          const invProd = invProdMap.get(u.inventoryProductId);
          if (invProd) {
            const avg = deriveMovingWeightedAverageState({
              movements: inventoryMovements,
              organizationId: snapshot.organization.id,
              productId: invProd.id,
            });
            nextUnitCostCents =
              avg.averageUnitCostCents || invProd.referenceCostCents || u.unitCostCents;
          }
        }
        return {
          localId: u.id,
          kind: u.kind,
          materialId: u.materialId ?? '',
          inventoryProductId: u.inventoryProductId ?? '',
          description: u.description,
          quantity: String(u.quantity),
          unitLabel: u.unitLabel,
          unitCostInput: centsToInputValue(nextUnitCostCents),
          lossPct: String(u.lossBp / 100),
          paidDirectlyByPatientToThirdParty: u.paidDirectlyByPatientToThirdParty,
          responsibility: u.responsibility,
          isVariableCost: u.isVariableCost,
        };
      })
    );
    showToast('info', 'Custos dos materiais atualizados nesta edição conforme catálogo vigente.');
  };

  const handleSaveSheet = async (e: React.FormEvent) => {
    e.preventDefault();
    const directRent = parseOptionalCurrencyInputToCents(directRentalInput);
    const addRemun = parseOptionalCurrencyInputToCents(addRemunInput);
    if (directRent === null || addRemun === null) {
      showToast('error', 'Informe valores monetários válidos no formato pt-BR.');
      return;
    }

    const parsedItems = [];
    for (const l of lines) {
      const unitCents = parseCurrencyInputToCents(l.unitCostInput);
      if (unitCents === null) {
        showToast('error', `Custo unitário inválido no item "${l.description || 'sem nome'}".`);
        return;
      }
      parsedItems.push({
        id: l.localId,
        kind: l.kind,
        materialId: l.kind === 'material' && l.materialId ? l.materialId : undefined,
        inventoryProductId:
          l.kind === 'material' && l.inventoryProductId ? l.inventoryProductId : undefined,
        description: l.description || 'Item de custo direto',
        quantity: Number(l.quantity.replace(',', '.')) || 0,
        unitLabel: l.unitLabel || 'un',
        unitCostCents: unitCents,
        lossBp: Math.round((Number(l.lossPct.replace(',', '.')) || 0) * 100),
        paidDirectlyByPatientToThirdParty: l.paidDirectlyByPatientToThirdParty,
        responsibility: l.responsibility,
        isVariableCost: l.isVariableCost,
      });
    }

    setSaving(true);
    const res = await pricingService.saveTechnicalSheet(
      {
        procedureId: sheetProcedureId,
        profileId: sheetProfileId,
        professionalId: sheetProfId || undefined,
        techniqueLabel,
        estimatedDurationMinutes: Number(durationMin) || 0,
        directStructureRentalCents: directRent,
        additionalProfessionalRemunerationCents: addRemun,
        items: parsedItems,
        notes: sheetNotes,
        createNewVersion,
      },
      editingSheet?.id
    );
    setSaving(false);
    if (!res.ok) {
      showToast('error', res.error ?? 'Erro ao salvar ficha técnica.');
      return;
    }
    await refresh();
    setSheetModalOpen(false);
    showToast(
      'success',
      editingSheet && createNewVersion
        ? `Nova versão v${res.data?.versionNumber} criada preservando a versão anterior.`
        : 'Ficha técnica salva com sucesso.'
    );
  };

  return (
    <div className="space-y-5">
      {/* Sub-view switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setSubView('fichas')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
              subView === 'fichas' ? 'bg-[#142D40] text-white' : 'text-[#172B3A] hover:bg-slate-100'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            Fichas técnicas ({sheets.filter((s) => s.isCurrentVersion).length})
          </button>
          <button
            type="button"
            onClick={() => setSubView('materiais')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
              subView === 'materiais'
                ? 'bg-[#142D40] text-white'
                : 'text-[#172B3A] hover:bg-slate-100'
            }`}
          >
            <Package className="w-3.5 h-3.5" />
            Materiais e insumos ({materials.length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          {subView === 'fichas' && (
            <label className="inline-flex items-center gap-1.5 text-xs text-[#64748B] cursor-pointer">
              <input
                type="checkbox"
                checked={showHistorical}
                onChange={(e) => setShowHistorical(e.target.checked)}
                className="rounded border-slate-300"
              />
              Mostrar versões históricas
            </label>
          )}
          <Button onClick={subView === 'fichas' ? openCreateSheet : openCreateMat}>
            <Plus className="w-4 h-4" />
            {subView === 'fichas' ? 'Nova ficha técnica' : 'Novo material / insumo'}
          </Button>
        </div>
      </div>

      {/* VIEW 1: Technical Sheets */}
      {subView === 'fichas' && (
        <div className="space-y-4">
          <p className="text-xs text-[#64748B]">
            Fichas técnicas são instrumentos de planejamento econômico (não constituem protocolos
            clínicos). Itens pagos diretamente pelo paciente a terceiros (hospital, OPME) são
            exibidos separadamente sem distorcer a receita ou despesa do profissional.
          </p>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {visibleSheets.map((sheet) => {
              const proc = procMap.get(sheet.procedureId);
              const prof = profileMap.get(sheet.profileId);
              const sum = summarizeTechnicalSheetCosts(sheet, prof);
              return (
                <div
                  key={sheet.id}
                  className={`bg-white border rounded-xl p-5 space-y-3 ${
                    sheet.isCurrentVersion ? 'border-slate-200' : 'border-slate-200 bg-slate-50/70'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-[#142D40]">
                          {proc?.code} · {proc?.name ?? 'Procedimento'}
                        </span>
                        <span className="text-[11px] font-mono text-[#24677D]">
                          v{sheet.versionNumber}
                          {!sheet.isCurrentVersion && ' (Histórica)'}
                        </span>
                      </div>
                      <div className="text-xs text-[#64748B] mt-0.5">
                        {sheet.techniqueLabel} · Estrutura:{' '}
                        <strong className="text-[#172B3A]">{prof?.name ?? '—'}</strong> ·{' '}
                        {sheet.estimatedDurationMinutes} min
                      </div>
                    </div>
                    {sheet.isCurrentVersion && (
                      <Button size="sm" variant="secondary" onClick={() => openEditSheet(sheet)}>
                        <Edit2 className="w-3.5 h-3.5" />
                        Nova versão / editar
                      </Button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 bg-[#F4F7FA] rounded-lg p-3 text-xs">
                    <div>
                      <span className="text-[11px] text-[#64748B] block">Custos diretos próprios</span>
                      <strong className="text-[#142D40] tabular-nums">
                        {formatCentsBRL(sum.totalProfileDirectCostCents)}
                      </strong>
                    </div>
                    <div>
                      <span className="text-[11px] text-[#64748B] block">Remun. adicional</span>
                      <strong className="text-[#142D40] tabular-nums">
                        {formatCentsBRL(sum.additionalProfessionalRemunerationCents)}
                      </strong>
                    </div>
                    <div>
                      <span className="text-[11px] text-[#64748B] block">Paciente → Terceiros</span>
                      <strong className="text-[#24677D] tabular-nums">
                        {formatCentsBRL(sum.paidDirectlyByPatientToThirdPartyCents)}
                      </strong>
                    </div>
                  </div>

                  <div className="text-xs divide-y divide-slate-100">
                    {sheet.items.map((it) => (
                      <div key={it.id} className="py-1.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-[#172B3A]">{it.description}</span>
                          <span className="text-[11px] text-[#64748B] ml-1.5">
                            ({it.quantity} {it.unitLabel}
                            {it.lossBp > 0 ? ` +${formatBasisPointsPercent(it.lossBp)} perda` : ''})
                          </span>
                          {it.paidDirectlyByPatientToThirdParty && (
                            <span className="ml-1.5 text-[10px] font-medium text-[#24677D]">
                              [Pago direto pelo paciente a terceiros]
                            </span>
                          )}
                        </div>
                        <span className="tabular-nums font-medium shrink-0">
                          {formatCentsBRL(it.computedCostCents)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* VIEW 2: Materials & Supplies Catalog */}
      {subView === 'materiais' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F4F7FA] border-b border-slate-200 text-[11px] font-semibold text-[#64748B]">
                  <th className="px-4 py-2.5">Material / Insumo</th>
                  <th className="px-4 py-2.5">Compra</th>
                  <th className="px-4 py-2.5">Conversão → Uso</th>
                  <th className="px-4 py-2.5 text-right">Custo unitário</th>
                  <th className="px-4 py-2.5 text-right">Perda padrão</th>
                  <th className="px-4 py-2.5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs text-[#172B3A]">
                {materials.map((mat) => {
                  const unit = computeMaterialUnitCost(mat);
                  return (
                    <tr key={mat.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#142D40]">{mat.name}</div>
                        <div className="text-[11px] text-[#64748B]">
                          {MATERIAL_CATEGORY_LABELS[mat.category]}
                          {mat.futureStockItemCode && ` · Cód. estoque futuro: ${mat.futureStockItemCode}`}
                        </div>
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        {mat.purchaseQuantity} {mat.purchaseUnit} por{' '}
                        <strong>{formatCentsBRL(mat.purchaseTotalCents)}</strong>
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        1 {mat.purchaseUnit} = {mat.conversionFactor} {mat.usageUnit} (
                        {unit.totalUsageUnits} {mat.usageUnit})
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-[#24677D] tabular-nums">
                        {formatCentsBRL(unit.unitCostRoundedCents)} / {mat.usageUnit}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {formatBasisPointsPercent(mat.defaultLossBp)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button size="sm" variant="ghost" onClick={() => openEditMat(mat)}>
                          <Edit2 className="w-3.5 h-3.5" />
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Material Modal */}
      <Modal
        open={matModalOpen}
        onClose={() => setMatModalOpen(false)}
        title={editingMat ? 'Editar material / insumo' : 'Novo material / insumo'}
        size="md"
      >
        <form onSubmit={handleSaveMaterial} className="space-y-4">
          <InputField
            id="mat-name"
            label="Nome do material / insumo"
            required
            value={matName}
            onChange={(e) => setMatName(e.target.value)}
          />
          <SelectField
            id="mat-cat"
            label="Categoria"
            value={matCategory}
            onChange={(e) => setMatCategory(e.target.value as PricingMaterialCategory)}
          >
            {(Object.keys(MATERIAL_CATEGORY_LABELS) as PricingMaterialCategory[]).map((k) => (
              <option key={k} value={k}>
                {MATERIAL_CATEGORY_LABELS[k]}
              </option>
            ))}
          </SelectField>
          <div className="grid grid-cols-2 gap-3">
            <InputField
              id="mat-punit"
              label="Unidade de compra"
              required
              value={purchaseUnit}
              onChange={(e) => setPurchaseUnit(e.target.value)}
              placeholder="caixa, frasco, unidade"
            />
            <InputField
              id="mat-pqty"
              label="Quantidade adquirida"
              type="number"
              step="0.01"
              required
              value={purchaseQty}
              onChange={(e) => setPurchaseQty(e.target.value)}
            />
            <InputField
              id="mat-ptotal"
              label="Valor total adquirido (R$)"
              required
              value={purchaseTotalInput}
              onChange={(e) => setPurchaseTotalInput(e.target.value)}
              placeholder="80,00"
            />
            <InputField
              id="mat-uunit"
              label="Unidade de utilização"
              required
              value={usageUnit}
              onChange={(e) => setUsageUnit(e.target.value)}
              placeholder="unidade, ml, g"
            />
            <InputField
              id="mat-conv"
              label="Fator de conversão"
              type="number"
              step="0.01"
              required
              value={conversionFactor}
              onChange={(e) => setConversionFactor(e.target.value)}
              hint="Unidades de uso por 1 unidade de compra"
            />
            <InputField
              id="mat-loss"
              label="Perda estimada padrão (%)"
              type="number"
              step="0.5"
              value={defaultLossPct}
              onChange={(e) => setDefaultLossPct(e.target.value)}
            />
          </div>
          <InputField
            id="mat-code"
            label="Código para integração futura com estoque (opcional)"
            value={stockCode}
            onChange={(e) => setStockCode(e.target.value)}
          />
          <TextareaField
            id="mat-notes"
            label="Observações"
            value={matNotes}
            onChange={(e) => setMatNotes(e.target.value)}
            rows={2}
          />
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <Button type="button" variant="secondary" onClick={() => setMatModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Salvando...' : 'Salvar material'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Technical Sheet Modal */}
      <Modal
        open={sheetModalOpen}
        onClose={() => setSheetModalOpen(false)}
        title={
          editingSheet
            ? `Ficha técnica (base v${editingSheet.versionNumber})`
            : 'Nova ficha técnica de procedimento'
        }
        size="xl"
      >
        <form onSubmit={handleSaveSheet} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <SelectField
              id="ts-proc"
              label="Procedimento do catálogo"
              required
              value={sheetProcedureId}
              onChange={(e) => setSheetProcedureId(e.target.value)}
            >
              {procedures.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} — {p.name}
                </option>
              ))}
            </SelectField>
            <SelectField
              id="ts-profile"
              label="Estrutura de atendimento"
              required
              value={sheetProfileId}
              onChange={(e) => setSheetProfileId(e.target.value)}
            >
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </SelectField>
            <InputField
              id="ts-tech"
              label="Técnica / modalidade econômica"
              required
              value={techniqueLabel}
              onChange={(e) => setTechniqueLabel(e.target.value)}
            />
            <SelectField
              id="ts-prof"
              label="Profissional específico (opcional)"
              value={sheetProfId}
              onChange={(e) => setSheetProfId(e.target.value)}
            >
              <option value="">Padrão da estrutura</option>
              {professionals.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </SelectField>
            <InputField
              id="ts-dur"
              label="Duração estimada (minutos)"
              type="number"
              required
              value={durationMin}
              onChange={(e) => setDurationMin(e.target.value)}
            />
            <InputField
              id="ts-rent"
              label="Aluguel direto atribuível (R$)"
              value={directRentalInput}
              onChange={(e) => setDirectRentalInput(e.target.value)}
              hint="Somente quando não estiver incluído no custo fixo da hora clínica."
            />
            <InputField
              id="ts-remun"
              label="Remuneração profissional adicional (R$)"
              value={addRemunInput}
              onChange={(e) => setAddRemunInput(e.target.value)}
              hint="Não informe se já estiver no pró-labore/custo fixo ou comissão %."
            />
          </div>

          {editingSheet && (
            <label className="flex items-center gap-2 text-xs text-[#142D40] bg-[#F4F7FA] p-3 rounded-lg border border-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={createNewVersion}
                onChange={(e) => setCreateNewVersion(e.target.checked)}
                className="rounded border-slate-300"
              />
              <History className="w-3.5 h-3.5 text-[#24677D]" />
              <span>
                Preservar versão anterior (v{editingSheet.versionNumber}) e salvar como nova versão
                v{editingSheet.versionNumber + 1} (recomendado para histórico).
              </span>
            </label>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <span className="text-xs font-semibold text-[#142D40]">
                Itens diretos (materiais, implantes, laboratório, taxas de sala/hospital)
              </span>
              <div className="flex flex-wrap gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={handleRecalculateFromCatalog}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Atualizar custos do catálogo
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => addSheetLine('material')}
                >
                  <Plus className="w-3.5 h-3.5" />
                  Material
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => addSheetLine('taxa_hospitalar')}
                >
                  <Plus className="w-3.5 h-3.5" />
                  Item cirúrgico / taxa
                </Button>
              </div>
            </div>

            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {lines.map((ln) => {
                const mat = ln.materialId ? matMap.get(ln.materialId) : undefined;
                const previewCost =
                  ln.kind === 'material' && mat
                    ? computeMaterialUsageCostCents({
                        material: mat,
                        consumedQuantity: Number(ln.quantity.replace(',', '.')) || 0,
                        lossBp: Math.round((Number(ln.lossPct.replace(',', '.')) || 0) * 100),
                      }).costCents
                    : Math.round(
                        (parseCurrencyInputToCents(ln.unitCostInput) ?? 0) *
                          (Number(ln.quantity.replace(',', '.')) || 0) *
                          (1 + (Number(ln.lossPct.replace(',', '.')) || 0) / 100)
                      );

                return (
                  <div
                    key={ln.localId}
                    className="border border-slate-200 rounded-lg p-3 bg-slate-50/60 space-y-2 text-xs"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                      <div className="sm:col-span-3">
                        <label className="text-[11px] font-medium text-[#64748B]">Tipo</label>
                        <select
                          value={ln.kind}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((x) =>
                                x.localId === ln.localId
                                  ? { ...x, kind: e.target.value as TechnicalSheetItemKind }
                                  : x
                              )
                            )
                          }
                          className="h-8 w-full rounded border border-slate-300 bg-white px-2 text-xs"
                        >
                          {(Object.keys(TECHNICAL_SHEET_ITEM_KIND_LABELS) as TechnicalSheetItemKind[]).map(
                            (k) => (
                              <option key={k} value={k}>
                                {TECHNICAL_SHEET_ITEM_KIND_LABELS[k]}
                              </option>
                            )
                          )}
                        </select>
                      </div>

                      {ln.kind === 'material' ? (
                        <div className="sm:col-span-4">
                          <label className="text-[11px] font-medium text-[#64748B]">
                            Material (Precificação ou Estoque)
                          </label>
                          <select
                            value={
                              ln.inventoryProductId
                                ? `inv:${ln.inventoryProductId}`
                                : ln.materialId
                                  ? `mat:${ln.materialId}`
                                  : ''
                            }
                            onChange={(e) => {
                              const raw = e.target.value;
                              if (raw.startsWith('inv:')) {
                                const invId = raw.slice(4);
                                const invProd = invProdMap.get(invId);
                                const avg =
                                  invProd && snapshot
                                    ? deriveMovingWeightedAverageState({
                                        movements: inventoryMovements,
                                        organizationId: snapshot.organization.id,
                                        productId: invProd.id,
                                      })
                                    : undefined;
                                const refCents =
                                  avg?.averageUnitCostCents ||
                                  invProd?.referenceCostCents ||
                                  0;
                                setLines((prev) =>
                                  prev.map((x) =>
                                    x.localId === ln.localId
                                      ? {
                                          ...x,
                                          materialId: '',
                                          inventoryProductId: invId,
                                          description: invProd?.name ?? x.description,
                                          unitLabel: invProd?.consumptionUnit ?? x.unitLabel,
                                          unitCostInput: centsToInputValue(refCents),
                                        }
                                      : x
                                  )
                                );
                                return;
                              }
                              const matId = raw.startsWith('mat:') ? raw.slice(4) : '';
                              const picked = matMap.get(matId);
                              setLines((prev) =>
                                prev.map((x) =>
                                  x.localId === ln.localId
                                    ? {
                                        ...x,
                                        materialId: matId,
                                        inventoryProductId: '',
                                        description: picked?.name ?? x.description,
                                        unitLabel: picked?.usageUnit ?? x.unitLabel,
                                        unitCostInput: picked
                                          ? centsToInputValue(
                                              computeMaterialUnitCost(picked).unitCostRoundedCents
                                            )
                                          : x.unitCostInput,
                                        lossPct: picked ? String(picked.defaultLossBp / 100) : x.lossPct,
                                      }
                                    : x
                                )
                              );
                            }}
                            className="h-8 w-full rounded border border-slate-300 bg-white px-2 text-xs"
                          >
                            <option value="">Item manual</option>
                            {inventoryProducts.length > 0 && (
                              <optgroup label="Catálogo Central de Estoque (V0.6.7)">
                                {inventoryProducts.map((p) => (
                                  <option key={p.id} value={`inv:${p.id}`}>
                                    {p.internalCode} · {p.name} ({p.consumptionUnit})
                                  </option>
                                ))}
                              </optgroup>
                            )}
                            {materials.length > 0 && (
                              <optgroup label="Materiais de Precificação">
                                {materials.map((m) => (
                                  <option key={m.id} value={`mat:${m.id}`}>
                                    {m.name}
                                  </option>
                                ))}
                              </optgroup>
                            )}
                          </select>
                        </div>
                      ) : (
                        <div className="sm:col-span-4">
                          <label className="text-[11px] font-medium text-[#64748B]">Descrição</label>
                          <input
                            value={ln.description}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((x) =>
                                  x.localId === ln.localId ? { ...x, description: e.target.value } : x
                                )
                              )
                            }
                            className="h-8 w-full rounded border border-slate-300 bg-white px-2 text-xs"
                          />
                        </div>
                      )}

                      <div className="sm:col-span-2">
                        <label className="text-[11px] font-medium text-[#64748B]">
                          Qtd ({ln.unitLabel})
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          value={ln.quantity}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((x) =>
                                x.localId === ln.localId ? { ...x, quantity: e.target.value } : x
                              )
                            )
                          }
                          className="h-8 w-full rounded border border-slate-300 bg-white px-2 text-xs"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className="text-[11px] font-medium text-[#64748B]">Unit. (R$)</label>
                        <input
                          value={ln.unitCostInput}
                          disabled={ln.kind === 'material' && Boolean(ln.materialId)}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((x) =>
                                x.localId === ln.localId
                                  ? { ...x, unitCostInput: e.target.value }
                                  : x
                              )
                            )
                          }
                          className="h-8 w-full rounded border border-slate-300 bg-white px-2 text-xs disabled:bg-slate-100"
                        />
                      </div>

                      <div className="sm:col-span-1 flex justify-end">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setLines((prev) => prev.filter((x) => x.localId !== ln.localId))
                          }
                        >
                          <Trash2 className="w-3.5 h-3.5 text-red-600" />
                        </Button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between flex-wrap gap-2 pt-1">
                      <div className="flex items-center gap-3 flex-wrap">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={ln.paidDirectlyByPatientToThirdParty}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((x) =>
                                  x.localId === ln.localId
                                    ? { ...x, paidDirectlyByPatientToThirdParty: e.target.checked }
                                    : x
                                )
                              )
                            }
                            className="rounded border-slate-300"
                          />
                          <span className="text-[11px] text-[#172B3A]">
                            Pago diretamente pelo paciente a terceiros
                          </span>
                        </label>
                        <select
                          value={ln.responsibility}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((x) =>
                                x.localId === ln.localId
                                  ? {
                                      ...x,
                                      responsibility: e.target.value as ExpenseResponsibilityParty,
                                    }
                                  : x
                              )
                            )
                          }
                          className="h-7 rounded border border-slate-300 bg-white px-1.5 text-[11px]"
                        >
                          {(Object.keys(EXPENSE_RESPONSIBILITY_LABELS) as ExpenseResponsibilityParty[]).map(
                            (p) => (
                              <option key={p} value={p}>
                                Resp.: {EXPENSE_RESPONSIBILITY_LABELS[p]}
                              </option>
                            )
                          )}
                        </select>
                      </div>
                      <span className="font-semibold text-[#142D40] tabular-nums">
                        Subtotal: {formatCentsBRL(previewCost)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <TextareaField
            id="ts-notes"
            label="Observações econômicas da ficha"
            value={sheetNotes}
            onChange={(e) => setSheetNotes(e.target.value)}
            rows={2}
          />

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <Button type="button" variant="secondary" onClick={() => setSheetModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Salvando...' : 'Salvar ficha técnica'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
