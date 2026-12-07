import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardCheck, Plus } from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { Modal } from '@/src/components/ui/Modal';
import { detectStaleInventoryCountItems } from '@/src/domain/inventory/inventoryCountAndReportingRules';
import { INVENTORY_COUNT_STATUS_LABELS } from '@/src/domain/inventory/labelsAndCatalog';
import { formatQtyPtBr } from '@/src/domain/inventory/quantityAndCostRules';
import { formatIsoDateBR, getTodayIsoDate } from '@/src/lib/date';
import type { ClinicDataSnapshot } from '@/src/repositories/contracts';
import { inventoryService, type InventoryActor } from '@/src/services/inventoryService';
import type { InventoryCount, InventoryCountScopeType } from '@/src/types/inventory';

interface Props {
  snapshot: ClinicDataSnapshot;
  actor: InventoryActor;
  onRefresh: () => Promise<void>;
  onFeedback: (msg: { type: 'success' | 'error'; text: string }) => void;
}

export function InventoryCountsTab({ snapshot, actor, onRefresh, onFeedback }: Props) {
  const todayIso = getTodayIsoDate(snapshot.clinic.timezone);
  const counts = snapshot.inventoryCounts ?? [];
  const products = snapshot.inventoryProducts ?? [];
  const locations = snapshot.inventoryLocations ?? [];
  const lots = snapshot.inventoryLots ?? [];
  const movements = snapshot.inventoryMovements ?? [];

  const [selectedId, setSelectedId] = useState<string>(counts[0]?.id ?? '');
  const [newModalOpen, setNewModalOpen] = useState(false);
  const [scopeType, setScopeType] = useState<InventoryCountScopeType>('local');
  const [scopeLocationId, setScopeLocationId] = useState(locations[0]?.id ?? '');
  const [scopeProductId, setScopeProductId] = useState(products[0]?.id ?? '');
  const [countNotes, setCountNotes] = useState('');

  const [draftValues, setDraftValues] = useState<Record<string, string>>({});
  const [concludeJust, setConcludeJust] = useState('');

  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const locationMap = useMemo(() => new Map(locations.map((l) => [l.id, l])), [locations]);
  const lotMap = useMemo(() => new Map(lots.map((l) => [l.id, l])), [lots]);

  const selectedCount: InventoryCount | undefined = useMemo(
    () => counts.find((c) => c.id === selectedId) ?? counts[0],
    [counts, selectedId]
  );

  const staleWarnings = useMemo(
    () =>
      selectedCount && !selectedCount.adjustmentsApplied
        ? detectStaleInventoryCountItems(selectedCount, movements)
        : [],
    [selectedCount, movements]
  );

  async function handleCreateCount(e: React.FormEvent) {
    e.preventDefault();
    const res = await inventoryService.createInventoryCount(
      {
        referenceDate: todayIso,
        scopeType,
        scopeLocationId: scopeType === 'local' ? scopeLocationId : undefined,
        scopeProductId: scopeType === 'produto' ? scopeProductId : undefined,
        notes: countNotes,
      },
      actor
    );
    if (!res.ok || !res.data) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao iniciar inventário.' });
      return;
    }
    setSelectedId(res.data.id);
    setNewModalOpen(false);
    setCountNotes('');
    await onRefresh();
    onFeedback({
      type: 'success',
      text: `Inventário ${res.data.code} iniciado (rascunho não altera saldos até a conclusão).`,
    });
  }

  async function handleSaveDraft() {
    if (!selectedCount) return;
    const updates = selectedCount.items.map((it) => {
      const raw = draftValues[it.id];
      const parsed =
        raw !== undefined
          ? raw.trim() === ''
            ? null
            : Number(raw.replace(',', '.'))
          : it.countedQty;
      return { itemId: it.id, countedQty: parsed };
    });
    const res = await inventoryService.saveInventoryCountDraft(
      selectedCount.id,
      updates,
      'em_revisao'
    );
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao salvar contagem.' });
      return;
    }
    await onRefresh();
    onFeedback({
      type: 'success',
      text: 'Contagem salva em revisão (saldos de estoque permanecem inalterados até concluir).',
    });
  }

  async function handleConclude(allowRebase: boolean) {
    if (!selectedCount) return;
    // Primeiro persistir eventuais valores digitados no draft local
    if (Object.keys(draftValues).length > 0) {
      const updates = selectedCount.items.map((it) => {
        const raw = draftValues[it.id];
        const parsed =
          raw !== undefined
            ? raw.trim() === ''
              ? null
              : Number(raw.replace(',', '.'))
            : it.countedQty;
        return { itemId: it.id, countedQty: parsed };
      });
      await inventoryService.saveInventoryCountDraft(selectedCount.id, updates, 'em_revisao');
    }

    const res = await inventoryService.concludeInventoryCount(
      selectedCount.id,
      concludeJust || 'Conciliação física concluída após revisão',
      actor,
      { allowRebaseToCurrentBalance: allowRebase }
    );
    if (!res.ok || !res.data) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao concluir inventário.' });
      return;
    }
    setConcludeJust('');
    setDraftValues({});
    await onRefresh();
    onFeedback({
      type: 'success',
      text: `Inventário concluído com ${res.data.adjustmentMovements.length} ajuste(s) gerado(s) uma única vez.`,
    });
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[#172B3A]">Inventários ({counts.length})</h3>
          <Button size="sm" onClick={() => setNewModalOpen(true)}>
            <Plus className="w-3.5 h-3.5" />
            Novo
          </Button>
        </div>
        <div className="divide-y divide-slate-100">
          {counts.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                setSelectedId(c.id);
                setDraftValues({});
              }}
              className={`w-full text-left px-4 py-3 ${
                selectedCount?.id === c.id
                  ? 'bg-[#24677D]/10 border-l-2 border-[#24677D]'
                  : 'hover:bg-slate-50'
              }`}
            >
              <div className="flex justify-between items-center">
                <span className="font-semibold text-sm text-[#172B3A]">{c.code}</span>
                <span className="text-[11px] px-1.5 py-0.5 rounded bg-slate-100 text-[#172B3A]">
                  {INVENTORY_COUNT_STATUS_LABELS[c.status]}
                </span>
              </div>
              <div className="text-xs text-[#64748B] mt-0.5">
                Ref.: {formatIsoDateBR(c.referenceDate)} · {c.items.length} item(ns)
              </div>
            </button>
          ))}
        </div>
      </div>

      <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-4 shadow-xs space-y-4">
        {selectedCount ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-semibold text-[#172B3A] flex items-center gap-2">
                  <ClipboardCheck className="w-4 h-4 text-[#24677D]" />
                  {selectedCount.code} — {INVENTORY_COUNT_STATUS_LABELS[selectedCount.status]}
                </h3>
                <p className="text-xs text-[#64748B]">
                  Responsável: {selectedCount.responsibleNameSnapshot} · Data:{' '}
                  {formatIsoDateBR(selectedCount.referenceDate)}
                </p>
              </div>
              {selectedCount.adjustmentsApplied && (
                <span className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Ajustes aplicados (bloqueado contra duplicação)
                </span>
              )}
            </div>

            {staleWarnings.length > 0 && (
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                <div>
                  <strong>Atenção — saldos alterados durante a contagem:</strong> ocorreram
                  movimentações após o snapshot em {staleWarnings.length} item(ns). Revalide os
                  saldos atuais antes de concluir.
                </div>
              </div>
            )}

            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-[#64748B] border-b border-slate-200">
                  <tr>
                    <th className="text-left px-3 py-2 font-medium">Produto / Lote</th>
                    <th className="text-left px-3 py-2 font-medium">Local</th>
                    <th className="text-right px-3 py-2 font-medium">Registrado</th>
                    <th className="text-right px-3 py-2 font-medium">Contado físico</th>
                    <th className="text-right px-3 py-2 font-medium">Divergência</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {selectedCount.items.map((it) => {
                    const p = productMap.get(it.productId);
                    const loc = locationMap.get(it.locationId);
                    const lot = it.lotId ? lotMap.get(it.lotId) : undefined;
                    const displayVal =
                      draftValues[it.id] !== undefined
                        ? draftValues[it.id]
                        : it.countedQty !== null
                          ? String(it.countedQty)
                          : '';
                    const numeric = displayVal.trim() === '' ? null : Number(displayVal.replace(',', '.'));
                    const diff =
                      numeric !== null && Number.isFinite(numeric)
                        ? numeric - it.recordedQtyAtSnapshot
                        : it.divergenceQty;
                    return (
                      <tr key={it.id}>
                        <td className="px-3 py-2">
                          <div className="font-medium text-[#172B3A]">{p?.name ?? 'Produto'}</div>
                          <div className="text-[#64748B]">{lot?.lotNumber ?? 'Sem lote'}</div>
                        </td>
                        <td className="px-3 py-2 text-[#64748B]">{loc?.name}</td>
                        <td className="px-3 py-2 text-right font-medium">
                          {formatQtyPtBr(it.recordedQtyAtSnapshot)} {it.unit}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {selectedCount.adjustmentsApplied ? (
                            <strong>{formatQtyPtBr(it.countedQty ?? 0)}</strong>
                          ) : (
                            <input
                              value={displayVal}
                              onChange={(e) =>
                                setDraftValues((prev) => ({ ...prev, [it.id]: e.target.value }))
                              }
                              className="w-20 text-right px-2 py-1 border border-slate-200 rounded bg-white"
                            />
                          )}
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-semibold ${
                            diff === 0
                              ? 'text-emerald-700'
                              : diff < 0
                                ? 'text-red-700'
                                : 'text-[#24677D]'
                          }`}
                        >
                          {diff > 0 ? '+' : ''}
                          {formatQtyPtBr(diff)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {!selectedCount.adjustmentsApplied && selectedCount.status !== 'cancelado' && (
              <div className="space-y-3 pt-2 border-t border-slate-100">
                <div>
                  <label className="block text-xs font-medium text-[#172B3A] mb-1">
                    Justificativa para conciliação e geração dos ajustes *
                  </label>
                  <input
                    value={concludeJust}
                    onChange={(e) => setConcludeJust(e.target.value)}
                    placeholder="Ex.: Conferência física mensal do almoxarifado"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div className="flex flex-wrap justify-end gap-2">
                  <Button variant="secondary" onClick={() => void handleSaveDraft()}>
                    Salvar rascunho / revisão
                  </Button>
                  <Button onClick={() => void handleConclude(staleWarnings.length > 0)}>
                    {staleWarnings.length > 0
                      ? 'Revalidar saldos e concluir ajustes'
                      : 'Concluir inventário e aplicar ajustes'}
                  </Button>
                </div>
              </div>
            )}
          </>
        ) : (
          <p className="text-sm text-[#64748B]">Selecione ou crie um inventário físico.</p>
        )}
      </div>

      <Modal open={newModalOpen} onClose={() => setNewModalOpen(false)} title="Iniciar novo inventário físico" size="sm">
        <form onSubmit={(e) => void handleCreateCount(e)} className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">Escopo *</label>
            <select
              value={scopeType}
              onChange={(e) => setScopeType(e.target.value as InventoryCountScopeType)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
            >
              <option value="organizacao">Organização inteira</option>
              <option value="local">Local de armazenamento específico</option>
              <option value="produto">Produto específico</option>
            </select>
          </div>
          {scopeType === 'local' && (
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Local</label>
              <select
                value={scopeLocationId}
                onChange={(e) => setScopeLocationId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          {scopeType === 'produto' && (
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Produto</label>
              <select
                value={scopeProductId}
                onChange={(e) => setScopeProductId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">Observações</label>
            <textarea
              rows={2}
              value={countNotes}
              onChange={(e) => setCountNotes(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setNewModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit">Criar inventário</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
