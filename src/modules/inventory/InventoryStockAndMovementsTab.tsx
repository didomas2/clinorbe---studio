import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, Bookmark, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { Modal } from '@/src/components/ui/Modal';
import { formatCentsBRL as formatCentsToBrl, parseCurrencyInputToCents } from '@/src/domain/financialMath';
import {
  INVENTORY_LOSS_REASON_LABELS,
  INVENTORY_MOVEMENT_TYPE_LABELS,
  MATERIAL_OWNERSHIP_LABELS,
} from '@/src/domain/inventory/labelsAndCatalog';
import { formatQtyPtBr } from '@/src/domain/inventory/quantityAndCostRules';
import {
  buildStockBalanceBuckets,
  deriveOnOrderQty,
  isOwnStockOwnership,
} from '@/src/domain/inventory/stockLedgerRules';
import { formatIsoDateBR, getTodayIsoDate } from '@/src/lib/date';
import type { ClinicDataSnapshot } from '@/src/repositories/contracts';
import { inventoryService, type InventoryActor } from '@/src/services/inventoryService';
import type {
  InventoryLossReason,
  InventoryMovement,
  MaterialOwnershipType,
} from '@/src/types/inventory';

interface Props {
  snapshot: ClinicDataSnapshot;
  actor: InventoryActor;
  onRefresh: () => Promise<void>;
  onFeedback: (msg: { type: 'success' | 'error'; text: string }) => void;
}

