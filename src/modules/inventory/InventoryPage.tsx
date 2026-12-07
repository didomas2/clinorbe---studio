import React, { useState } from 'react';
import { APP_VERSION_LABEL } from '@/shared/version';
import { ModuleBackendUnavailableBanner } from '@/src/components/ui/ModuleBackendUnavailableBanner';
import {
  ArrowLeftRight,
  BarChart3,
  Boxes,
  Building2,
  ClipboardCheck,
  LayoutDashboard,
  Package,
  QrCode,
  Scale,
  Settings,
  ShoppingCart,
} from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import type { ReplenishmentAlert } from '@/src/domain/inventory/inventoryCountAndReportingRules';
import { useClinicData } from '@/src/hooks/useClinicData';
import { useSession } from '@/src/app/SessionContext';
import { inventoryService, type InventoryActor } from '@/src/services/inventoryService';
import { InventoryConsumptionTab } from './InventoryConsumptionTab';
import { InventoryCountsTab } from './InventoryCountsTab';
import { InventoryLotsAndTraceabilityTab } from './InventoryLotsAndTraceabilityTab';
import { InventoryOverviewTab } from './InventoryOverviewTab';
import { InventoryProcurementTab } from './InventoryProcurementTab';
import { InventoryProductsTab } from './InventoryProductsTab';
import { InventoryReportsTab } from './InventoryReportsTab';
import { InventorySettingsTab } from './InventorySettingsTab';
import { InventoryStockAndMovementsTab } from './InventoryStockAndMovementsTab';
import { InventorySuppliersTab } from './InventorySuppliersTab';

type InventoryTabKey =
  | 'visao-geral'
  | 'produtos'
  | 'fornecedores'
  | 'estoques'
  | 'lotes'
  | 'compras'
  | 'inventarios'
  | 'consumo'
  | 'relatorios'
  | 'configuracoes';

const TABS: Array<{
  key: InventoryTabKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'visao-geral', label: 'Visão geral', icon: LayoutDashboard },
  { key: 'produtos', label: 'Produtos', icon: Package },
  { key: 'fornecedores', label: 'Fornecedores', icon: Building2 },
  { key: 'estoques', label: 'Estoques e Mov.', icon: ArrowLeftRight },
  { key: 'lotes', label: 'Lotes e Validades', icon: QrCode },
  { key: 'compras', label: 'Compras e Cotações', icon: ShoppingCart },
  { key: 'inventarios', label: 'Inventários', icon: ClipboardCheck },
  { key: 'consumo', label: 'Consumo e Custos', icon: Scale },
  { key: 'relatorios', label: 'Relatórios', icon: BarChart3 },
  { key: 'configuracoes', label: 'Configurações', icon: Settings },
];

