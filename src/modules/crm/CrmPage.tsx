import React, { useState } from 'react';
import { APP_VERSION_LABEL } from '@/shared/version';
import { ModuleBackendUnavailableBanner } from '@/src/components/ui/ModuleBackendUnavailableBanner';
import {
  BarChart3,
  CheckSquare,
  FileSpreadsheet,
  HeartHandshake,
  Kanban,
  LayoutDashboard,
  Megaphone,
  Settings,
  UserPlus,
} from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { useSession } from '@/src/app/SessionContext';
import { useClinicData } from '@/src/hooks/useClinicData';
import type { CrmActor } from '@/src/services/crmService';
import { CrmBudgetsTab } from './CrmBudgetsTab';
import { CrmCampaignsTab } from './CrmCampaignsTab';
import { CrmLeadsTab } from './CrmLeadsTab';
import { CrmOverviewTab } from './CrmOverviewTab';
import { CrmPipelineTab } from './CrmPipelineTab';
import { CrmRelationshipTab } from './CrmRelationshipTab';
import { CrmReportsTab } from './CrmReportsTab';
import { CrmSettingsTab } from './CrmSettingsTab';
import { CrmTasksTab } from './CrmTasksTab';

type CrmTabKey =
  | 'visao-geral'
  | 'leads'
  | 'pipeline'
  | 'tarefas'
  | 'orcamentos'
  | 'campanhas'
  | 'relacionamento'
  | 'relatorios'
  | 'configuracoes';

const TABS: Array<{
  key: CrmTabKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'visao-geral', label: 'Visão geral', icon: LayoutDashboard },
  { key: 'leads', label: 'Leads', icon: UserPlus },
  { key: 'pipeline', label: 'Pipeline', icon: Kanban },
  { key: 'tarefas', label: 'Tarefas', icon: CheckSquare },
  { key: 'orcamentos', label: 'Orçamentos', icon: FileSpreadsheet },
  { key: 'campanhas', label: 'Campanhas', icon: Megaphone },
  { key: 'relacionamento', label: 'Relacionamento', icon: HeartHandshake },
  { key: 'relatorios', label: 'Relatórios', icon: BarChart3 },
  { key: 'configuracoes', label: 'Configurações', icon: Settings },
];

export function CrmPage() {
  const { tab } = useParams<{ tab?: string }>();
  const navigate = useNavigate();
  const { snapshot, refresh } = useClinicData();
  const { activeProfessional } = useSession();
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const activeTab: CrmTabKey = TABS.some((t) => t.key === tab)
    ? (tab as CrmTabKey)
    : 'visao-geral';

  if (!snapshot) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-[#64748B]">
        Carregando módulo de CRM e gestão comercial...
      </div>
    );
  }

  const actor: CrmActor = {
    professionalId: activeProfessional?.id ?? snapshot.professionals[0]?.id,
    name: activeProfessional?.name ?? snapshot.professionals[0]?.name ?? 'Responsável Comercial Demo',
  };

  function handleNavigateTab(nextTab: string) {
    navigate(nextTab === 'visao-geral' ? '/crm' : `/crm/${nextTab}`);
  }

  return (
    <div className="space-y-5">
      {/* Cabeçalho do módulo */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold text-[#142D40] tracking-tight">
            CRM, Captação de Pacientes e Gestão Comercial
          </h1>
          <p className="text-xs sm:text-sm text-[#64748B] mt-0.5">
            Gestão demonstrativa de leads, pipeline Kanban, follow-up, campanhas, relacionamento e indicadores comerciais · {APP_VERSION_LABEL}
          </p>
        </div>
        <span className="text-[11px] font-medium text-[#24677D] bg-[#24677D]/10 border border-[#24677D]/20 px-2.5 py-1 rounded-lg self-start sm:self-auto">
          Sem disparo automático · Sem APIs externas
        </span>
      </div>

      <ModuleBackendUnavailableBanner moduleName="CRM e Gestão Comercial" />

      {/* Feedback de ação */}
      {feedback && (
        <div
          role="status"
          className={`rounded-xl px-4 py-2.5 text-xs flex items-center justify-between gap-3 border ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-semibold underline cursor-pointer shrink-0"
          >
            Fechar
          </button>
        </div>
      )}

      {/* Navegação interna em abas (Seção 39) */}
      <div className="bg-white border border-slate-200 rounded-xl p-1.5 overflow-x-auto">
        <div className="flex items-center gap-1 min-w-max">
          {TABS.map((t) => {
            const Icon = t.icon;
            const isActive = activeTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => handleNavigateTab(t.key)}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'bg-[#142D40] text-white'
                    : 'text-[#64748B] hover:text-[#142D40] hover:bg-slate-100'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Conteúdo da aba ativa */}
      {activeTab === 'visao-geral' && (
        <CrmOverviewTab snapshot={snapshot} onNavigateTab={handleNavigateTab} />
      )}
      {activeTab === 'leads' && (
        <CrmLeadsTab
          snapshot={snapshot}
          actor={actor}
          onRefresh={refresh}
          onFeedback={setFeedback}
        />
      )}
      {activeTab === 'pipeline' && (
        <CrmPipelineTab
          snapshot={snapshot}
          actor={actor}
          onRefresh={refresh}
          onFeedback={setFeedback}
        />
      )}
      {activeTab === 'tarefas' && (
        <CrmTasksTab
          snapshot={snapshot}
          actor={actor}
          onRefresh={refresh}
          onFeedback={setFeedback}
        />
      )}
      {activeTab === 'orcamentos' && (
        <CrmBudgetsTab
          snapshot={snapshot}
          actor={actor}
          onRefresh={refresh}
          onFeedback={setFeedback}
        />
      )}
      {activeTab === 'campanhas' && (
        <CrmCampaignsTab
          snapshot={snapshot}
          onRefresh={refresh}
          onFeedback={setFeedback}
        />
      )}
      {activeTab === 'relacionamento' && (
        <CrmRelationshipTab
          snapshot={snapshot}
          actor={actor}
          onRefresh={refresh}
          onFeedback={setFeedback}
        />
      )}
      {activeTab === 'relatorios' && (
        <CrmReportsTab snapshot={snapshot} onFeedback={setFeedback} />
      )}
      {activeTab === 'configuracoes' && (
        <CrmSettingsTab
          snapshot={snapshot}
          onRefresh={refresh}
          onFeedback={setFeedback}
        />
      )}
    </div>
  );
}