export function InventoryStockAndMovementsTab({ snapshot, actor, onRefresh, onFeedback }: Props) {
  const todayIso = getTodayIsoDate(snapshot.clinic.timezone);
  const [subView, setSubView] = useState<'saldos' | 'movimentacoes' | 'reservas'>('saldos');
  const [locationFilter, setLocationFilter] = useState('all');

  // Modals
  const [entryOpen, setEntryOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [lossOpen, setLossOpen] = useState(false);
  const [reserveOpen, setReserveOpen] = useState(false);
  const [reverseTarget, setReverseTarget] = useState<InventoryMovement | null>(null);
  const [reverseReason, setReverseReason] = useState('');

  const products = snapshot.inventoryProducts ?? [];
  const variants = snapshot.inventoryProductVariants ?? [];
  const locations = snapshot.inventoryLocations ?? [];
  const lots = snapshot.inventoryLots ?? [];
  const movements = snapshot.inventoryMovements ?? [];
  const reservations = snapshot.inventoryReservations ?? [];
  const purchaseOrders = snapshot.purchaseOrders ?? [];
  const surgicalCases = snapshot.surgicalCases ?? [];

  // Shared form states
  const [productId, setProductId] = useState(products[0]?.id ?? '');
  const [variantId, setVariantId] = useState('');
  const [locationId, setLocationId] = useState(locations[0]?.id ?? '');
  const [destLocationId, setDestLocationId] = useState(locations[1]?.id ?? locations[0]?.id ?? '');
  const [lotId, setLotId] = useState('');
  const [newLotNumber, setNewLotNumber] = useState('');
  const [newLotExpiry, setNewLotExpiry] = useState('');
  const [ownership, setOwnership] = useState<MaterialOwnershipType>('clinica');
  const [qtyStr, setQtyStr] = useState('1');
  const [inputUnit, setInputUnit] = useState('unidade');
  const [unitCostBrl, setUnitCostBrl] = useState('0,00');
  const [lossReason, setLossReason] = useState<InventoryLossReason>('avaria');
  const [surgicalCaseId, setSurgicalCaseId] = useState('');
  const [justification, setJustification] = useState('');

  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const variantMap = useMemo(() => new Map(variants.map((v) => [v.id, v])), [variants]);
  const locationMap = useMemo(() => new Map(locations.map((l) => [l.id, l])), [locations]);
  const lotMap = useMemo(() => new Map(lots.map((l) => [l.id, l])), [lots]);

  const buckets = useMemo(
    () =>
      buildStockBalanceBuckets({
        movements,
        reservations,
        organizationId: snapshot.selectedOrganizationId,
      }).filter((b) => locationFilter === 'all' || b.locationId === locationFilter),
    [movements, reservations, snapshot.selectedOrganizationId, locationFilter]
  );

  const selectedProduct = productMap.get(productId);
  const productLots = lots.filter((l) => l.productId === productId);
  const productVariants = variants.filter((v) => v.productId === productId);

  function openEntryModal() {
    const first = products[0];
    setProductId(first?.id ?? '');
    setVariantId('');
    setLocationId(locations[0]?.id ?? '');
    setOwnership('clinica');
    setQtyStr('1');
    setInputUnit(first?.purchaseUnit ?? 'unidade');
    setUnitCostBrl(((first?.referenceCostCents ?? 0) / 100).toFixed(2).replace('.', ','));
    setNewLotNumber('');
    setNewLotExpiry('');
    setJustification('');
    setEntryOpen(true);
  }

  async function handleRecordEntry(e: React.FormEvent) {
    e.preventDefault();
    const costCents = parseCurrencyInputToCents(unitCostBrl || '0');
    if (costCents === null || costCents < 0) {
      onFeedback({ type: 'error', text: 'Custo unitário inválido.' });
      return;
    }
    const res = await inventoryService.recordStockEntry(
      {
        productId,
        variantId: variantId || undefined,
        locationId,
        ownership,
        movementType: 'entrada_inicial',
        inputQty: Number(qtyStr.replace(',', '.')),
        inputUnit,
        unitConsumptionCostCents: costCents,
        movementDate: todayIso,
        lotId: newLotNumber.trim() ? undefined : lotId || undefined,
        newLot: newLotNumber.trim()
          ? {
              lotNumber: newLotNumber.trim(),
              expirationDate: newLotExpiry || undefined,
              expirationNotApplicable: selectedProduct?.expirationNotApplicable,
            }
          : undefined,
        justification: justification || 'Entrada manual de estoque',
      },
      actor
    );
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao registrar entrada.' });
      return;
    }
    setEntryOpen(false);
    await onRefresh();
    onFeedback({ type: 'success', text: 'Entrada registrada e saldo atualizado pelo razão.' });
  }

  async function handleTransfer(e: React.FormEvent) {
    e.preventDefault();
    const res = await inventoryService.recordStockTransfer(
      {
        productId,
        variantId: variantId || undefined,
        lotId: lotId || undefined,
        sourceLocationId: locationId,
        destinationLocationId: destLocationId,
        ownership,
        quantity: Number(qtyStr.replace(',', '.')),
        movementDate: todayIso,
        justification: justification || 'Transferência entre locais da organização',
      },
      actor
    );
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao registrar transferência.' });
      return;
    }
    setTransferOpen(false);
    await onRefresh();
    onFeedback({
      type: 'success',
      text: 'Transferência registrada (saída e entrada vinculadas sem alterar estoque total).',
    });
  }

  async function handleLoss(e: React.FormEvent) {
    e.preventDefault();
    const res = await inventoryService.recordLossOrDiscard(
      {
        productId,
        variantId: variantId || undefined,
        lotId: lotId || undefined,
        locationId,
        ownership,
        quantity: Number(qtyStr.replace(',', '.')),
        lossReason,
        movementDate: todayIso,
        justification,
      },
      actor
    );
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao registrar perda.' });
      return;
    }
    setLossOpen(false);
    await onRefresh();
    onFeedback({ type: 'success', text: 'Perda/descarte registrado no razão de estoque.' });
  }

  async function handleCreateReservation(e: React.FormEvent) {
    e.preventDefault();
    const sc = surgicalCases.find((c) => c.id === surgicalCaseId);
    const res = await inventoryService.createReservation(
      {
        productId,
        variantId: variantId || undefined,
        lotId: lotId || undefined,
        locationId,
        ownership,
        quantity: Number(qtyStr.replace(',', '.')),
        surgicalCaseId: sc?.id,
        patientId: sc?.patientId,
        notes: justification || undefined,
      },
      actor
    );
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao criar reserva.' });
      return;
    }
    setReserveOpen(false);
    await onRefresh();
    onFeedback({
      type: 'success',
      text: 'Reserva registrada (reduz saldo disponível sem efetuar baixa definitiva).',
    });
  }

  async function handleReleaseReservation(reservationId: string) {
    const res = await inventoryService.releaseReservation(
      reservationId,
      'Liberação administrativa da reserva sem baixa'
    );
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao liberar reserva.' });
      return;
    }
    await onRefresh();
    onFeedback({ type: 'success', text: 'Reserva liberada com sucesso.' });
  }

  async function handleReverseMovement(e: React.FormEvent) {
    e.preventDefault();
    if (!reverseTarget) return;
    const res = await inventoryService.reverseMovement(reverseTarget.id, reverseReason, actor);
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao estornar movimentação.' });
      return;
    }
    setReverseTarget(null);
    setReverseReason('');
    await onRefresh();
    onFeedback({
      type: 'success',
      text: 'Estorno compensatório registrado (operação original preservada).',
    });
  }

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['saldos', 'Saldos por local'],
              ['movimentacoes', `Movimentações (${movements.length})`],
              ['reservas', `Reservas (${reservations.filter((r) => r.status === 'ativa').length})`],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setSubView(k)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                subView === k
                  ? 'bg-[#142D40] text-white'
                  : 'bg-slate-100 text-[#172B3A] hover:bg-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={openEntryModal}>
            <Plus className="w-3.5 h-3.5" />
            Entrada
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setJustification('');
              setTransferOpen(true);
            }}
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            Transferir
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setJustification('');
              setLossOpen(true);
            }}
          >
            <Trash2 className="w-3.5 h-3.5" />
            Perda / Descarte
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setJustification('');
              setReserveOpen(true);
            }}
          >
            <Bookmark className="w-3.5 h-3.5" />
            Reservar
          </Button>
        </div>
      </div>

      {/* SALDOS POR LOCAL */}
      {subView === 'saldos' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-[#64748B]">
              Saldos derivados exclusivamente das movimentações. Edição manual direta bloqueada.
            </span>
            <select
              value={locationFilter}
              onChange={(e) => setLocationFilter(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
            >
              <option value="all">Todos os locais</option>
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-[#64748B] border-b border-slate-200">
                <tr>
                  <th className="text-left px-4 py-2.5 font-medium">Produto / Variante</th>
                  <th className="text-left px-4 py-2.5 font-medium">Local</th>
                  <th className="text-left px-4 py-2.5 font-medium">Lote</th>
                  <th className="text-left px-4 py-2.5 font-medium">Propriedade</th>
                  <th className="text-right px-4 py-2.5 font-medium">Físico</th>
                  <th className="text-right px-4 py-2.5 font-medium">Reservado</th>
                  <th className="text-right px-4 py-2.5 font-medium">Disponível</th>
                  <th className="text-right px-4 py-2.5 font-medium">Em pedido</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {buckets.map((b) => {
                  const p = productMap.get(b.productId);
                  const v = b.variantId ? variantMap.get(b.variantId) : undefined;
                  const loc = locationMap.get(b.locationId);
                  const lot = b.lotId ? lotMap.get(b.lotId) : undefined;
                  const onOrder = deriveOnOrderQty(purchaseOrders, {
                    organizationId: snapshot.selectedOrganizationId,
                    productId: b.productId,
                    variantId: b.variantId ?? null,
                    locationId: b.locationId,
                  });
                  const isOwn = isOwnStockOwnership(b.ownership);
                  return (
                    <tr key={b.key} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-[#172B3A]">{p?.name ?? 'Produto'}</div>
                        {v && <div className="text-xs text-[#24677D]">{v.label}</div>}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-[#64748B]">{loc?.name ?? 'Local'}</td>
                      <td className="px-4 py-2.5 text-xs text-[#172B3A]">
                        {lot?.lotNumber ?? 'Sem lote'}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`text-[11px] px-2 py-0.5 rounded font-medium ${
                            isOwn
                              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                              : 'bg-amber-50 text-amber-800 border border-amber-200'
                          }`}
                        >
                          {MATERIAL_OWNERSHIP_LABELS[b.ownership]}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-medium text-[#172B3A]">
                        {formatQtyPtBr(b.physicalQty)} {p?.consumptionUnit}
                      </td>
                      <td className="px-4 py-2.5 text-right text-amber-700">
                        {formatQtyPtBr(b.reservedQty)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold text-emerald-700">
                        {formatQtyPtBr(b.availableQty)}
                      </td>
                      <td className="px-4 py-2.5 text-right text-[#24677D]">
                        {formatQtyPtBr(onOrder)}
                      </td>
                    </tr>
                  );
                })}
                {buckets.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-sm text-[#64748B]">
                      Nenhum saldo físico encontrado para este filtro.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MOVIMENTAÇÕES */}
      {subView === 'movimentacoes' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-[#64748B] border-b border-slate-200">
                <tr>
                  <th className="text-left px-4 py-2.5 font-medium">Data</th>
                  <th className="text-left px-4 py-2.5 font-medium">Tipo</th>
                  <th className="text-left px-4 py-2.5 font-medium">Produto / Lote</th>
                  <th className="text-left px-4 py-2.5 font-medium">Local</th>
                  <th className="text-right px-4 py-2.5 font-medium">Variação</th>
                  <th className="text-right px-4 py-2.5 font-medium">Custo assoc.</th>
                  <th className="text-left px-4 py-2.5 font-medium">Justificativa</th>
                  <th className="text-right px-4 py-2.5 font-medium">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {movements.slice(0, 80).map((m) => {
                  const p = productMap.get(m.productId);
                  const loc = locationMap.get(m.locationId);
                  const lot = m.lotId ? lotMap.get(m.lotId) : undefined;
                  return (
                    <tr key={m.id} className={m.isReversed ? 'bg-slate-50/70 opacity-65' : 'hover:bg-slate-50'}>
                      <td className="px-4 py-2.5 text-xs whitespace-nowrap">
                        {formatIsoDateBR(m.movementDate)}
                      </td>
                      <td className="px-4 py-2.5 text-xs font-medium text-[#172B3A]">
                        {INVENTORY_MOVEMENT_TYPE_LABELS[m.movementType]}
                        {m.isReversed && (
                          <span className="ml-1 text-[10px] px-1.5 py-0.5 rounded bg-slate-200 text-slate-700">
                            Estornada
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-xs">
                        <div className="font-medium text-[#172B3A]">{p?.name ?? 'Produto'}</div>
                        <div className="text-[#64748B]">{lot?.lotNumber ?? 'Sem lote'}</div>
                      </td>
                      <td className="px-4 py-2.5 text-xs text-[#64748B]">{loc?.name ?? 'Local'}</td>
                      <td
                        className={`px-4 py-2.5 text-right font-semibold whitespace-nowrap ${
                          m.signedDeltaQty >= 0 ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {m.signedDeltaQty >= 0 ? '+' : ''}
                        {formatQtyPtBr(m.signedDeltaQty)} {m.unit}
                      </td>
                      <td className="px-4 py-2.5 text-right text-xs text-[#172B3A] whitespace-nowrap">
                        {formatCentsToBrl(m.totalCostCentsSnapshot)}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-[#64748B] max-w-xs truncate">
                        {m.justification}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {!m.isReversed && m.movementType !== 'estorno' && (
                          <Button
                            size="sm"
                            variant="ghost"
                            title="Estornar movimentação"
                            onClick={() => {
                              setReverseTarget(m);
                              setReverseReason('');
                            }}
                          >
                            <RotateCcw className="w-3.5 h-3.5 text-amber-700" />
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* RESERVAS */}
      {subView === 'reservas' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-[#64748B] border-b border-slate-200">
                <tr>
                  <th className="text-left px-4 py-2.5 font-medium">Produto / Lote</th>
                  <th className="text-left px-4 py-2.5 font-medium">Local</th>
                  <th className="text-left px-4 py-2.5 font-medium">Caso cirúrgico</th>
                  <th className="text-right px-4 py-2.5 font-medium">Quantidade</th>
                  <th className="text-left px-4 py-2.5 font-medium">Situação</th>
                  <th className="text-right px-4 py-2.5 font-medium">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {reservations.map((r) => {
                  const p = productMap.get(r.productId);
                  const loc = locationMap.get(r.locationId);
                  const lot = r.lotId ? lotMap.get(r.lotId) : undefined;
                  const sc = r.surgicalCaseId
                    ? surgicalCases.find((c) => c.id === r.surgicalCaseId)
                    : undefined;
                  return (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 text-xs">
                        <div className="font-medium text-[#172B3A]">{p?.name ?? 'Produto'}</div>
                        <div className="text-[#64748B]">{lot?.lotNumber ?? 'Qualquer lote'}</div>
                      </td>
                      <td className="px-4 py-2.5 text-xs text-[#64748B]">{loc?.name ?? 'Local'}</td>
                      <td className="px-4 py-2.5 text-xs text-[#172B3A]">
                        {sc ? `${sc.code} — ${sc.primaryProcedureNameSnapshot}` : 'Reserva geral'}
                      </td>
                      <td className="px-4 py-2.5 text-right font-medium">
                        {formatQtyPtBr(r.quantity)} {r.unit}
                      </td>
                      <td className="px-4 py-2.5 text-xs capitalize">{r.status}</td>
                      <td className="px-4 py-2.5 text-right">
                        {r.status === 'ativa' && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => void handleReleaseReservation(r.id)}
                          >
                            Liberar reserva
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {reservations.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-sm text-[#64748B]">
                      Nenhuma reserva registrada.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal Entrada */}
      <Modal open={entryOpen} onClose={() => setEntryOpen(false)} title="Registrar entrada de estoque" size="md">
        <form onSubmit={(e) => void handleRecordEntry(e)} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Produto *</label>
              <select
                value={productId}
                onChange={(e) => {
                  const p = productMap.get(e.target.value);
                  setProductId(e.target.value);
                  setVariantId('');
                  setLotId('');
                  if (p) {
                    setInputUnit(p.purchaseUnit);
                    setUnitCostBrl((p.referenceCostCents / 100).toFixed(2).replace('.', ','));
                  }
                }}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {products.filter((p) => p.active).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.internalCode} — {p.name}
                  </option>
                ))}
              </select>
            </div>
            {productVariants.length > 0 && (
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#172B3A] mb-1">Variante</label>
                <select
                  value={variantId}
                  onChange={(e) => setVariantId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="">Sem variante específica</option>
                  {productVariants.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Local destino *</label>
              <select
                value={locationId}
                onChange={(e) => setLocationId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Propriedade *</label>
              <select
                value={ownership}
                onChange={(e) => setOwnership(e.target.value as MaterialOwnershipType)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {Object.entries(MATERIAL_OWNERSHIP_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Quantidade *</label>
              <input
                required
                value={qtyStr}
                onChange={(e) => setQtyStr(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Unidade informada</label>
              <select
                value={inputUnit}
                onChange={(e) => setInputUnit(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {selectedProduct && (
                  <>
                    <option value={selectedProduct.purchaseUnit}>
                      {selectedProduct.purchaseUnit} (compra)
                    </option>
                    {selectedProduct.consumptionUnit !== selectedProduct.purchaseUnit && (
                      <option value={selectedProduct.consumptionUnit}>
                        {selectedProduct.consumptionUnit} (consumo)
                      </option>
                    )}
                  </>
                )}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">
                Custo unit. na un. de consumo (R$)
              </label>
              <input
                value={unitCostBrl}
                onChange={(e) => setUnitCostBrl(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">
                Novo lote {selectedProduct?.controlLot ? '*' : '(opc.)'}
              </label>
              <input
                value={newLotNumber}
                onChange={(e) => setNewLotNumber(e.target.value)}
                placeholder="Ex.: LOT-2026-09"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            {!selectedProduct?.expirationNotApplicable && (
              <div>
                <label className="block text-xs font-medium text-[#172B3A] mb-1">Validade do lote</label>
                <input
                  type="date"
                  value={newLotExpiry}
                  onChange={(e) => setNewLotExpiry(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
            )}
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">Justificativa *</label>
            <input
              required
              value={justification}
              onChange={(e) => setJustification(e.target.value)}
              placeholder="Ex.: Carga inicial / reposição"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button type="button" variant="secondary" onClick={() => setEntryOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit">Registrar entrada</Button>
          </div>
        </form>
      </Modal>

      {/* Modal Transferência */}
      <Modal
        open={transferOpen}
        onClose={() => setTransferOpen(false)}
        title="Transferência entre locais da organização"
        subtitle="Preserva produto, lote, custo histórico e propriedade sem alterar estoque total"
        size="md"
      >
        <form onSubmit={(e) => void handleTransfer(e)} className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">Produto *</label>
            <select
              value={productId}
              onChange={(e) => {
                setProductId(e.target.value);
                setVariantId('');
                setLotId('');
              }}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.internalCode} — {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Local de origem *</label>
              <select
                value={locationId}
                onChange={(e) => setLocationId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Local de destino *</label>
              <select
                value={destLocationId}
                onChange={(e) => setDestLocationId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Lote</label>
              <select
                value={lotId}
                onChange={(e) => setLotId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="">Sem lote específico</option>
                {productLots.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.lotNumber}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Propriedade *</label>
              <select
                value={ownership}
                onChange={(e) => setOwnership(e.target.value as MaterialOwnershipType)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {Object.entries(MATERIAL_OWNERSHIP_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">
                Quantidade ({selectedProduct?.consumptionUnit ?? 'un'}) *
              </label>
              <input
                required
                value={qtyStr}
                onChange={(e) => setQtyStr(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">Justificativa *</label>
            <input
              required
              value={justification}
              onChange={(e) => setJustification(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              placeholder="Ex.: Abastecimento da sala cirúrgica / maleta"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button type="button" variant="secondary" onClick={() => setTransferOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit">Confirmar transferência</Button>
          </div>
        </form>
      </Modal>

      {/* Modal Perda / Descarte */}
      <Modal
        open={lossOpen}
        onClose={() => setLossOpen(false)}
        title="Registrar perda ou descarte"
        subtitle="Apenas registro administrativo de baixa — não fornece instruções clínicas de descarte de resíduos"
        size="md"
      >
        <form onSubmit={(e) => void handleLoss(e)} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Produto *</label>
              <select
                value={productId}
                onChange={(e) => {
                  setProductId(e.target.value);
                  setLotId('');
                }}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.internalCode} — {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Local *</label>
              <select
                value={locationId}
                onChange={(e) => setLocationId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Lote</label>
              <select
                value={lotId}
                onChange={(e) => setLotId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="">Sem lote</option>
                {productLots.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.lotNumber}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Motivo *</label>
              <select
                value={lossReason}
                onChange={(e) => setLossReason(e.target.value as InventoryLossReason)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {Object.entries(INVENTORY_LOSS_REASON_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Quantidade *</label>
              <input
                required
                value={qtyStr}
                onChange={(e) => setQtyStr(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">Justificativa *</label>
            <textarea
              required
              rows={2}
              value={justification}
              onChange={(e) => setJustification(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button type="button" variant="secondary" onClick={() => setLossOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="danger">
              Confirmar baixa de perda
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal Reserva */}
      <Modal
        open={reserveOpen}
        onClose={() => setReserveOpen(false)}
        title="Reservar material para cirurgia / procedimento"
        subtitle="Reservar reduz o saldo disponível sem gerar baixa física definitiva"
        size="md"
      >
        <form onSubmit={(e) => void handleCreateReservation(e)} className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">Produto *</label>
            <select
              value={productId}
              onChange={(e) => {
                setProductId(e.target.value);
                setLotId('');
              }}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
            >
              {products.filter((p) => p.active).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.internalCode} — {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Local *</label>
              <select
                value={locationId}
                onChange={(e) => setLocationId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Lote</label>
              <select
                value={lotId}
                onChange={(e) => setLotId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="">Qualquer lote</option>
                {productLots.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.lotNumber}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Quantidade *</label>
              <input
                required
                value={qtyStr}
                onChange={(e) => setQtyStr(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">
                Caso cirúrgico (opcional)
              </label>
              <select
                value={surgicalCaseId}
                onChange={(e) => setSurgicalCaseId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="">Sem vínculo cirúrgico</option>
                {surgicalCases
                  .filter((c) => c.status !== 'cancelada' && c.status !== 'encerrada')
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {c.primaryProcedureNameSnapshot}
                    </option>
                  ))}
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button type="button" variant="secondary" onClick={() => setReserveOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit">Confirmar reserva</Button>
          </div>
        </form>
      </Modal>

      {/* Modal Estorno Compensatório */}
      <Modal
        open={Boolean(reverseTarget)}
        onClose={() => setReverseTarget(null)}
        title="Estornar movimentação de estoque"
        subtitle="Gera movimentação compensatória preservando a operação original"
        size="sm"
      >
        <form onSubmit={(e) => void handleReverseMovement(e)} className="space-y-3">
          <p className="text-xs text-[#64748B]">
            Movimentação: <strong>{reverseTarget?.justification}</strong> (
            {reverseTarget?.signedDeltaQty} {reverseTarget?.unit})
          </p>
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">
              Justificativa obrigatória *
            </label>
            <textarea
              required
              rows={2}
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              placeholder="Descreva o motivo do estorno..."
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setReverseTarget(null)}>
              Cancelar
            </Button>
            <Button type="submit" variant="danger">
              Confirmar estorno
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