export function InventoryPage() {
  const { tab } = useParams<{ tab?: string }>();
  const navigate = useNavigate();
  const { snapshot, refresh } = useClinicData();
  const { activeProfessional } = useSession();
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const activeTab: InventoryTabKey = TABS.some((t) => t.key === tab)
    ? (tab as InventoryTabKey)
    : 'visao-geral';

  if (!snapshot) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-[#64748B]">
        Carregando módulo de estoque e suprimentos...
      </div>
    );
  }

  const actor: InventoryActor = {
    professionalId: activeProfessional?.id ?? snapshot.professionals[0]?.id,
    name: activeProfessional?.name ?? snapshot.professionals[0]?.name ?? 'Responsável Demo',
  };

  function handleNavigateTab(nextTab: string) {
    navigate(nextTab === 'visao-geral' ? '/estoque' : `/estoque/${nextTab}`);
  }

  async function handleCreateRequisitionFromAlert(alert: ReplenishmentAlert) {
    const prod = (snapshot?.inventoryProducts ?? []).find((p) => p.id === alert.productId);
    const destLocId =
      alert.locationId ?? snapshot?.inventoryLocations?.[0]?.id ?? '';
    if (!prod || !destLocId) return;

    const factor = prod.purchaseToStorageFactor * prod.storageToConsumptionFactor;
    const suggestedPurchaseQty = Math.max(1, Math.ceil(alert.shortfallQty / (factor || 1)));

    const res = await inventoryService.createPurchaseRequisition(
      {
        productId: prod.id,
        quantity: suggestedPurchaseQty,
        unit: prod.purchaseUnit,
        destinationLocationId: destLocId,
        priority: alert.availableQty <= 0 ? 'urgente' : 'alta',
        justification: `Reposição originada por alerta de estoque abaixo do mínimo (${alert.availableQty}/${alert.minStockQty} ${alert.unit}).`,
      },
      actor
    );
    if (!res.ok) {
      setFeedback({ type: 'error', text: res.error ?? 'Erro ao criar solicitação.' });
      return;
    }
    await refresh();
    setFeedback({
      type: 'success',
      text: `Solicitação de compra criada para "${prod.name}". Nenhuma compra é executada automaticamente.`,
    });
    handleNavigateTab('compras');
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Boxes className="w-5 h-5 text-[#24677D]" />
            <h1 className="text-xl font-semibold text-[#172B3A]">
              Estoque, Compras e Fornecedores
            </h1>
          </div>
          <p className="text-xs text-[#64748B] mt-0.5">
            Controle centralizado de produtos, múltiplos locais, lotes, validades, compras,
            inventários e rastreabilidade demonstrativa ({APP_VERSION_LABEL}).
          </p>
        </div>
      </div>

      <ModuleBackendUnavailableBanner moduleName="Estoque, Compras e Fornecedores" />

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`px-4 py-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs underline opacity-80 hover:opacity-100"
          >
            Fechar
          </button>
        </div>
      )}

      {/* Navegação interna limpa e agrupada */}
      <div className="bg-white rounded-xl border border-slate-200 p-2 shadow-xs">
        <div className="flex flex-wrap gap-1">
          {TABS.map((t) => {
            const Icon = t.icon;
            const isActive = activeTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => handleNavigateTab(t.key)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                  isActive
                    ? 'bg-[#142D40] text-white'
                    : 'text-[#64748B] hover:text-[#172B3A] hover:bg-slate-100'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {activeTab === 'visao-geral' && (
        <InventoryOverviewTab
          snapshot={snapshot}
          onNavigateTab={handleNavigateTab}
          onCreateRequisitionFromAlert={handleCreateRequisitionFromAlert}
        />
      )}
      {activeTab === 'produtos' && (
        <InventoryProductsTab
          snapshot={snapshot}
          onRefresh={refresh}
          onFeedback={setFeedback}
        />
      )}
      {activeTab === 'fornecedores' && (
        <InventorySuppliersTab
          snapshot={snapshot}
          actor={actor}
          onRefresh={refresh}
          onFeedback={setFeedback}
        />
      )}
      {activeTab === 'estoques' && (
        <InventoryStockAndMovementsTab
          snapshot={snapshot}
          actor={actor}
          onRefresh={refresh}
          onFeedback={setFeedback}
        />
      )}
      {activeTab === 'lotes' && (
        <InventoryLotsAndTraceabilityTab
          snapshot={snapshot}
          actor={actor}
          onRefresh={refresh}
          onFeedback={setFeedback}
        />
      )}
      {activeTab === 'compras' && (
        <InventoryProcurementTab
          snapshot={snapshot}
          actor={actor}
          onRefresh={refresh}
          onFeedback={setFeedback}
        />
      )}
      {activeTab === 'inventarios' && (
        <InventoryCountsTab
          snapshot={snapshot}
          actor={actor}
          onRefresh={refresh}
          onFeedback={setFeedback}
        />
      )}
      {activeTab === 'consumo' && (
        <InventoryConsumptionTab
          snapshot={snapshot}
          actor={actor}
          onRefresh={refresh}
          onFeedback={setFeedback}
        />
      )}
      {activeTab === 'relatorios' && <InventoryReportsTab snapshot={snapshot} />}
      {activeTab === 'configuracoes' && (
        <InventorySettingsTab
          snapshot={snapshot}
          onRefresh={refresh}
          onFeedback={setFeedback}
        />
      )}
    </div>
  );
}
