import React from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ModuleBackendUnavailableBanner } from '@/src/components/ui/ModuleBackendUnavailableBanner';
import {
  ArrowLeftRight,
  BarChart3,
  Clock,
  FileSpreadsheet,
  HandCoins,
  Landmark,
  Receipt,
  Settings2,
  Wallet,
} from 'lucide-react';
import { BudgetsTab } from './BudgetsTab';
import { CashFlowTab } from './CashFlowTab';
import { CommissionsTab } from './CommissionsTab';
import { FinanceOverviewTab } from './FinanceOverviewTab';
import { FinanceReportsTab } from './FinanceReportsTab';
import { FinancialAccountsTab } from './FinancialAccountsTab';
import { FinancialSettingsTab } from './FinancialSettingsTab';
import { PayablesTab } from './PayablesTab';
import { ReceivablesTab } from './ReceivablesTab';

export type FinanceTabId =
  | 'visao-geral'
  | 'receber'
  | 'pagar'
  | 'fluxo-caixa'
  | 'contas'
  | 'orcamentos'
  | 'comissoes'
  | 'relatorios'
  | 'configuracoes';

interface FinanceTabDef {
  id: FinanceTabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  implemented: boolean;
  pendingNote?: string;
}

const FINANCE_TABS: FinanceTabDef[] = [
  {
    id: 'visao-geral',
    label: 'Visão geral',
    icon: BarChart3,
    implemented: true,
  },
  {
    id: 'receber',
    label: 'Contas a receber',
    icon: HandCoins,
    implemented: true,
  },
  {
    id: 'pagar',
    label: 'Contas a pagar',
    icon: Receipt,
    implemented: true,
  },
  {
    id: 'fluxo-caixa',
    label: 'Fluxo de caixa',
    icon: ArrowLeftRight,
    implemented: true,
  },
  {
    id: 'contas',
    label: 'Contas financeiras',
    icon: Landmark,
    implemented: true,
  },
  {
    id: 'orcamentos',
    label: 'Orçamentos',
    icon: FileSpreadsheet,
    implemented: true,
  },
  {
    id: 'comissoes',
    label: 'Comissões e repasses',
    icon: Wallet,
    implemented: true,
  },
  {
    id: 'relatorios',
    label: 'Relatórios',
    icon: BarChart3,
    implemented: true,
  },
  {
    id: 'configuracoes',
    label: 'Configurações financeiras',
    icon: Settings2,
    implemented: true,
  },
];

export function FinancePage() {
  const { tab } = useParams<{ tab?: string }>();
  const navigate = useNavigate();

  const resolvedTab: FinanceTabId =
    FINANCE_TABS.some((t) => t.id === tab) ? (tab as FinanceTabId) : 'visao-geral';

  const activeDef = FINANCE_TABS.find((t) => t.id === resolvedTab) ?? FINANCE_TABS[0];

  return (
    <div className="space-y-6">
      <ModuleBackendUnavailableBanner moduleName="Financeiro (UI)" />
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-[#24677D]">Gestão Financeira Integrada (Demo)</p>
          <h1 className="text-xl sm:text-2xl font-semibold text-[#142D40] mt-1">
            Financeiro da Clínica
          </h1>
          <p className="text-xs text-[#64748B] mt-1">
            Ambiente gerencial demonstrativo em BRL (centavos inteiros). Não possui validade
            fiscal, contábil ou integração bancária real.
          </p>
        </div>
      </div>

      {/* Horizontal Sub-Navigation (9 organized views) */}
      <div
        role="tablist"
        aria-label="Seções do módulo financeiro"
        className="bg-white border border-slate-200 rounded-xl p-1.5 flex items-center gap-1 overflow-x-auto"
      >
        {FINANCE_TABS.map((item) => {
          const Icon = item.icon;
          const isActive = item.id === resolvedTab;
          return (
            <button
              key={item.id}
              role="tab"
              type="button"
              aria-selected={isActive}
              onClick={() => navigate(`/financeiro/${item.id}`)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                isActive
                  ? 'bg-[#142D40] text-white'
                  : item.implemented
                    ? 'text-[#172B3A] hover:bg-slate-100'
                    : 'text-[#64748B] hover:bg-slate-50'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{item.label}</span>
              {!item.implemented && (
                <span
                  className={`text-[10px] ${isActive ? 'text-slate-300' : 'text-slate-400'}`}
                >
                  (Em breve)
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Tab Body */}
      {resolvedTab === 'visao-geral' && <FinanceOverviewTab />}
      {resolvedTab === 'receber' && <ReceivablesTab />}
      {resolvedTab === 'pagar' && <PayablesTab />}
      {resolvedTab === 'fluxo-caixa' && <CashFlowTab />}
      {resolvedTab === 'contas' && <FinancialAccountsTab />}
      {resolvedTab === 'orcamentos' && <BudgetsTab />}
      {resolvedTab === 'comissoes' && <CommissionsTab />}
      {resolvedTab === 'relatorios' && <FinanceReportsTab />}
      {resolvedTab === 'configuracoes' && <FinancialSettingsTab />}
      {!activeDef.implemented && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 max-w-2xl flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#F4F7FA] border border-slate-200 flex items-center justify-center text-[#24677D] shrink-0">
            <Clock className="w-5 h-5" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-sm font-semibold text-[#142D40]">
              {activeDef.label} — em construção incremental
            </h2>
            <p className="text-xs text-[#64748B] leading-relaxed">
              {activeDef.pendingNote}
            </p>
            <p className="text-[11px] text-[#64748B]">
              Nenhuma operação desta aba é simulada antes de sua entrega específica no Pacote 009.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
