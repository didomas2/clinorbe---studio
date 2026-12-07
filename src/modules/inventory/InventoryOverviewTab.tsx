import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  Clock,
  PackageCheck,
  PackageX,
  ShieldAlert,
  ShoppingCart,
  TrendingDown,
} from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { formatCentsBRL as formatCentsToBrl } from '@/src/domain/financialMath';
import {
  computeInventoryDashboardKpis,
  type ReplenishmentAlert,
} from '@/src/domain/inventory/inventoryCountAndReportingRules';
import { buildUpcomingProcedureAvailabilityAlerts } from '@/src/domain/inventory/procedureExecutionAndExternalRules';
import { formatQtyPtBr } from '@/src/domain/inventory/quantityAndCostRules';
import { getTodayIsoDate } from '@/src/lib/date';
import type { ClinicDataSnapshot } from '@/src/repositories/contracts';

interface Props {
  snapshot: ClinicDataSnapshot;
  onNavigateTab: (tab: string) => void;
  onCreateRequisitionFromAlert: (alert: ReplenishmentAlert) => Promise<void>;
}

export function InventoryOverviewTab({
  snapshot,
  onNavigateTab,
  onCreateRequisitionFromAlert,
}: Props) {
  const todayIso = getTodayIsoDate(snapshot.clinic.timezone);

  const kpis = useMemo(
    () =>
      computeInventoryDashboardKpis({
        organizationId: snapshot.selectedOrganizationId,
        products: snapshot.inventoryProducts ?? [],
        locations: snapshot.inventoryLocations ?? [],
        lots: snapshot.inventoryLots ?? [],
        movements: snapshot.inventoryMovements ?? [],
        reservations: snapshot.inventoryReservations ?? [],
        purchaseOrders: snapshot.purchaseOrders ?? [],
        settings: snapshot.inventorySettings,
        referenceIsoDate: todayIso,
      }),
    [snapshot, todayIso]
  );

  const pendingReconciliations = (snapshot.inventoryConsumptionPendings ?? []).filter(
    (p) => p.status === 'pendente_conciliacao'
  ).length;

  const upcomingAvailabilityAlerts = useMemo(
    () =>
      buildUpcomingProcedureAvailabilityAlerts({
        organizationId: snapshot.selectedOrganizationId,
        referenceIsoDate: todayIso,
        horizonDays: 14,
        appointments: snapshot.appointments,
        treatmentPlans: snapshot.treatmentPlans,
        surgicalCases: snapshot.surgicalCases,
        procedures: snapshot.procedures,
        technicalSheets: snapshot.procedureTechnicalSheets ?? [],
        pricingMaterials: snapshot.pricingMaterials ?? [],
        products: snapshot.inventoryProducts ?? [],
        lots: snapshot.inventoryLots ?? [],
        movements: snapshot.inventoryMovements ?? [],
        reservations: snapshot.inventoryReservations ?? [],
      }),
    [snapshot, todayIso]
  );

  return (
    <div className="space-y-5">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-[#64748B]">
            <span>Produtos ativos</span>
            <Boxes className="w-4 h-4 text-[#24677D]" />
          </div>
          <p className="text-2xl font-semibold text-[#172B3A] mt-1">{kpis.activeProductsCount}</p>
          <p className="text-xs text-[#64748B] mt-1">
            Sem estoque: <strong className="text-red-700">{kpis.outOfStockProductsCount}</strong> ·
            Abaixo do mínimo:{' '}
            <strong className="text-amber-700">{kpis.belowMinProductsCount}</strong>
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-[#64748B]">
            <span>Valor gerencial (estoque próprio)</span>
            <PackageCheck className="w-4 h-4 text-emerald-700" />
          </div>
          <p className="text-2xl font-semibold text-[#172B3A] mt-1">
            {formatCentsToBrl(kpis.ownStockManagerialValueCents)}
          </p>
          <p className="text-xs text-[#64748B] mt-1">
            Exclui materiais de terceiros/consignados ({kpis.thirdPartyBucketsCount} registro(s))
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-[#64748B]">
            <span>Validades e bloqueios</span>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-2xl font-semibold text-[#172B3A] mt-1">
            {kpis.nearExpirationLotsCount + kpis.expiredLotsCount}
          </p>
          <p className="text-xs text-[#64748B] mt-1">
            Vencidos: <strong className="text-red-700">{kpis.expiredLotsCount}</strong> · Próximos:{' '}
            <strong className="text-amber-700">{kpis.nearExpirationLotsCount}</strong> · Quarentena:{' '}
            <strong>{kpis.quarantinedOrBlockedLotsCount}</strong>
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-[#64748B]">
            <span>Operação & Perdas</span>
            <ShoppingCart className="w-4 h-4 text-[#24677D]" />
          </div>
          <p className="text-2xl font-semibold text-[#172B3A] mt-1">
            {kpis.pendingPurchaseOrdersCount} pedido(s)
          </p>
          <p className="text-xs text-[#64748B] mt-1">
            Reservas ativas: <strong>{kpis.activeReservationsCount}</strong> · Perdas:{' '}
            <strong className="text-red-700">{formatCentsToBrl(kpis.lossesTotalCostCents)}</strong>
          </p>
        </div>
      </div>

      {/* Quantidades disponíveis agrupadas por unidade (NUNCA soma unidades incompatíveis) */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h3 className="text-sm font-semibold text-[#172B3A]">
              Quantidades disponíveis agrupadas por unidade de consumo
            </h3>
            <p className="text-xs text-[#64748B]">
              Unidades incompatíveis são apresentadas separadamente para preservar a integridade dos
              saldos. Acima do máximo: {kpis.aboveMaxProductsCount} produto(s).
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => onNavigateTab('estoques')}>
              Ver saldos e movimentações
              <ArrowRight className="w-3.5 h-3.5" />
            </Button>
            <Button variant="secondary" size="sm" onClick={() => onNavigateTab('compras')}>
              Compras e recebimentos
            </Button>
          </div>
        </div>
        {kpis.availableByUnit.length === 0 ? (
          <p className="text-xs text-[#64748B]">Nenhuma movimentação de estoque registrada ainda.</p>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {kpis.availableByUnit.map((u) => (
              <div
                key={u.unit}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5"
              >
                <div className="text-xs text-[#64748B] capitalize">{u.unit}</div>
                <div className="text-lg font-semibold text-[#172B3A] mt-0.5">
                  {formatQtyPtBr(u.totalAvailableQty)}{' '}
                  <span className="text-xs font-normal text-[#64748B]">{u.unitShortLabel}</span>
                </div>
                {u.totalReservedQty > 0 && (
                  <div className="text-[11px] text-[#24677D] mt-0.5">
                    +{formatQtyPtBr(u.totalReservedQty)} reservado(s)
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Alertas de conciliação clínica pendente */}
      {pendingReconciliations > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-medium text-amber-900">
                {pendingReconciliations} consumo(s) clínico(s) pendente(s) de conciliação
                administrativa
              </p>
              <p className="text-xs text-amber-800 mt-0.5">
                Registros clínicos preservados sem gerar saldo negativo de estoque. Revise e concilie
                na aba Consumo.
              </p>
            </div>
          </div>
          <Button variant="secondary" size="sm" onClick={() => onNavigateTab('consumo')}>
            Revisar pendências
          </Button>
        </div>
      )}

      {/* Alertas de Reposição (Estoque abaixo do mínimo) */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600" />
            <h3 className="text-sm font-semibold text-[#172B3A]">
              Alertas de reposição (abaixo do estoque mínimo)
            </h3>
          </div>
          <span className="text-xs text-[#64748B]">
            Nenhuma compra é efetuada automaticamente — crie solicitações para cotação e aprovação
          </span>
        </div>

        {kpis.replenishmentAlerts.length === 0 ? (
          <div className="p-6 text-center text-sm text-[#64748B]">
            Todos os produtos ativos estão dentro ou acima do estoque mínimo configurado.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-[#64748B] border-b border-slate-200">
                <tr>
                  <th className="text-left px-4 py-2.5 font-medium">Produto</th>
                  <th className="text-left px-4 py-2.5 font-medium">Escopo / Local</th>
                  <th className="text-right px-4 py-2.5 font-medium">Disponível</th>
                  <th className="text-right px-4 py-2.5 font-medium">Mínimo</th>
                  <th className="text-right px-4 py-2.5 font-medium">Em pedido</th>
                  <th className="text-right px-4 py-2.5 font-medium">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {kpis.replenishmentAlerts.map((al) => (
                  <tr key={`${al.productId}-${al.locationId ?? 'org'}`} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-[#172B3A]">{al.productName}</div>
                      <div className="text-xs text-[#64748B]">{al.internalCode}</div>
                    </td>
                    <td className="px-4 py-2.5 text-xs text-[#64748B]">{al.locationName}</td>
                    <td className="px-4 py-2.5 text-right font-medium text-red-700">
                      {formatQtyPtBr(al.availableQty)} {al.unit}
                    </td>
                    <td className="px-4 py-2.5 text-right text-[#172B3A]">
                      {formatQtyPtBr(al.minStockQty)} {al.unit}
                    </td>
                    <td className="px-4 py-2.5 text-right text-[#24677D]">
                      {formatQtyPtBr(al.onOrderQty)} {al.unit}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void onCreateRequisitionFromAlert(al)}
                      >
                        Criar solicitação
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Alertas de disponibilidade para procedimentos próximos (próximos 14 dias) */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <PackageX className="w-4 h-4 text-amber-600" />
            <h3 className="text-sm font-semibold text-[#172B3A]">
              Disponibilidade de materiais para procedimentos próximos (14 dias)
            </h3>
          </div>
          <span className="text-xs text-[#64748B]">
            Cruzamento preventivo com fichas técnicas — sem baixa automática de estoque
          </span>
        </div>

        {upcomingAvailabilityAlerts.length === 0 ? (
          <div className="p-5 text-center text-xs text-[#64748B]">
            Nenhuma falta prevista de materiais próprios para os procedimentos agendados nos
            próximos 14 dias.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-[#64748B] border-b border-slate-200">
                <tr>
                  <th className="text-left px-4 py-2.5 font-medium">Produto</th>
                  <th className="text-right px-4 py-2.5 font-medium">Demanda prevista</th>
                  <th className="text-right px-4 py-2.5 font-medium">Disponível próprio</th>
                  <th className="text-right px-4 py-2.5 font-medium">Déficit</th>
                  <th className="text-left px-4 py-2.5 font-medium">Procedimentos impactados</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {upcomingAvailabilityAlerts.map((al) => (
                  <tr key={`${al.productId}-${al.variantId ?? 'base'}`} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-[#172B3A]">{al.productName}</div>
                      <div className="text-[#64748B]">
                        {al.internalCode}
                        {al.expiredOrBlockedLotCount > 0 && (
                          <span className="ml-2 text-amber-700 font-medium">
                            · {al.expiredOrBlockedLotCount} lote(s) vencido(s)/bloqueado(s)
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-right text-[#172B3A]">
                      {formatQtyPtBr(al.requiredQty)} {al.unit}
                    </td>
                    <td className="px-4 py-2.5 text-right text-[#64748B]">
                      {formatQtyPtBr(al.availableQty)} {al.unit}
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold text-red-700">
                      -{formatQtyPtBr(al.shortfallQty)} {al.unit}
                    </td>
                    <td className="px-4 py-2.5 text-[#64748B]">
                      {al.affectedProcedures
                        .slice(0, 3)
                        .map(
                          (p) =>
                            `${p.procedureName}${p.scheduledDate ? ` (${p.scheduledDate})` : ''}`
                        )
                        .join(' · ')}
                      {al.affectedProcedures.length > 3 &&
                        ` +${al.affectedProcedures.length - 3} outro(s)`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Nota metodológica */}
      <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-[#64748B] flex flex-wrap items-start gap-2">
        <TrendingDown className="w-4 h-4 text-[#24677D] shrink-0 mt-0.5" />
        <p>
          <strong>Nota gerencial demonstrativa:</strong> Os saldos exibidos são derivados
          exclusivamente das movimentações registradas (nunca editados diretamente). O valor
          gerencial utiliza custo médio ponderado móvel para itens fungíveis e custo específico para
          dispositivos rastreados, não constituindo avaliação contábil oficial nem garantia
          regulatória/sanitária de produção.
        </p>
      </div>
    </div>
  );
}
