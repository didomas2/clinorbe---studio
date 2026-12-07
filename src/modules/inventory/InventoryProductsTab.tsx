import React, { useMemo, useState } from 'react';
import { Archive, Edit2, Layers, Plus, RotateCcw, Search } from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { Modal } from '@/src/components/ui/Modal';
import { formatCentsBRL as formatCentsToBrl, parseCurrencyInputToCents } from '@/src/domain/financialMath';
import {
  getAllInventoryCategories,
  getAllInventoryUnits,
  getInventoryCategoryLabel,
} from '@/src/domain/inventory/labelsAndCatalog';
import { formatQtyPtBr } from '@/src/domain/inventory/quantityAndCostRules';
import {
  deriveMovingWeightedAverageState,
  derivePhysicalBalanceQty,
} from '@/src/domain/inventory/stockLedgerRules';
import type { ClinicDataSnapshot } from '@/src/repositories/contracts';
import { inventoryService } from '@/src/services/inventoryService';
import type { InventoryProduct } from '@/src/types/inventory';

interface Props {
  snapshot: ClinicDataSnapshot;
  onRefresh: () => Promise<void>;
  onFeedback: (msg: { type: 'success' | 'error'; text: string }) => void;
}

export function InventoryProductsTab({ snapshot, onRefresh, onFeedback }: Props) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'ativos' | 'inativos' | 'todos'>('ativos');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<InventoryProduct | null>(null);
  const [variantModalProduct, setVariantModalProduct] = useState<InventoryProduct | null>(null);

  // Form states for product
  const [name, setName] = useState('');
  const [internalCode, setInternalCode] = useState('');
  const [category, setCategory] = useState('materiais_descartaveis');
  const [manufacturer, setManufacturer] = useState('');
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [commercialReference, setCommercialReference] = useState('');
  const [barcode, setBarcode] = useState('');
  const [udiCode, setUdiCode] = useState('');
  const [purchaseUnit, setPurchaseUnit] = useState('caixa');
  const [storageUnit, setStorageUnit] = useState('caixa');
  const [consumptionUnit, setConsumptionUnit] = useState('unidade');
  const [purchaseToStorageFactor, setPurchaseToStorageFactor] = useState('1');
  const [storageToConsumptionFactor, setStorageToConsumptionFactor] = useState('1');
  const [controlLot, setControlLot] = useState(true);
  const [controlExpiration, setControlExpiration] = useState(true);
  const [controlSerial, setControlSerial] = useState(false);
  const [expirationNotApplicable, setExpirationNotApplicable] = useState(false);
  const [minStockQty, setMinStockQty] = useState('0');
  const [maxStockQty, setMaxStockQty] = useState('');
  const [referenceCostBrl, setReferenceCostBrl] = useState('0,00');
  const [costingMethod, setCostingMethod] = useState<'custo_medio_ponderado' | 'custo_especifico'>(
    'custo_medio_ponderado'
  );
  const [notes, setNotes] = useState('');

  // Variant form state
  const [varLabel, setVarLabel] = useState('');
  const [varSku, setVarSku] = useState('');
  const [varDiameter, setVarDiameter] = useState('');
  const [varLength, setVarLength] = useState('');
  const [varSize, setVarSize] = useState('');
  const [varCostBrl, setVarCostBrl] = useState('');

  const categories = useMemo(
    () => getAllInventoryCategories(snapshot.inventorySettings),
    [snapshot.inventorySettings]
  );
  const units = useMemo(
    () => getAllInventoryUnits(snapshot.inventorySettings),
    [snapshot.inventorySettings]
  );

  const products = snapshot.inventoryProducts ?? [];
  const variants = snapshot.inventoryProductVariants ?? [];
  const movements = snapshot.inventoryMovements ?? [];

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (statusFilter === 'ativos' && !p.active) return false;
      if (statusFilter === 'inativos' && p.active) return false;
      if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.internalCode.toLowerCase().includes(q) ||
        (p.manufacturer ?? '').toLowerCase().includes(q) ||
        (p.commercialReference ?? '').toLowerCase().includes(q)
      );
    });
  }, [products, search, categoryFilter, statusFilter]);

  function openNewModal() {
    setEditing(null);
    setName('');
    setInternalCode('');
    setCategory('materiais_descartaveis');
    setManufacturer('');
    setBrand('');
    setModel('');
    setCommercialReference('');
    setBarcode('');
    setUdiCode('');
    setPurchaseUnit('caixa');
    setStorageUnit('caixa');
    setConsumptionUnit('unidade');
    setPurchaseToStorageFactor('1');
    setStorageToConsumptionFactor('100');
    setControlLot(true);
    setControlExpiration(true);
    setControlSerial(false);
    setExpirationNotApplicable(false);
    setMinStockQty('10');
    setMaxStockQty('');
    setReferenceCostBrl('0,00');
    setCostingMethod('custo_medio_ponderado');
    setNotes('');
    setModalOpen(true);
  }

  function openEditModal(p: InventoryProduct) {
    setEditing(p);
    setName(p.name);
    setInternalCode(p.internalCode);
    setCategory(p.category);
    setManufacturer(p.manufacturer ?? '');
    setBrand(p.brand ?? '');
    setModel(p.model ?? '');
    setCommercialReference(p.commercialReference ?? '');
    setBarcode(p.barcode ?? '');
    setUdiCode(p.udiCode ?? '');
    setPurchaseUnit(p.purchaseUnit);
    setStorageUnit(p.storageUnit);
    setConsumptionUnit(p.consumptionUnit);
    setPurchaseToStorageFactor(String(p.purchaseToStorageFactor));
    setStorageToConsumptionFactor(String(p.storageToConsumptionFactor));
    setControlLot(p.controlLot);
    setControlExpiration(p.controlExpiration);
    setControlSerial(p.controlSerial);
    setExpirationNotApplicable(p.expirationNotApplicable);
    setMinStockQty(String(p.minStockQty));
    setMaxStockQty(p.maxStockQty !== undefined ? String(p.maxStockQty) : '');
    setReferenceCostBrl((p.referenceCostCents / 100).toFixed(2).replace('.', ','));
    setCostingMethod(p.costingMethod);
    setNotes(p.notes ?? '');
    setModalOpen(true);
  }

  async function handleSaveProduct(e: React.FormEvent) {
    e.preventDefault();
    const parsedCost = parseCurrencyInputToCents(referenceCostBrl || '0');
    if (parsedCost === null || parsedCost < 0) {
      onFeedback({ type: 'error', text: 'Custo de referência inválido (use formato pt-BR, ex.: 12,50).' });
      return;
    }

    const res = await inventoryService.createOrUpdateProduct({
      id: editing?.id,
      name,
      internalCode: internalCode || undefined,
      category,
      manufacturer,
      brand,
      model,
      commercialReference,
      barcode,
      udiCode,
      purchaseUnit,
      storageUnit,
      consumptionUnit,
      purchaseToStorageFactor: Number(purchaseToStorageFactor.replace(',', '.')),
      storageToConsumptionFactor: Number(storageToConsumptionFactor.replace(',', '.')),
      controlLot,
      controlExpiration,
      controlSerial,
      expirationNotApplicable,
      minStockQty: Number(minStockQty.replace(',', '.')) || 0,
      maxStockQty: maxStockQty.trim() ? Number(maxStockQty.replace(',', '.')) : undefined,
      referenceCostCents: parsedCost,
      costingMethod,
      notes,
    });

    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao salvar produto.' });
      return;
    }
    setModalOpen(false);
    await onRefresh();
    onFeedback({
      type: 'success',
      text: editing ? 'Produto atualizado com sucesso.' : 'Produto cadastrado no catálogo central.',
    });
  }

  async function handleToggleActive(p: InventoryProduct) {
    const res = await inventoryService.toggleProductActive(p.id, !p.active);
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao alterar situação do produto.' });
      return;
    }
    await onRefresh();
    onFeedback({
      type: 'success',
      text: p.active
        ? `Produto "${p.name}" inativado (histórico preservado integralmente).`
        : `Produto "${p.name}" reativado.`,
    });
  }

  async function handleAddVariant(e: React.FormEvent) {
    e.preventDefault();
    if (!variantModalProduct) return;
    let refCost: number | undefined;
    if (varCostBrl.trim()) {
      const parsed = parseCurrencyInputToCents(varCostBrl);
      if (parsed === null || parsed < 0) {
        onFeedback({ type: 'error', text: 'Custo de referência da variante inválido.' });
        return;
      }
      refCost = parsed;
    }

    const res = await inventoryService.createOrUpdateVariant({
      productId: variantModalProduct.id,
      label: varLabel,
      skuCode: varSku || undefined,
      attributes: {
        diameter: varDiameter || undefined,
        length: varLength || undefined,
        size: varSize || undefined,
      },
      referenceCostCents: refCost,
    });
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao cadastrar variante.' });
      return;
    }
    setVarLabel('');
    setVarSku('');
    setVarDiameter('');
    setVarLength('');
    setVarSize('');
    setVarCostBrl('');
    await onRefresh();
    onFeedback({ type: 'success', text: 'Variante cadastrada com identificador próprio.' });
  }

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nome, código, fabricante ou referência..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#24677D]"
            />
          </div>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
          >
            <option value="all">Todas as categorias</option>
            {categories.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ativos' | 'inativos' | 'todos')}
            className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
          >
            <option value="ativos">Somente ativos</option>
            <option value="inativos">Inativos</option>
            <option value="todos">Todos</option>
          </select>
        </div>
        <Button onClick={openNewModal}>
          <Plus className="w-4 h-4" />
          Novo produto
        </Button>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-[#64748B] border-b border-slate-200">
              <tr>
                <th className="text-left px-4 py-2.5 font-medium">Produto</th>
                <th className="text-left px-4 py-2.5 font-medium">Categoria</th>
                <th className="text-left px-4 py-2.5 font-medium">Unidades / Conversão</th>
                <th className="text-right px-4 py-2.5 font-medium">Saldo físico</th>
                <th className="text-right px-4 py-2.5 font-medium">Custo médio / Ref.</th>
                <th className="text-left px-4 py-2.5 font-medium">Controles</th>
                <th className="text-right px-4 py-2.5 font-medium">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((p) => {
                const pVariants = variants.filter((v) => v.productId === p.id);
                const physTotal = derivePhysicalBalanceQty(movements, {
                  organizationId: snapshot.selectedOrganizationId,
                  productId: p.id,
                });
                const avg = deriveMovingWeightedAverageState({
                  movements,
                  organizationId: snapshot.selectedOrganizationId,
                  productId: p.id,
                });
                const factorTotal = p.purchaseToStorageFactor * p.storageToConsumptionFactor;
                return (
                  <tr key={p.id} className={!p.active ? 'bg-slate-50/70 opacity-75' : 'hover:bg-slate-50'}>
                    <td className="px-4 py-3">
                      <div className="font-medium text-[#172B3A]">
                        {p.name}{' '}
                        {!p.active && (
                          <span className="ml-1 text-[11px] px-1.5 py-0.5 rounded bg-slate-200 text-slate-700">
                            Inativo
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[#64748B]">
                        {p.internalCode}
                        {p.manufacturer ? ` · ${p.manufacturer}` : ''}
                        {p.commercialReference ? ` · Ref: ${p.commercialReference}` : ''}
                      </div>
                      {pVariants.length > 0 && (
                        <div className="text-[11px] text-[#24677D] mt-0.5">
                          {pVariants.length} variante(s): {pVariants.map((v) => v.label).join(' | ')}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#64748B]">
                      {getInventoryCategoryLabel(p.category, snapshot.inventorySettings)}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div className="text-[#172B3A]">
                        Compra: <strong>{p.purchaseUnit}</strong> → Consumo:{' '}
                        <strong>{p.consumptionUnit}</strong>
                      </div>
                      <div className="text-[#64748B]">
                        1 {p.purchaseUnit} = {formatQtyPtBr(factorTotal)} {p.consumptionUnit}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-medium text-[#172B3A]">
                      {formatQtyPtBr(physTotal)} {p.consumptionUnit}
                      <div className="text-[11px] font-normal text-[#64748B]">
                        Mín: {formatQtyPtBr(p.minStockQty)}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="font-medium text-[#172B3A]">
                        {formatCentsToBrl(avg.averageUnitCostCents || p.referenceCostCents)}
                      </div>
                      <div className="text-[11px] text-[#64748B]">
                        {p.costingMethod === 'custo_especifico' ? 'Custo específico' : 'Médio ponderado'}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-[#64748B]">
                      {[
                        p.controlLot ? 'Lote' : null,
                        p.expirationNotApplicable ? 'Sem validade' : p.controlExpiration ? 'Validade' : null,
                        p.controlSerial ? 'Série' : null,
                      ]
                        .filter(Boolean)
                        .join(' · ') || 'Padrão'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          title="Variantes"
                          onClick={() => setVariantModalProduct(p)}
                        >
                          <Layers className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          title="Editar produto"
                          onClick={() => openEditModal(p)}
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          title={p.active ? 'Inativar produto' : 'Reativar produto'}
                          onClick={() => void handleToggleActive(p)}
                        >
                          {p.active ? (
                            <Archive className="w-3.5 h-3.5 text-amber-700" />
                          ) : (
                            <RotateCcw className="w-3.5 h-3.5 text-emerald-700" />
                          )}
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-sm text-[#64748B]">
                    Nenhum produto encontrado com os filtros aplicados.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Criar / Editar Produto */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Editar produto do catálogo' : 'Novo produto / material'}
        subtitle="Catálogo centralizado reutilizado em Estoque, Compras, Cirurgias e Fichas Técnicas"
        size="lg"
      >
        <form onSubmit={(e) => void handleSaveProduct(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Nome do produto *</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                placeholder="Ex.: Fio de Sutura Nylon 4-0 Demo"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Código interno</label>
              <input
                value={internalCode}
                onChange={(e) => setInternalCode(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                placeholder="Automático (EST-0009)"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Categoria *</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {categories.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Fabricante</label>
              <input
                value={manufacturer}
                onChange={(e) => setManufacturer(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Marca / Modelo</label>
              <input
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Referência comercial</label>
              <input
                value={commercialReference}
                onChange={(e) => setCommercialReference(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Código de barras (opcional)</label>
              <input
                value={barcode}
                onChange={(e) => setBarcode(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">UDI (quando aplicável)</label>
              <input
                value={udiCode}
                onChange={(e) => setUdiCode(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-3">
            <div className="text-xs font-semibold text-[#172B3A]">
              Unidades e fatores de conversão (&gt; 0)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs text-[#64748B] mb-1">Unidade de compra</label>
                <select
                  value={purchaseUnit}
                  onChange={(e) => setPurchaseUnit(e.target.value)}
                  className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  {units.map((u) => (
                    <option key={u.key} value={u.key}>
                      {u.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-[#64748B] mb-1">Unidade de armazenamento</label>
                <select
                  value={storageUnit}
                  onChange={(e) => setStorageUnit(e.target.value)}
                  className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  {units.map((u) => (
                    <option key={u.key} value={u.key}>
                      {u.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-[#64748B] mb-1">Unidade de consumo</label>
                <select
                  value={consumptionUnit}
                  onChange={(e) => setConsumptionUnit(e.target.value)}
                  className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  {units.map((u) => (
                    <option key={u.key} value={u.key}>
                      {u.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-[#64748B] mb-1">
                  Fator Compra → Armazenamento (1 {purchaseUnit} = X {storageUnit})
                </label>
                <input
                  type="text"
                  value={purchaseToStorageFactor}
                  onChange={(e) => setPurchaseToStorageFactor(e.target.value)}
                  className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-lg bg-white"
                />
              </div>
              <div>
                <label className="block text-xs text-[#64748B] mb-1">
                  Fator Armazenamento → Consumo (1 {storageUnit} = Y {consumptionUnit})
                </label>
                <input
                  type="text"
                  value={storageToConsumptionFactor}
                  onChange={(e) => setStorageToConsumptionFactor(e.target.value)}
                  className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-lg bg-white"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Estoque mínimo</label>
              <input
                type="text"
                value={minStockQty}
                onChange={(e) => setMinStockQty(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Estoque máximo (opc.)</label>
              <input
                type="text"
                value={maxStockQty}
                onChange={(e) => setMaxStockQty(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Custo ref. (R$/un. cons.)</label>
              <input
                type="text"
                value={referenceCostBrl}
                onChange={(e) => setReferenceCostBrl(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Metodologia de custeio</label>
              <select
                value={costingMethod}
                onChange={(e) =>
                  setCostingMethod(e.target.value as 'custo_medio_ponderado' | 'custo_especifico')
                }
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="custo_medio_ponderado">Custo médio ponderado</option>
                <option value="custo_especifico">Custo específico</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-4 text-xs text-[#172B3A]">
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={controlLot}
                onChange={(e) => setControlLot(e.target.checked)}
              />
              Controlar lote
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={expirationNotApplicable}
                onChange={(e) => setExpirationNotApplicable(e.target.checked)}
              />
              Validade não aplicável
            </label>
            {!expirationNotApplicable && (
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={controlExpiration}
                  onChange={(e) => setControlExpiration(e.target.checked)}
                />
                Controlar validade
              </label>
            )}
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={controlSerial}
                onChange={(e) => setControlSerial(e.target.checked)}
              />
              Controlar número de série
            </label>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">Observações</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit">{editing ? 'Salvar alterações' : 'Cadastrar produto'}</Button>
          </div>
        </form>
      </Modal>

      {/* Modal Variantes do Produto */}
      <Modal
        open={Boolean(variantModalProduct)}
        onClose={() => setVariantModalProduct(null)}
        title={`Variantes — ${variantModalProduct?.name ?? ''}`}
        subtitle="Cada variante possui identificador próprio para saldos independentes"
        size="md"
      >
        {variantModalProduct && (
          <div className="space-y-4">
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
              {variants
                .filter((v) => v.productId === variantModalProduct.id)
                .map((v) => {
                  const bal = derivePhysicalBalanceQty(movements, {
                    organizationId: snapshot.selectedOrganizationId,
                    productId: variantModalProduct.id,
                    variantId: v.id,
                  });
                  return (
                    <div key={v.id} className="px-3 py-2.5 flex items-center justify-between text-sm">
                      <div>
                        <div className="font-medium text-[#172B3A]">{v.label}</div>
                        <div className="text-xs text-[#64748B]">
                          SKU: {v.skuCode}
                          {v.referenceCostCents !== undefined
                            ? ` · Ref: ${formatCentsToBrl(v.referenceCostCents)}`
                            : ''}
                        </div>
                      </div>
                      <span className="text-xs font-medium text-[#24677D]">
                        Saldo: {formatQtyPtBr(bal)} {variantModalProduct.consumptionUnit}
                      </span>
                    </div>
                  );
                })}
              {variants.filter((v) => v.productId === variantModalProduct.id).length === 0 && (
                <div className="p-4 text-xs text-[#64748B] text-center">
                  Nenhuma variante cadastrada para este produto.
                </div>
              )}
            </div>

            <form
              onSubmit={(e) => void handleAddVariant(e)}
              className="space-y-3 bg-slate-50 p-3 rounded-lg border border-slate-200"
            >
              <div className="text-xs font-semibold text-[#172B3A]">Adicionar nova variante</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  required
                  value={varLabel}
                  onChange={(e) => setVarLabel(e.target.value)}
                  placeholder="Descrição da variante (ex.: Ø 4,3 × 13 mm)"
                  className="px-3 py-1.5 text-sm border border-slate-200 rounded-lg bg-white"
                />
                <input
                  value={varSku}
                  onChange={(e) => setVarSku(e.target.value)}
                  placeholder="SKU interno (opcional)"
                  className="px-3 py-1.5 text-sm border border-slate-200 rounded-lg bg-white"
                />
                <input
                  value={varDiameter}
                  onChange={(e) => setVarDiameter(e.target.value)}
                  placeholder="Diâmetro / Especificação"
                  className="px-3 py-1.5 text-sm border border-slate-200 rounded-lg bg-white"
                />
                <input
                  value={varLength}
                  onChange={(e) => setVarLength(e.target.value)}
                  placeholder="Comprimento / Tamanho"
                  className="px-3 py-1.5 text-sm border border-slate-200 rounded-lg bg-white"
                />
                <input
                  value={varCostBrl}
                  onChange={(e) => setVarCostBrl(e.target.value)}
                  placeholder="Custo ref. R$ (opcional)"
                  className="px-3 py-1.5 text-sm border border-slate-200 rounded-lg bg-white"
                />
                <Button type="submit" size="sm">
                  <Plus className="w-3.5 h-3.5" />
                  Adicionar variante
                </Button>
              </div>
            </form>
          </div>
        )}
      </Modal>
    </div>
  );
}
