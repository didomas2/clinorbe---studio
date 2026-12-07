import React, { useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Building2, CalendarClock, DoorOpen } from 'lucide-react';
import { APP_VERSION_LABEL } from '@/shared/version';
import { ModuleBackendUnavailableBanner } from '@/src/components/ui/ModuleBackendUnavailableBanner';
import { useClinicData } from '@/src/hooks/useClinicData';
import { getPersistenceMode, isBackendPersistenceMode } from '@/src/lib/persistenceMode';
import { OrganizationLocationsResourcesTab } from './OrganizationLocationsResourcesTab';
import { OrganizationSchedulesContractsTab } from './OrganizationSchedulesContractsTab';
import { OrganizationStructureTab } from './OrganizationStructureTab';

type OrgTabId = 'estrutura' | 'unidades-recursos' | 'escalas-contratos';

const ORG_TABS: Array<{
  id: OrgTabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'estrutura', label: 'Estrutura & Onboarding', icon: Building2 },
  { id: 'unidades-recursos', label: 'Unidades, Salas & Recursos', icon: DoorOpen },
  { id: 'escalas-contratos', label: 'Escalas, Ausências & Contratos', icon: CalendarClock },
];

export function OrganizationPage() {
  const { snapshot, refresh } = useClinicData();
  const { tab } = useParams<{ tab?: string }>();
  const navigate = useNavigate();

  const activeTab: OrgTabId = useMemo(() => {
    const matched = ORG_TABS.find((t) => t.id === tab);
    return matched ? matched.id : 'estrutura';
  }, [tab]);

  if (!snapshot) return null;

  const persistenceMode = getPersistenceMode();
  if (isBackendPersistenceMode(persistenceMode)) {
    return (
      <div className="space-y-5">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold text-[#142D40] tracking-tight">
            Organização, Unidades e Contratos
          </h1>
          <p className="text-xs sm:text-sm text-[#64748B] mt-0.5">
            Gestão organizacional multiunidade · {APP_VERSION_LABEL}
          </p>
        </div>
        <ModuleBackendUnavailableBanner moduleName="Gestão Organizacional, Unidades, Recursos e Contratos" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <div className="flex items-center gap-2">
          <Building2 className="w-5 h-5 text-[#24677D]" />
          <h1 className="text-xl sm:text-2xl font-semibold text-[#142D40] tracking-tight">
            Organização, Unidades e Recursos
          </h1>
        </div>
        <p className="text-xs sm:text-sm text-[#64748B] mt-0.5">
          Estrutura organizacional, unidades próprias e locais externos, salas exclusivas, recursos
          reserváveis, escalas versionadas e condições de honorários · {APP_VERSION_LABEL}
        </p>
      </div>

      <div className="border-b border-slate-200 overflow-x-auto">
        <nav className="flex gap-1 min-w-max" aria-label="Abas de Gestão Organizacional">
          {ORG_TABS.map((t) => {
            const Icon = t.icon;
            const isActive = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => navigate(`/organizacao/${t.id}`)}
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

      {activeTab === 'estrutura' && (
        <OrganizationStructureTab snapshot={snapshot} onRefresh={refresh} />
      )}
      {activeTab === 'unidades-recursos' && (
        <OrganizationLocationsResourcesTab snapshot={snapshot} onRefresh={refresh} />
      )}
      {activeTab === 'escalas-contratos' && (
        <OrganizationSchedulesContractsTab snapshot={snapshot} onRefresh={refresh} />
      )}
    </div>
  );
}
