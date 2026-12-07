import React, { useMemo, useState } from 'react';
import { CheckCircle2, DollarSign, FileSpreadsheet, PackageCheck, Plus, ShoppingCart } from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { Modal } from '@/src/components/ui/Modal';
import { formatCentsBRL as formatCentsToBrl, parseCurrencyInputToCents } from '@/src/domain/financialMath';
import {
  getAllInventoryUnits,
  PURCHASE_ORDER_STATUS_LABELS,
  PURCHASE_PRIORITY_LABELS,
  PURCHASE_REQUISITION_STATUS_LABELS,
} from '@/src/domain/inventory/labelsAndCatalog';
import {
  computeOrderItemPendingConsumptionQty,
  hasActivePayableForPurchaseOrder,
  normalizeQuotesForComparison,
} from '@/src/domain/inventory/procurementRules';
import {
  formatQtyPtBr,
  getPurchaseToConsumptionFactor,
} from '@/src/domain/inventory/quantityAndCostRules';
import { addDaysToIsoDate, formatIsoDateBR, getTodayIsoDate } from '@/src/lib/date';
import { generateUuid } from '@/src/lib/uuid';
import type { ClinicDataSnapshot } from '@/src/repositories/contracts';
import { inventoryService, type InventoryActor } from '@/src/services/inventoryService';
import type { PurchaseOrder, PurchasePriority, PurchaseQuote } from '@/src/types/inventory';

interface Props {
  snapshot: ClinicDataSnapshot;
  actor: InventoryActor;
  onRefresh: () => Promise<void>;
  onFeedback: (msg: { type: 'success' | 'error'; text: string }) => void;
}

