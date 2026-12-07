import React, { useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ClipboardCheck, Users } from 'lucide-react';
import { APP_VERSION_LABEL } from '@/shared/version';
import { ModuleBackendUnavailableBanner } from '@/src/components/ui/ModuleBackendUnavailableBanner';
import { useClinicData } from '@/src/hooks/useClinicData';
import { getPersistenceMode, isBackendPersistenceMode } from '@/src/lib/persistenceMode';
import { TeamMembersAndInvitesTab } from './TeamMembersAndInvitesTab';
import { TeamTasksAndAnnouncementsTab } from './TeamTasksAndAnnouncementsTab';

type TeamTabId = 'pessoas-equipes' | 'tarefas-avisos';

const TEAM_TABS: Array<{
  id: TeamTabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'pessoas-equipes', label: 'Profissionais, Colaboradores & Equipes', icon: Users },
  { id: 'tarefas-avisos', label: 'Central de Tarefas & Avisos', icon: ClipboardCheck },
];

export function TeamPage() {
  const { snapshot, refresh } = useClinicData();
  const { tab } = useParams<{ tab?: string }>();
  const navigate = useNavigate();

  const activeTab: TeamTabId = useMemo(() => {
    const matched = TEAM_TABS.find((t) => t.id === tab);
    return matched ? matched.id : 'pessoas-equipes';
  }, [tab]);

  if (!snapshot) return null;

  const persistenceMode = getPersistenceMode();
  if (isBackendPersistenceMode(persistenceMode)) {
    return (
      <div className="space-y-5">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold text-[#142D40] tracking-tight">
            Equipes, Profissionais e Tarefas Internas
          </h1>
          <p className="text-xs sm:text-sm text-[#64748B] mt-0.5">
            Gestão de pessoas e rotinas internas · {APP_VERSION_LABEL}
          </p>
        </div>
        <ModuleBackendUnavailableBanner moduleName="Gestão de Profissionais, Colaboradores, Equipes e Tarefas" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <div className="flex items-center gap-2">
          <Users className="w-5 h-5 text-[#24677D]" />
          <h1 className="text-xl sm:text-2xl font-semibold text-[#142D40] tracking-tight">
            Equipes, Profissionais e Tarefas
          </h1>
        </div>
        <p className="text-xs sm:text-sm text-[#64748B] mt-0.5">
          Cadastro avançado de profissionais, colaboradores (com ou sem acesso), equipes, convites
          demonstrativos, tarefas internas e avisos administrativos · {APP_VERSION_LABEL}
        </p>
      </div>

      <div className="border-b border-slate-200 overflow-x-auto">
        <nav className="flex gap-1 min-w-max" aria-label="Abas de Equipes e Tarefas">
          {TEAM_TABS.map((t) => {
            const Icon = t.icon;
            const isActive = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => navigate(`/equipe/${t.id}`)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'border-[#24677D] text-[#142D40] bg-white rounded-t-lg'
                    : 'border-transparent text-[#64748B] hover:text-[#172B3A] hover:border-slate-300'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </nav>
      </div>

      {activeTab === 'pessoas-equipes' && (
        <TeamMembersAndInvitesTab snapshot={snapshot} onRefresh={refresh} />
      )}
      {activeTab === 'tarefas-avisos' && (
        <TeamTasksAndAnnouncementsTab snapshot={snapshot} onRefresh={refresh} />
      )}
    </div>
  );
}
