import React, { useMemo, useState } from 'react';
import { Building2, Edit2, History, Link2, Plus } from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { Modal } from '@/src/components/ui/Modal';
import { formatCentsBRL as formatCentsToBrl, parseCurrencyInputToCents } from '@/src/domain/financialMath';
import { getAllInventoryUnits, PURCHASE_ORDER_STATUS_LABELS } from '@/src/domain/inventory/labelsAndCatalog';
import { formatIsoDateBR } from '@/src/lib/date';
import type { ClinicDataSnapshot } from '@/src/repositories/contracts';
import { inventoryService, type InventoryActor } from '@/src/services/inventoryService';
import type { Supplier } from '@/src/types/models';

interface Props {
  snapshot: ClinicDataSnapshot;
  actor: InventoryActor;
  onRefresh: () => Promise<void>;
  onFeedback: (msg: { type: 'success' | 'error'; text: string }) => void;
}

export function InventorySuppliersTab({ snapshot, actor, onRefresh, onFeedback }: Props) {
  const [selectedSupplierId, setSelectedSupplierId] = useState<string>(
    snapshot.suppliers[0]?.id ?? ''
  );
  const [supplierModalOpen, setSupplierModalOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [linkModalOpen, setLinkModalOpen] = useState(false);

  // Supplier form
  const [tradeName, setTradeName] = useState('');
  const [legalName, setLegalName] = useState('');
  const [documentDemo, setDocumentDemo] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [commercialContact, setCommercialContact] = useState('');
  const [commercialTerms, setCommercialTerms] = useState('');
  const [averageLeadTimeDays, setAverageLeadTimeDays] = useState('5');
  const [notes, setNotes] = useState('');

  // Link product-supplier form
  const [linkProductId, setLinkProductId] = useState(snapshot.inventoryProducts?.[0]?.id ?? '');
  const [linkSupplierCode, setLinkSupplierCode] = useState('');
  const [linkPriceBrl, setLinkPriceBrl] = useState('');
  const [linkUnit, setLinkUnit] = useState('caixa');
  const [linkFactor, setLinkFactor] = useState('1');
  const [linkMinQty, setLinkMinQty] = useState('1');
  const [linkTerms, setLinkTerms] = useState('30 dias');
  const [linkLeadDays, setLinkLeadDays] = useState('5');

  const suppliers = snapshot.suppliers;
  const products = snapshot.inventoryProducts ?? [];
  const links = snapshot.productSupplierLinks ?? [];
  const orders = snapshot.purchaseOrders ?? [];
  const receipts = snapshot.purchaseReceipts ?? [];
  const payables = snapshot.payableTitles ?? [];
  const units = getAllInventoryUnits(snapshot.inventorySettings);

  const selectedSupplier = useMemo(
    () => suppliers.find((s) => s.id === selectedSupplierId) ?? suppliers[0],
    [suppliers, selectedSupplierId]
  );

  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  function openNewSupplier() {
    setEditingSupplier(null);
    setTradeName('');
    setLegalName('');
    setDocumentDemo('');
    setPhone('');
    setEmail('');
    setAddress('');
    setCommercialContact('');
    setCommercialTerms('');
    setAverageLeadTimeDays('5');
    setNotes('');
    setSupplierModalOpen(true);
  }

  function openEditSupplier(s: Supplier) {
    setEditingSupplier(s);
    setTradeName(s.tradeName ?? s.name);
    setLegalName(s.legalName ?? s.name);
    setDocumentDemo(s.documentDemo ?? '');
    setPhone(s.phone ?? '');
    setEmail(s.email ?? '');
    setAddress(s.address ?? '');
    setCommercialContact(s.commercialContact ?? '');
    setCommercialTerms(s.commercialTerms ?? '');
    setAverageLeadTimeDays(String(s.averageLeadTimeDays ?? ''));
    setNotes(s.notes ?? '');
    setSupplierModalOpen(true);
  }

  async function handleSaveSupplier(e: React.FormEvent) {
    e.preventDefault();
    const res = await inventoryService.createOrUpdateSupplier({
      id: editingSupplier?.id,
      name: tradeName || legalName,
      tradeName,
      legalName,
      documentDemo,
      phone,
      email,
      address,
      commercialContact,
      commercialTerms,
      averageLeadTimeDays: averageLeadTimeDays.trim() ? Number(averageLeadTimeDays) : undefined,
      notes,
    });
    if (!res.ok || !res.data) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao salvar fornecedor.' });
      return;
    }
    setSelectedSupplierId(res.data.id);
    setSupplierModalOpen(false);
    await onRefresh();
    onFeedback({
      type: 'success',
      text: 'Fornecedor salvo no cadastro unificado (compartilhado com o módulo Financeiro).',
    });
  }

  async function handleSaveProductLink(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSupplier) return;
    const cents = parseCurrencyInputToCents(linkPriceBrl);
    if (cents === null || cents < 0) {
      onFeedback({ type: 'error', text: 'Informe um preço válido em formato pt-BR (ex.: 45,00).' });
      return;
    }
    const res = await inventoryService.upsertProductSupplierLink(
      {
        productId: linkProductId,
        supplierId: selectedSupplier.id,
        supplierProductCode: linkSupplierCode || undefined,
        quotedPriceCents: cents,
        commercialUnit: linkUnit,
        conversionToConsumptionFactor: Number(linkFactor.replace(',', '.')) || 1,
        minOrderQty: Number(linkMinQty.replace(',', '.')) || 1,
        paymentTerms: linkTerms,
        leadTimeDays: linkLeadDays.trim() ? Number(linkLeadDays) : undefined,
      },
      actor
    );
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao vincular produto ao fornecedor.' });
      return;
    }
    setLinkModalOpen(false);
    await onRefresh();
    onFeedback({
      type: 'success',
      text: 'Preço/vínculo salvo no histórico (custos históricos de consumo permanecem preservados).',
    });
  }

  const supplierLinks = selectedSupplier
    ? links.filter((l) => l.supplierId === selectedSupplier.id)
    : [];
  const supplierOrders = selectedSupplier
    ? orders.filter((o) => o.supplierId === selectedSupplier.id)
    : [];
  const supplierReceipts = selectedSupplier
    ? receipts.filter((r) => r.supplierId === selectedSupplier.id)
    : [];
  const supplierPayables = selectedSupplier
    ? payables.filter((p) => p.supplierId === selectedSupplier.id)
    : [];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      {/* Lista de Fornecedores */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-[#172B3A]">Fornecedores ({suppliers.length})</h3>
            <p className="text-[11px] text-[#64748B]">Cadastro compartilhado com Financeiro</p>
          </div>
          <Button size="sm" onClick={openNewSupplier}>
            <Plus className="w-3.5 h-3.5" />
            Novo
          </Button>
        </div>
        <div className="divide-y divide-slate-100 max-h-[600px] overflow-y-auto">
          {suppliers.map((s) => {
            const active = selectedSupplier?.id === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setSelectedSupplierId(s.id)}
                className={`w-full text-left px-4 py-3 transition-colors ${
                  active ? 'bg-[#24677D]/10 border-l-2 border-[#24677D]' : 'hover:bg-slate-50'
                }`}
              >
                <div className="font-medium text-sm text-[#172B3A]">{s.tradeName || s.name}</div>
                <div className="text-xs text-[#64748B] truncate">{s.legalName || s.categoryHint}</div>
                <div className="text-[11px] text-[#64748B] mt-0.5">
                  {s.averageLeadTimeDays ? `Prazo médio: ${s.averageLeadTimeDays}d` : 'Fornecedor ativo'}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Detalhes e Histórico Comercial */}
      <div className="lg:col-span-2 space-y-4">
        {selectedSupplier ? (
          <>
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-[#24677D]" />
                    <h3 className="text-base font-semibold text-[#172B3A]">
                      {selectedSupplier.tradeName || selectedSupplier.name}
                    </h3>
                  </div>
                  <p className="text-xs text-[#64748B] mt-0.5">
                    {selectedSupplier.legalName}
                    {selectedSupplier.documentDemo ? ` · Doc: ${selectedSupplier.documentDemo}` : ''}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setLinkProductId(products[0]?.id ?? '');
                      setLinkPriceBrl('');
                      setLinkModalOpen(true);
                    }}
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    Vincular produto / preço
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => openEditSupplier(selectedSupplier)}
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                    Editar
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-3 pt-3 border-t border-slate-100 text-xs text-[#64748B]">
                <div>Contato: {selectedSupplier.commercialContact || '-'} · {selectedSupplier.phone || '-'}</div>
                <div>E-mail: {selectedSupplier.email || '-'}</div>
                <div>Condições: {selectedSupplier.commercialTerms || '-'}</div>
                <div>Endereço: {selectedSupplier.address || '-'}</div>
              </div>
            </div>

            {/* Produtos vinculados e Histórico de preços */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs space-y-3">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-[#24677D]" />
                <h4 className="text-sm font-semibold text-[#172B3A]">
                  Produtos vinculados e histórico de preços ({supplierLinks.length})
                </h4>
              </div>
              {supplierLinks.length === 0 ? (
                <p className="text-xs text-[#64748B]">Nenhum produto vinculado a este fornecedor.</p>
              ) : (
                <div className="space-y-2">
                  {supplierLinks.map((l) => {
                    const p = productMap.get(l.productId);
                    return (
                      <div key={l.id} className="rounded-lg border border-slate-200 p-3 text-xs">
                        <div className="flex flex-wrap justify-between gap-2">
                          <div>
                            <strong className="text-sm text-[#172B3A]">
                              {p?.name ?? 'Produto'}
                            </strong>{' '}
                            {l.supplierProductCode && (
                              <span className="text-[#64748B]">({l.supplierProductCode})</span>
                            )}
                          </div>
                          <div className="font-semibold text-[#172B3A]">
                            {formatCentsToBrl(l.quotedPriceCents)} / {l.commercialUnit}
                          </div>
                        </div>
                        <div className="text-[#64748B] mt-1">
                          Conversão: 1 {l.commercialUnit} = {l.conversionToConsumptionFactor}{' '}
                          {p?.consumptionUnit ?? 'un'} · Pagamento: {l.paymentTerms || '-'} · Prazo:{' '}
                          {l.leadTimeDays ?? '-'} dia(s)
                        </div>
                        {l.priceHistory.length > 0 && (
                          <div className="mt-2 pt-2 border-t border-slate-100 space-y-0.5 text-[11px] text-[#64748B]">
                            <div className="font-medium text-[#172B3A]">Histórico preservado:</div>
                            {l.priceHistory.slice(0, 4).map((h) => (
                              <div key={h.id}>
                                • {formatIsoDateBR(h.recordedAt.slice(0, 10))}:{' '}
                                {formatCentsToBrl(h.priceCents)} / {h.commercialUnit}
                                {h.notes ? ` (${h.notes})` : ''}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Histórico comercial: Pedidos, Recebimentos e Contas a Pagar vinculadas */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
                <h4 className="text-sm font-semibold text-[#172B3A] mb-2">
                  Pedidos e recebimentos ({supplierOrders.length} / {supplierReceipts.length})
                </h4>
                {supplierOrders.length === 0 ? (
                  <p className="text-xs text-[#64748B]">Nenhum pedido registrado.</p>
                ) : (
                  <div className="space-y-2 text-xs">
                    {supplierOrders.map((o) => (
                      <div key={o.id} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                        <div className="flex justify-between font-medium text-[#172B3A]">
                          <span>{o.code}</span>
                          <span>{formatCentsToBrl(o.totalOrderCents)}</span>
                        </div>
                        <div className="text-[#64748B] mt-0.5">
                          {PURCHASE_ORDER_STATUS_LABELS[o.status]} · {o.items.length} item(ns)
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
                <h4 className="text-sm font-semibold text-[#172B3A] mb-2">
                  Contas a pagar relacionadas ({supplierPayables.length})
                </h4>
                <p className="text-[11px] text-[#64748B] mb-2">
                  Exibição direta do módulo Financeiro, sem duplicar lançamentos.
                </p>
                {supplierPayables.length === 0 ? (
                  <p className="text-xs text-[#64748B]">Nenhuma conta a pagar vinculada.</p>
                ) : (
                  <div className="space-y-2 text-xs">
                    {supplierPayables.slice(0, 6).map((p) => (
                      <div key={p.id} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                        <div className="flex justify-between font-medium text-[#172B3A]">
                          <span className="truncate pr-2">{p.description}</span>
                          <span>{formatCentsToBrl(p.amountCents)}</span>
                        </div>
                        <div className="text-[#64748B] mt-0.5">
                          Venc.: {formatIsoDateBR(p.dueDate)} · Situação: {p.status}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </>
        ) : (
          <div className="bg-white rounded-xl border border-slate-200 p-6 text-sm text-[#64748B]">
            Selecione ou cadastre um fornecedor demonstrativo.
          </div>
        )}
      </div>

      {/* Modal Fornecedor */}
      <Modal
        open={supplierModalOpen}
        onClose={() => setSupplierModalOpen(false)}
        title={editingSupplier ? 'Editar fornecedor' : 'Novo fornecedor demonstrativo'}
        size="md"
      >
        <form onSubmit={(e) => void handleSaveSupplier(e)} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Nome fantasia *</label>
              <input
                required
                value={tradeName}
                onChange={(e) => setTradeName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Razão social</label>
              <input
                value={legalName}
                onChange={(e) => setLegalName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Documento fictício</label>
              <input
                value={documentDemo}
                onChange={(e) => setDocumentDemo(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Contato comercial</label>
              <input
                value={commercialContact}
                onChange={(e) => setCommercialContact(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Telefone</label>
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">E-mail (example.com)</label>
              <input
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">Endereço fictício</label>
            <input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Condições comerciais</label>
              <input
                value={commercialTerms}
                onChange={(e) => setCommercialTerms(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Prazo médio (dias)</label>
              <input
                type="number"
                min={0}
                value={averageLeadTimeDays}
                onChange={(e) => setAverageLeadTimeDays(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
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
            <Button type="button" variant="secondary" onClick={() => setSupplierModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit">Salvar fornecedor</Button>
          </div>
        </form>
      </Modal>

      {/* Modal Vínculo Produto-Fornecedor */}
      <Modal
        open={linkModalOpen}
        onClose={() => setLinkModalOpen(false)}
        title={`Vincular produto — ${selectedSupplier?.tradeName || selectedSupplier?.name || ''}`}
        subtitle="Atualizações de preço preservam o histórico e não modificam custos de consumos passados"
        size="md"
      >
        <form onSubmit={(e) => void handleSaveProductLink(e)} className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">Produto *</label>
            <select
              value={linkProductId}
              onChange={(e) => setLinkProductId(e.target.value)}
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
              <label className="block text-xs font-medium text-[#172B3A] mb-1">
                Código no fornecedor
              </label>
              <input
                value={linkSupplierCode}
                onChange={(e) => setLinkSupplierCode(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">
                Preço informado (R$) *
              </label>
              <input
                required
                value={linkPriceBrl}
                onChange={(e) => setLinkPriceBrl(e.target.value)}
                placeholder="Ex.: 45,00"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Unidade comercial</label>
              <select
                value={linkUnit}
                onChange={(e) => setLinkUnit(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {units.map((u) => (
                  <option key={u.key} value={u.key}>
                    {u.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">
                Fator p/ un. de consumo *
              </label>
              <input
                required
                value={linkFactor}
                onChange={(e) => setLinkFactor(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Condições pagto.</label>
              <input
                value={linkTerms}
                onChange={(e) => setLinkTerms(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Prazo entrega (dias)</label>
              <input
                type="number"
                value={linkLeadDays}
                onChange={(e) => setLinkLeadDays(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button type="button" variant="secondary" onClick={() => setLinkModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit">Salvar vínculo e preço</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