export function InventoryProcurementTab({ snapshot, actor, onRefresh, onFeedback }: Props) {
  const todayIso = getTodayIsoDate(snapshot.clinic.timezone);
  const [subView, setSubView] = useState<'pedidos' | 'solicitacoes' | 'cotacoes'>('pedidos');

  const products = snapshot.inventoryProducts ?? [];
  const locations = snapshot.inventoryLocations ?? [];
  const suppliers = snapshot.suppliers;
  const requisitions = snapshot.purchaseRequisitions ?? [];
  const quotes = snapshot.purchaseQuotes ?? [];
  const orders = snapshot.purchaseOrders ?? [];
  const receipts = snapshot.purchaseReceipts ?? [];
  const payables = snapshot.payableTitles ?? [];
  const units = getAllInventoryUnits(snapshot.inventorySettings);

  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const supplierMap = useMemo(() => new Map(suppliers.map((s) => [s.id, s])), [suppliers]);
  const locationMap = useMemo(() => new Map(locations.map((l) => [l.id, l])), [locations]);

  // Modals
  const [reqModalOpen, setReqModalOpen] = useState(false);
  const [quoteModalOpen, setQuoteModalOpen] = useState(false);
  const [poModalOpen, setPoModalOpen] = useState(false);
  const [receiptOrder, setReceiptOrder] = useState<PurchaseOrder | null>(null);
  const [payableOrder, setPayableOrder] = useState<PurchaseOrder | null>(null);

  // Requisition form
  const [reqProductId, setReqProductId] = useState(products[0]?.id ?? '');
  const [reqQty, setReqQty] = useState('2');
  const [reqUnit, setReqUnit] = useState(products[0]?.purchaseUnit ?? 'caixa');
  const [reqLocationId, setReqLocationId] = useState(locations[0]?.id ?? '');
  const [reqPriority, setReqPriority] = useState<PurchasePriority>('media');
  const [reqDesiredDate, setReqDesiredDate] = useState(addDaysToIsoDate(todayIso, 7));
  const [reqJust, setReqJust] = useState('');

  // Quote form
  const [qReqId, setQReqId] = useState('');
  const [qSupplierId, setQSupplierId] = useState(suppliers[0]?.id ?? '');
  const [qProductId, setQProductId] = useState(products[0]?.id ?? '');
  const [qQty, setQQty] = useState('2');
  const [qUnit, setQUnit] = useState('caixa');
  const [qFactor, setQFactor] = useState('100');
  const [qUnitPriceBrl, setQUnitPriceBrl] = useState('45,00');
  const [qDiscountBrl, setQDiscountBrl] = useState('0,00');
  const [qFreightBrl, setQFreightBrl] = useState('0,00');
  const [qPaymentTerms, setQPaymentTerms] = useState('Boleto 30 dias');
  const [qLeadDays, setQLeadDays] = useState('5');

  // Purchase Order form
  const [poSupplierId, setPoSupplierId] = useState(suppliers[0]?.id ?? '');
  const [poLocationId, setPoLocationId] = useState(locations[0]?.id ?? '');
  const [poProductId, setPoProductId] = useState(products[0]?.id ?? '');
  const [poQty, setPoQty] = useState('2');
  const [poUnitPriceBrl, setPoUnitPriceBrl] = useState('50,00');
  const [poFreightBrl, setPoFreightBrl] = useState('0,00');
  const [poDiscountBrl, setPoDiscountBrl] = useState('0,00');
  const [poTaxesBrl, setPoTaxesBrl] = useState('0,00');
  const [poTerms, setPoTerms] = useState('Boleto 30 dias');
  const [poExpectedDate, setPoExpectedDate] = useState(addDaysToIsoDate(todayIso, 5));

  // Receipt modal state
  const [recDate, setRecDate] = useState(todayIso);
  const [recDocRef, setRecDocRef] = useState('');
  const [recQtyByItem, setRecQtyByItem] = useState<Record<string, string>>({});
  const [recLotByItem, setRecLotByItem] = useState<Record<string, string>>({});
  const [recExpByItem, setRecExpByItem] = useState<Record<string, string>>({});
  const [recIdemKey, setRecIdemKey] = useState('');

  // Payable modal state
  const [payInstallmentsCount, setPayInstallmentsCount] = useState('1');
  const [payFirstDueDate, setPayFirstDueDate] = useState(addDaysToIsoDate(todayIso, 30));
  const [payCategoryId, setPayCategoryId] = useState(
    snapshot.financialCategories.find((c) => c.kind === 'expense')?.id ?? ''
  );
  const [payConfirmed, setPayConfirmed] = useState(false);

  const normalizedQuotes = useMemo(() => normalizeQuotesForComparison(quotes), [quotes]);

  async function handleCreateRequisition(e: React.FormEvent) {
    e.preventDefault();
    const res = await inventoryService.createPurchaseRequisition(
      {
        productId: reqProductId,
        quantity: Number(reqQty.replace(',', '.')),
        unit: reqUnit,
        destinationLocationId: reqLocationId,
        priority: reqPriority,
        desiredDate: reqDesiredDate || undefined,
        justification: reqJust,
      },
      actor
    );
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao criar solicitação.' });
      return;
    }
    setReqModalOpen(false);
    setReqJust('');
    await onRefresh();
    onFeedback({ type: 'success', text: 'Solicitação de compra registrada.' });
  }

  async function handleCreateQuote(e: React.FormEvent) {
    e.preventDefault();
    const unitCents = parseCurrencyInputToCents(qUnitPriceBrl);
    const discCents = parseCurrencyInputToCents(qDiscountBrl || '0');
    const frCents = parseCurrencyInputToCents(qFreightBrl || '0');
    if (unitCents === null || discCents === null || frCents === null) {
      onFeedback({ type: 'error', text: 'Valores monetários da cotação inválidos.' });
      return;
    }
    const res = await inventoryService.createPurchaseQuote({
      requisitionId: qReqId || undefined,
      supplierId: qSupplierId,
      productId: qProductId,
      quantity: Number(qQty.replace(',', '.')),
      commercialUnit: qUnit,
      conversionToConsumptionFactor: Number(qFactor.replace(',', '.')),
      unitPriceCents: unitCents,
      discountCents: discCents,
      freightCents: frCents,
      paymentTerms: qPaymentTerms,
      leadTimeDays: qLeadDays.trim() ? Number(qLeadDays) : undefined,
    });
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao registrar cotação.' });
      return;
    }
    setQuoteModalOpen(false);
    await onRefresh();
    onFeedback({
      type: 'success',
      text: 'Cotação adicionada à tabela comparativa normalizada.',
    });
  }

  async function handleConvertQuoteToOrder(q: PurchaseQuote) {
    const res = await inventoryService.createPurchaseOrder(
      {
        supplierId: q.supplierId,
        destinationLocationId: locations[0]?.id ?? '',
        ownership: 'clinica',
        requisitionId: q.requisitionId,
        quoteId: q.id,
        items: [
          {
            productId: q.productId,
            variantId: q.variantId,
            orderedPurchaseQty: q.quantity,
            purchaseUnit: q.commercialUnit,
            conversionToConsumptionFactor: q.conversionToConsumptionFactor,
            unitPurchasePriceCents: q.unitPriceCents,
            discountCents: q.discountCents,
          },
        ],
        freightCents: q.freightCents,
        otherExpensesCents: q.otherExpensesCents,
        orderNonRecoverableTaxesCents: q.nonRecoverableTaxesCents,
        paymentTerms: q.paymentTerms,
        expectedDeliveryDate: q.leadTimeDays
          ? addDaysToIsoDate(todayIso, q.leadTimeDays)
          : undefined,
      },
      actor
    );
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao converter cotação em pedido.' });
      return;
    }
    setSubView('pedidos');
    await onRefresh();
    onFeedback({
      type: 'success',
      text: 'Pedido de compra criado por decisão explícita (não gera saldo físico até o recebimento).',
    });
  }

  async function handleCreateManualOrder(e: React.FormEvent) {
    e.preventDefault();
    const prod = productMap.get(poProductId);
    if (!prod) return;
    const unitCents = parseCurrencyInputToCents(poUnitPriceBrl);
    const frCents = parseCurrencyInputToCents(poFreightBrl || '0');
    const discCents = parseCurrencyInputToCents(poDiscountBrl || '0');
    const taxCents = parseCurrencyInputToCents(poTaxesBrl || '0');
    if (unitCents === null || frCents === null || discCents === null || taxCents === null) {
      onFeedback({ type: 'error', text: 'Valores monetários do pedido inválidos.' });
      return;
    }
    const res = await inventoryService.createPurchaseOrder(
      {
        supplierId: poSupplierId,
        destinationLocationId: poLocationId,
        ownership: 'clinica',
        items: [
          {
            productId: prod.id,
            orderedPurchaseQty: Number(poQty.replace(',', '.')),
            purchaseUnit: prod.purchaseUnit,
            conversionToConsumptionFactor: getPurchaseToConsumptionFactor(prod),
            unitPurchasePriceCents: unitCents,
          },
        ],
        orderDiscountCents: discCents,
        freightCents: frCents,
        orderNonRecoverableTaxesCents: taxCents,
        paymentTerms: poTerms,
        expectedDeliveryDate: poExpectedDate || undefined,
      },
      actor
    );
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao criar pedido de compra.' });
      return;
    }
    setPoModalOpen(false);
    await onRefresh();
    onFeedback({
      type: 'success',
      text: 'Pedido confirmado (aguardando recebimento físico para entrada em estoque).',
    });
  }

  function openReceiptModal(order: PurchaseOrder) {
    setReceiptOrder(order);
    setRecDate(todayIso);
    setRecDocRef('');
    setRecIdemKey(`REC-${order.code}-${generateUuid().slice(0, 8)}`);
    const qInit: Record<string, string> = {};
    const lInit: Record<string, string> = {};
    const eInit: Record<string, string> = {};
    for (const item of order.items) {
      const pendingCons = computeOrderItemPendingConsumptionQty(item);
      const pendingPurchase =
        item.conversionToConsumptionFactor > 0
          ? pendingCons / item.conversionToConsumptionFactor
          : 0;
      qInit[item.id] = pendingPurchase > 0 ? String(pendingPurchase) : '0';
      lInit[item.id] = `LOT-${order.code.replace('PED-', '')}`;
      eInit[item.id] = addDaysToIsoDate(todayIso, 365);
    }
    setRecQtyByItem(qInit);
    setRecLotByItem(lInit);
    setRecExpByItem(eInit);
  }

  async function handleConfirmReceipt(e: React.FormEvent) {
    e.preventDefault();
    if (!receiptOrder) return;
    const payloadItems = receiptOrder.items
      .map((it) => ({
        purchaseOrderItemId: it.id,
        receivedPurchaseQty: Number((recQtyByItem[it.id] ?? '0').replace(',', '.')),
        lotNumber: recLotByItem[it.id] || undefined,
        expirationDate: recExpByItem[it.id] || undefined,
      }))
      .filter((x) => x.receivedPurchaseQty > 0);

    const res = await inventoryService.registerPurchaseReceipt(
      {
        purchaseOrderId: receiptOrder.id,
        receiptIdempotencyKey: recIdemKey,
        receivedDate: recDate,
        invoiceReferenceDemo: recDocRef || undefined,
        items: payloadItems,
      },
      actor
    );
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao registrar recebimento.' });
      return;
    }
    setReceiptOrder(null);
    await onRefresh();
    onFeedback({
      type: 'success',
      text: 'Recebimento confirmado e entrada de estoque gerada somente para a quantidade efetivamente recebida.',
    });
  }

  async function handleGeneratePayable(e: React.FormEvent) {
    e.preventDefault();
    if (!payableOrder) return;
    const count = Math.max(1, Math.min(24, Number(payInstallmentsCount) || 1));
    const baseAmount = Math.floor(payableOrder.totalOrderCents / count);
    const remainder = payableOrder.totalOrderCents - baseAmount * count;

    const installments = Array.from({ length: count }, (_, idx) => ({
      dueDate: addDaysToIsoDate(payFirstDueDate, idx * 30),
      amountCents: idx === 0 ? baseAmount + remainder : baseAmount,
    }));

    const res = await inventoryService.generatePayableFromPurchaseOrder({
      purchaseOrderId: payableOrder.id,
      explicitUserConfirmed: payConfirmed,
      categoryId: payCategoryId,
      issueDate: todayIso,
      installments,
    });
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao gerar conta a pagar.' });
      return;
    }
    setPayableOrder(null);
    setPayConfirmed(false);
    await onRefresh();
    onFeedback({
      type: 'success',
      text: 'Obrigação financeira criada em Contas a Pagar (separada do custo de consumo clínico).',
    });
  }

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['pedidos', `Pedidos e recebimentos (${orders.length})`],
              ['solicitacoes', `Solicitações (${requisitions.length})`],
              ['cotacoes', `Cotações comparativas (${quotes.length})`],
            ] as const
          ).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              onClick={() => setSubView(k)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                subView === k
                  ? 'bg-[#142D40] text-white'
                  : 'bg-slate-100 text-[#172B3A] hover:bg-slate-200'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => setReqModalOpen(true)}>
            <Plus className="w-3.5 h-3.5" />
            Nova solicitação
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setQuoteModalOpen(true)}>
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Nova cotação
          </Button>
          <Button size="sm" onClick={() => setPoModalOpen(true)}>
            <ShoppingCart className="w-3.5 h-3.5" />
            Novo pedido
          </Button>
        </div>
      </div>

      {/* PEDIDOS E RECEBIMENTOS */}
      {subView === 'pedidos' && (
        <div className="space-y-3">
          {orders.map((order) => {
            const sup = supplierMap.get(order.supplierId);
            const loc = locationMap.get(order.destinationLocationId);
            const hasPayable = hasActivePayableForPurchaseOrder(order, payables);
            const orderReceipts = receipts.filter((r) => r.purchaseOrderId === order.id);
            const canReceive =
              order.status === 'confirmado' ||
              order.status === 'aguardando_entrega' ||
              order.status === 'parcialmente_recebido';

            return (
              <div key={order.id} className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm text-[#172B3A]">{order.code}</span>
                      <span className="text-[11px] px-2 py-0.5 rounded bg-slate-100 text-[#172B3A] font-medium">
                        {PURCHASE_ORDER_STATUS_LABELS[order.status]}
                      </span>
                      {hasPayable && (
                        <span className="text-[11px] px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                          Conta a pagar vinculada
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[#64748B] mt-0.5">
                      Fornecedor: <strong>{sup?.tradeName ?? sup?.name ?? 'Fornecedor'}</strong> ·
                      Destino: {loc?.name ?? 'Local'} · Pagto: {order.paymentTerms}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-base font-semibold text-[#172B3A]">
                      {formatCentsToBrl(order.totalOrderCents)}
                    </div>
                    <div className="text-[11px] text-[#64748B]">
                      Frete: {formatCentsToBrl(order.freightCents)} · Desc:{' '}
                      {formatCentsToBrl(order.orderDiscountCents)}
                    </div>
                  </div>
                </div>

                <div className="overflow-x-auto border border-slate-100 rounded-lg">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 text-[#64748B]">
                      <tr>
                        <th className="text-left px-3 py-2 font-medium">Item</th>
                        <th className="text-right px-3 py-2 font-medium">Pedido</th>
                        <th className="text-right px-3 py-2 font-medium">Recebido (cons.)</th>
                        <th className="text-right px-3 py-2 font-medium">Pendente (cons.)</th>
                        <th className="text-right px-3 py-2 font-medium">Custo unit. cons.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {order.items.map((it) => {
                        const prod = productMap.get(it.productId);
                        const pending = computeOrderItemPendingConsumptionQty(it);
                        return (
                          <tr key={it.id}>
                            <td className="px-3 py-2 font-medium text-[#172B3A]">
                              {prod?.name ?? 'Produto'}
                            </td>
                            <td className="px-3 py-2 text-right">
                              {formatQtyPtBr(it.orderedPurchaseQty)} {it.purchaseUnit} (
                              {formatQtyPtBr(it.orderedConsumptionQty)} {prod?.consumptionUnit})
                            </td>
                            <td className="px-3 py-2 text-right text-emerald-700 font-medium">
                              {formatQtyPtBr(it.receivedConsumptionQty)}
                            </td>
                            <td className="px-3 py-2 text-right text-amber-700 font-medium">
                              {formatQtyPtBr(pending)}
                            </td>
                            <td className="px-3 py-2 text-right">
                              {formatCentsToBrl(it.unitConsumptionCostCents)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="text-[11px] text-[#64748B]">
                    {orderReceipts.length > 0
                      ? `Recebimentos registrados: ${orderReceipts.map((r) => `${r.code} (${formatIsoDateBR(r.receivedDate)})`).join(', ')}`
                      : 'Nenhum recebimento físico registrado ainda.'}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {canReceive && (
                      <Button size="sm" onClick={() => openReceiptModal(order)}>
                        <PackageCheck className="w-3.5 h-3.5" />
                        Registrar recebimento
                      </Button>
                    )}
                    {!hasPayable && order.status !== 'cancelado' && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setPayableOrder(order);
                          setPayConfirmed(false);
                        }}
                      >
                        <DollarSign className="w-3.5 h-3.5" />
                        Gerar Conta a Pagar
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* SOLICITAÇÕES */}
      {subView === 'solicitacoes' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-[#64748B] border-b border-slate-200">
                <tr>
                  <th className="text-left px-4 py-2.5 font-medium">Código / Produto</th>
                  <th className="text-right px-4 py-2.5 font-medium">Quantidade</th>
                  <th className="text-left px-4 py-2.5 font-medium">Prioridade</th>
                  <th className="text-left px-4 py-2.5 font-medium">Situação</th>
                  <th className="text-left px-4 py-2.5 font-medium">Justificativa</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {requisitions.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-[#172B3A]">{r.code}</div>
                      <div className="text-[#64748B]">{productMap.get(r.productId)?.name}</div>
                    </td>
                    <td className="px-4 py-2.5 text-right font-medium">
                      {formatQtyPtBr(r.quantity)} {r.unit}
                    </td>
                    <td className="px-4 py-2.5">{PURCHASE_PRIORITY_LABELS[r.priority]}</td>
                    <td className="px-4 py-2.5">{PURCHASE_REQUISITION_STATUS_LABELS[r.status]}</td>
                    <td className="px-4 py-2.5 text-[#64748B]">{r.justification}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* COTAÇÕES COMPARATIVAS NORMALIZADAS */}
      {subView === 'cotacoes' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 text-xs text-[#64748B]">
            Preços normalizados para a mesma unidade de consumo equivalente. A seleção do fornecedor
            é sempre uma decisão explícita do usuário (nenhum fornecedor é escolhido automaticamente
            apenas pelo menor preço).
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-[#64748B] border-b border-slate-200">
                <tr>
                  <th className="text-left px-4 py-2.5 font-medium">Cotação / Fornecedor</th>
                  <th className="text-left px-4 py-2.5 font-medium">Produto / Embalagem</th>
                  <th className="text-right px-4 py-2.5 font-medium">Total equivalente</th>
                  <th className="text-right px-4 py-2.5 font-medium">Custo unit. normalizado</th>
                  <th className="text-right px-4 py-2.5 font-medium">Valor total</th>
                  <th className="text-left px-4 py-2.5 font-medium">Prazo / Pagto</th>
                  <th className="text-right px-4 py-2.5 font-medium">Decisão</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {normalizedQuotes.map((row) => {
                  const q = row.quote;
                  const prod = productMap.get(q.productId);
                  const sup = supplierMap.get(q.supplierId);
                  return (
                    <tr key={q.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-[#172B3A]">{q.code}</div>
                        <div className="text-[#64748B]">{sup?.tradeName ?? sup?.name}</div>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="text-[#172B3A] font-medium">{prod?.name}</div>
                        <div className="text-[#64748B]">
                          {formatQtyPtBr(q.quantity)} {q.commercialUnit} ×{' '}
                          {formatQtyPtBr(q.conversionToConsumptionFactor)}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right font-medium">
                        {formatQtyPtBr(row.totalConsumptionQty)} {prod?.consumptionUnit}
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold text-[#24677D]">
                        {formatCentsToBrl(row.normalizedLandedUnitCostCents)} / {prod?.consumptionUnit}
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold text-[#172B3A]">
                        {formatCentsToBrl(row.totalCents)}
                      </td>
                      <td className="px-4 py-2.5 text-[#64748B]">
                        {q.leadTimeDays ? `${q.leadTimeDays}d` : '-'} · {q.paymentTerms}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {q.convertedPurchaseOrderId ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Convertida
                          </span>
                        ) : (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => void handleConvertQuoteToOrder(q)}
                          >
                            Escolher e gerar pedido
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

      {/* Modal Nova Solicitação */}
      <Modal open={reqModalOpen} onClose={() => setReqModalOpen(false)} title="Nova solicitação de compra" size="md">
        <form onSubmit={(e) => void handleCreateRequisition(e)} className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">Produto *</label>
            <select
              value={reqProductId}
              onChange={(e) => {
                setReqProductId(e.target.value);
                const p = productMap.get(e.target.value);
                if (p) setReqUnit(p.purchaseUnit);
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
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Quantidade *</label>
              <input
                required
                value={reqQty}
                onChange={(e) => setReqQty(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Unidade</label>
              <select
                value={reqUnit}
                onChange={(e) => setReqUnit(e.target.value)}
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
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Local destino</label>
              <select
                value={reqLocationId}
                onChange={(e) => setReqLocationId(e.target.value)}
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
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Prioridade</label>
              <select
                value={reqPriority}
                onChange={(e) => setReqPriority(e.target.value as PurchasePriority)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {Object.entries(PURCHASE_PRIORITY_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">Data desejada</label>
            <input
              type="date"
              value={reqDesiredDate}
              onChange={(e) => setReqDesiredDate(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">Justificativa *</label>
            <textarea
              required
              rows={2}
              value={reqJust}
              onChange={(e) => setReqJust(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button type="button" variant="secondary" onClick={() => setReqModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit">Criar solicitação</Button>
          </div>
        </form>
      </Modal>

      {/* Modal Nova Cotação */}
      <Modal open={quoteModalOpen} onClose={() => setQuoteModalOpen(false)} title="Registrar cotação de fornecedor" size="md">
        <form onSubmit={(e) => void handleCreateQuote(e)} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Fornecedor *</label>
              <select
                value={qSupplierId}
                onChange={(e) => setQSupplierId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.tradeName ?? s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Produto *</label>
              <select
                value={qProductId}
                onChange={(e) => {
                  setQProductId(e.target.value);
                  const p = productMap.get(e.target.value);
                  if (p) {
                    setQUnit(p.purchaseUnit);
                    setQFactor(String(getPurchaseToConsumptionFactor(p)));
                  }
                }}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Quantidade</label>
              <input
                value={qQty}
                onChange={(e) => setQQty(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">
                Unidade comercial / Fator p/ consumo
              </label>
              <div className="flex gap-2">
                <input
                  value={qUnit}
                  onChange={(e) => setQUnit(e.target.value)}
                  className="w-1/2 px-2 py-2 text-sm border border-slate-200 rounded-lg"
                />
                <input
                  value={qFactor}
                  onChange={(e) => setQFactor(e.target.value)}
                  className="w-1/2 px-2 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Valor unitário (R$)</label>
              <input
                value={qUnitPriceBrl}
                onChange={(e) => setQUnitPriceBrl(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Frete (R$)</label>
              <input
                value={qFreightBrl}
                onChange={(e) => setQFreightBrl(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Condições pagto.</label>
              <input
                value={qPaymentTerms}
                onChange={(e) => setQPaymentTerms(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Prazo (dias)</label>
              <input
                type="number"
                value={qLeadDays}
                onChange={(e) => setQLeadDays(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button type="button" variant="secondary" onClick={() => setQuoteModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit">Salvar cotação</Button>
          </div>
        </form>
      </Modal>

      {/* Modal Novo Pedido Manual */}
      <Modal
        open={poModalOpen}
        onClose={() => setPoModalOpen(false)}
        title="Novo pedido de compra"
        subtitle="Confirmar um pedido NÃO gera entrada física de estoque — aguarda recebimento"
        size="md"
      >
        <form onSubmit={(e) => void handleCreateManualOrder(e)} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Fornecedor *</label>
              <select
                value={poSupplierId}
                onChange={(e) => setPoSupplierId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.tradeName ?? s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Local destino *</label>
              <select
                value={poLocationId}
                onChange={(e) => setPoLocationId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Produto *</label>
              <select
                value={poProductId}
                onChange={(e) => setPoProductId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {products.filter((p) => p.active).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.internalCode} — {p.name} (compra em {p.purchaseUnit})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Qtd. (un. compra) *</label>
              <input
                required
                value={poQty}
                onChange={(e) => setPoQty(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">
                Valor unit. na un. de compra (R$) *
              </label>
              <input
                required
                value={poUnitPriceBrl}
                onChange={(e) => setPoUnitPriceBrl(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Frete (R$)</label>
              <input
                value={poFreightBrl}
                onChange={(e) => setPoFreightBrl(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">
                Tributos não recuperáveis (R$)
              </label>
              <input
                value={poTaxesBrl}
                onChange={(e) => setPoTaxesBrl(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Desconto (R$)</label>
              <input
                value={poDiscountBrl}
                onChange={(e) => setPoDiscountBrl(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Entrega prevista</label>
              <input
                type="date"
                value={poExpectedDate}
                onChange={(e) => setPoExpectedDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button type="button" variant="secondary" onClick={() => setPoModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit">Confirmar pedido</Button>
          </div>
        </form>
      </Modal>

      {/* Modal Recebimento Parcial / Total */}
      <Modal
        open={Boolean(receiptOrder)}
        onClose={() => setReceiptOrder(null)}
        title={`Registrar recebimento — ${receiptOrder?.code ?? ''}`}
        subtitle="Gera movimentação de entrada somente para quantidades efetivamente recebidas"
        size="lg"
      >
        {receiptOrder && (
          <form onSubmit={(e) => void handleConfirmReceipt(e)} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#172B3A] mb-1">Data efetiva *</label>
                <input
                  type="date"
                  required
                  value={recDate}
                  onChange={(e) => setRecDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#172B3A] mb-1">
                  Documento de entrega (demo)
                </label>
                <input
                  value={recDocRef}
                  onChange={(e) => setRecDocRef(e.target.value)}
                  placeholder="Ex.: DOC-DEMO-123"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
            </div>

            <div className="space-y-2">
              {receiptOrder.items.map((it) => {
                const prod = productMap.get(it.productId);
                const pendingCons = computeOrderItemPendingConsumptionQty(it);
                return (
                  <div key={it.id} className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
                    <div className="flex justify-between text-xs">
                      <strong className="text-[#172B3A]">{prod?.name}</strong>
                      <span className="text-[#64748B]">
                        Pendente: {formatQtyPtBr(pendingCons)} {prod?.consumptionUnit}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[11px] text-[#64748B]">
                          Qtd. recebida ({it.purchaseUnit})
                        </label>
                        <input
                          value={recQtyByItem[it.id] ?? '0'}
                          onChange={(e) =>
                            setRecQtyByItem((prev) => ({ ...prev, [it.id]: e.target.value }))
                          }
                          className="w-full px-2.5 py-1.5 text-sm border border-slate-200 rounded bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-[#64748B]">Lote</label>
                        <input
                          value={recLotByItem[it.id] ?? ''}
                          onChange={(e) =>
                            setRecLotByItem((prev) => ({ ...prev, [it.id]: e.target.value }))
                          }
                          className="w-full px-2.5 py-1.5 text-sm border border-slate-200 rounded bg-white"
                        />
                      </div>
                      {!prod?.expirationNotApplicable && (
                        <div>
                          <label className="block text-[11px] text-[#64748B]">Validade</label>
                          <input
                            type="date"
                            value={recExpByItem[it.id] ?? ''}
                            onChange={(e) =>
                              setRecExpByItem((prev) => ({ ...prev, [it.id]: e.target.value }))
                            }
                            className="w-full px-2.5 py-1.5 text-sm border border-slate-200 rounded bg-white"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <Button type="button" variant="secondary" onClick={() => setReceiptOrder(null)}>
                Cancelar
              </Button>
              <Button type="submit">Confirmar recebimento físico</Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal Gerar Conta a Pagar com Confirmação Explícita */}
      <Modal
        open={Boolean(payableOrder)}
        onClose={() => setPayableOrder(null)}
        title={`Gerar Contas a Pagar — ${payableOrder?.code ?? ''}`}
        subtitle="Reutiliza o módulo Financeiro existente e bloqueia duplicidade de obrigações"
        size="sm"
      >
        {payableOrder && (
          <form onSubmit={(e) => void handleGeneratePayable(e)} className="space-y-3">
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs">
              Total do pedido:{' '}
              <strong className="text-[#172B3A]">
                {formatCentsToBrl(payableOrder.totalOrderCents)}
              </strong>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">
                Categoria financeira *
              </label>
              <select
                value={payCategoryId}
                onChange={(e) => setPayCategoryId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {snapshot.financialCategories
                  .filter((c) => c.kind === 'expense')
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#172B3A] mb-1">Parcelas</label>
                <input
                  type="number"
                  min={1}
                  max={24}
                  value={payInstallmentsCount}
                  onChange={(e) => setPayInstallmentsCount(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#172B3A] mb-1">1º vencimento</label>
                <input
                  type="date"
                  value={payFirstDueDate}
                  onChange={(e) => setPayFirstDueDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
            </div>
            <label className="flex items-start gap-2 text-xs text-[#172B3A] p-2.5 rounded-lg bg-amber-50 border border-amber-200">
              <input
                type="checkbox"
                checked={payConfirmed}
                onChange={(e) => setPayConfirmed(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                Confirmo explicitamente a criação da obrigação em Contas a Pagar para este pedido de
                compra (aquisição de estoque separada do custo econômico de consumo).
              </span>
            </label>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setPayableOrder(null)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={!payConfirmed}>
                Gerar obrigação
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
