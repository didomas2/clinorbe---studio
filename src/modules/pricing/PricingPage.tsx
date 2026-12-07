import React from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ModuleBackendUnavailableBanner } from '@/src/components/ui/ModuleBackendUnavailableBanner';
import {
  Activity,
  BarChart3,
  Building2,
  Calculator,
  Clock,
  FileSpreadsheet,
  Gauge,
  Scale,
  Settings2,
  SlidersHorizontal,
  TrendingUp,
} from 'lucide-react';
import { CapacityAndClinicalHourTab } from './CapacityAndClinicalHourTab';
import { CareStructuresTab } from './CareStructuresTab';
import { FixedCostsTab } from './FixedCostsTab';
import { NegotiationSimulatorTab } from './NegotiationSimulatorTab';
import { PricingEngineTab } from './PricingEngineTab';
import { PricingOverviewTab } from './PricingOverviewTab';
import { PricingSettingsTab } from './PricingSettingsTab';
import { ProfitabilityAndBreakEvenTab } from './ProfitabilityAndBreakEvenTab';
import { TechnicalSheetsTab } from './TechnicalSheetsTab';

export type PricingTabId =
  | 'visao-geral'
  | 'estruturas'
  | 'custos-fixos'
  | 'capacidade'
  | 'hora-clinica'
  | 'fichas-tecnicas'
  | 'precificacao'
  | 'simulador'
  | 'rentabilidade'
  | 'ponto-equilibrio'
  | 'configuracoes';

interface PricingTabDef {
  id: PricingTabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const PRICING_TABS: PricingTabDef[] = [
  { id: 'visao-geral', label: 'Visão geral', icon: BarChart3 },
  { id: 'estruturas', label: 'Estruturas de atendimento', icon: Building2 },
  { id: 'custos-fixos', label: 'Custos fixos', icon: FileSpreadsheet },
  { id: 'capacidade', label: 'Capacidade produtiva', icon: Gauge },
  { id: 'hora-clinica', label: 'Hora clínica', icon: Clock },
  { id: 'fichas-tecnicas', label: 'Fichas técnicas', icon: Activity },
  { id: 'precificacao', label: 'Precificação', icon: Calculator },
  { id: 'simulador', label: 'Simulador de negociação', icon: SlidersHorizontal },
  { id: 'rentabilidade', label: 'Rentabilidade', icon: TrendingUp },
  { id: 'ponto-equilibrio', label: 'Ponto de equilíbrio', icon: Scale },
  { id: 'configuracoes', label: 'Configurações', icon: Settings2 },
];

export function PricingPage() {
  const { tab } = useParams<{ tab?: string }>();
  const navigate = useNavigate();

  const resolvedTab: PricingTabId = PRICING_TABS.some((t) => t.id === tab)
    ? (tab as PricingTabId)
    : 'visao-geral';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-[#24677D]">
            Controladoria, Custos e Precificação Clínica (Demo)
          </p>
          <h1 className="text-xl sm:text-2xl font-semibold text-[#142D40] mt-1">
            Precificação e Rentabilidade
          </h1>
          <p className="text-xs text-[#64748B] mt-1">
            Simulação econômica demonstrativa em BRL (centavos inteiros). Estimativas gerenciais
            não substituem contabilidade oficial, apuração tributária ou consultoria fiscal.
          </p>
        </div>
      </div>

      <ModuleBackendUnavailableBanner moduleName="Precificação e Rentabilidade (UI)" />

      {/* Horizontal Sub-Navigation (11 organized sections) */}
      <div
        role="tablist"
        aria-label="Seções do módulo de precificação"
        className="bg-white border border-slate-200 rounded-xl p-1.5 flex items-center gap-1 overflow-x-auto"
      >
        {PRICING_TABS.map((item) => {
          const Icon = item.icon;
          const isActive = item.id === resolvedTab;
          return (
            <button
              key={item.id}
              role="tab"
              type="button"
              aria-selected={isActive}
              onClick={() => navigate(`/precificacao/${item.id}`)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                isActive
                  ? 'bg-[#142D40] text-white'
                  : 'text-[#172B3A] hover:bg-slate-100'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Body */}
      {resolvedTab === 'visao-geral' && <PricingOverviewTab />}
      {resolvedTab === 'estruturas' && <CareStructuresTab />}
      {resolvedTab === 'custos-fixos' && <FixedCostsTab />}
      {resolvedTab === 'capacidade' && <CapacityAndClinicalHourTab mode="capacidade" />}
      {resolvedTab === 'hora-clinica' && <CapacityAndClinicalHourTab mode="hora-clinica" />}
      {resolvedTab === 'fichas-tecnicas' && <TechnicalSheetsTab />}
      {resolvedTab === 'precificacao' && <PricingEngineTab />}
      {resolvedTab === 'simulador' && <NegotiationSimulatorTab />}
      {resolvedTab === 'rentabilidade' && <ProfitabilityAndBreakEvenTab mode="rentabilidade" />}
      {resolvedTab === 'ponto-equilibrio' && <ProfitabilityAndBreakEvenTab mode="ponto-equilibrio" />}
      {resolvedTab === 'configuracoes' && <PricingSettingsTab />}
    </div>
  );
}
