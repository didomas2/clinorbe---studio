import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Building2, ShieldAlert } from 'lucide-react';
import { useSession } from '@/src/app/SessionContext';
import { ModuleBackendUnavailableBanner } from '@/src/components/ui/ModuleBackendUnavailableBanner';
import { isBackendPersistenceMode } from '@/src/lib/persistenceMode';
import { clinicService } from '@/src/services/clinicService';
import type { ClinicDataSnapshot } from '@/src/types/models';
import {
  InsuranceContractualTablesTab,
  InsuranceOperatorsAndPlansTab,
  InsuranceOverviewTab,
} from './InsuranceOverviewAndOperatorsTab';
import {
  InsuranceAuthorizationsTab,
  InsuranceBeneficiariesTab,
} from './InsuranceBeneficiariesAndAuthTab';
import { InsuranceBillingTab, InsuranceGuidesTab } from './InsuranceGuidesAndBillingTab';
import {
  InsuranceGlosasAndAppealsTab,
  InsuranceReconciliationTab,
  InsuranceReportsTab,
  InsuranceSettingsTab,
} from './InsuranceGlosasReconciliationReportsTab';

type InsuranceTabId =
  | 'visao-geral'
  | 'operadoras'
  | 'tabelas'
  | 'beneficiarios'
  | 'autorizacoes'
  | 'guias'
  | 'faturamento'
  | 'glosas'
  | 'conciliacao'
  | 'relatorios'
  | 'configuracoes';

const TABS: Array<{ id: InsuranceTabId; label: string }> = [
  { id: 'visao-geral', label: 'Visão geral' },
  { id: 'operadoras', label: 'Operadoras e planos' },
  { id: 'tabelas', label: 'Tabelas contratuais' },
  { id: 'beneficiarios', label: 'Beneficiários' },
  { id: 'autorizacoes', label: 'Autorizações' },
  { id: 'guias', label: 'Guias' },
  { id: 'faturamento', label: 'Faturamento' },
  { id: 'glosas', label: 'Glosas e recursos' },
  { id: 'conciliacao', label: 'Conciliação' },
  { id: 'relatorios', label: 'Relatórios' },
  { id: 'configuracoes', label: 'Configurações' },
];

export function InsurancePage() {
  const { tab } = useParams<{ tab?: string }>();
  const navigate = useNavigate();
  const { activeProfessional } = useSession();

  const activeTab: InsuranceTabId = TABS.some((t) => t.id === tab)
    ? (tab as InsuranceTabId)
    : 'visao-geral';

  const [snapshot, setSnapshot] = useState<ClinicDataSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ text: string; isError: boolean } | null>(null);

  const load = useCallback(async () => {
    const res = await clinicService.loadSnapshot();
    if (res.ok && res.data) {
      setSnapshot(res.data);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleFeedback = (text: string, isError = false) => {
    setFeedback({ text, isError });
  };

  if (isBackendPersistenceMode()) {
    return (
      <div className="space-y-4">
        <ModuleBackendUnavailableBanner moduleName="Convênios e Faturamento" />
      </div>
    );
  }

  const actorName = activeProfessional?.name ?? 'Usuário Demo';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Building2 className="w-5 h-5 text-[#24677D]" />
            <h1 className="text-xl font-semibold text-[#172B3A]">Convênios e Faturamento</h1>
          </div>
          <p className="text-xs text-[#64748B] mt-0.5">
            Gestão demonstrativa de operadoras, planos, tabelas TUSS/contratuais, elegibilidade
            manual, autorizações, guias, lotes, glosas, recursos e conciliação.
          </p>
        </div>
        <div className="flex items-center gap-1.5 text-[11px] bg-amber-50 border border-amber-200 text-amber-900 px-2.5 py-1.5 rounded-lg">
          <ShieldAlert className="w-3.5 h-3.5 shrink-0 text-amber-700" />
          <span>Sem transmissão real ANS/TISS · Utilize apenas dados fictícios</span>
        </div>
      </div>

      {/* Subnavegação em 11 abas (Seção 39) */}
      <div className="flex items-center gap-1 overflow-x-auto pb-1 border-b border-slate-200">
        {TABS.map((t) => {
          const isActive = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => navigate(t.id === 'visao-geral' ? '/convenios' : `/convenios/${t.id}`)}
              className={`px-3 py-2 text-xs font-medium rounded-t-lg whitespace-nowrap transition-colors cursor-pointer ${
                isActive
                  ? 'bg-[#142D40] text-white'
                  : 'text-[#64748B] hover:text-[#172B3A] hover:bg-slate-100'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {feedback && (
        <div
          role="status"
          className={`px-3.5 py-2.5 rounded-lg text-xs border flex items-center justify-between ${
            feedback.isError
              ? 'bg-red-50 border-red-200 text-red-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            className="text-[11px] underline ml-3 cursor-pointer"
            onClick={() => setFeedback(null)}
          >
            Fechar
          </button>
        </div>
      )}

      {loading || !snapshot ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-[#64748B]">
          Carregando módulo de Convênios e Faturamento...
        </div>
      ) : (
        <>
          {activeTab === 'visao-geral' && <InsuranceOverviewTab snapshot={snapshot} />}
          {activeTab === 'operadoras' && (
            <InsuranceOperatorsAndPlansTab
              snapshot={snapshot}
              onChanged={load}
              onFeedback={handleFeedback}
              actorName={actorName}
            />
          )}
          {activeTab === 'tabelas' && (
            <InsuranceContractualTablesTab
              snapshot={snapshot}
              onChanged={load}
              onFeedback={handleFeedback}
            />
          )}
          {activeTab === 'beneficiarios' && (
            <InsuranceBeneficiariesTab
              snapshot={snapshot}
              onChanged={load}
              onFeedback={handleFeedback}
              actorName={actorName}
            />
          )}
          {activeTab === 'autorizacoes' && (
            <InsuranceAuthorizationsTab
              snapshot={snapshot}
              onChanged={load}
              onFeedback={handleFeedback}
            />
          )}
          {activeTab === 'guias' && (
            <InsuranceGuidesTab
              snapshot={snapshot}
              onChanged={load}
              onFeedback={handleFeedback}
              actorName={actorName}
            />
          )}
          {activeTab === 'faturamento' && (
            <InsuranceBillingTab
              snapshot={snapshot}
              onChanged={load}
              onFeedback={handleFeedback}
              actorName={actorName}
            />
          )}
          {activeTab === 'glosas' && (
            <InsuranceGlosasAndAppealsTab
              snapshot={snapshot}
              onChanged={load}
              onFeedback={handleFeedback}
              actorName={actorName}
            />
          )}
          {activeTab === 'conciliacao' && (
            <InsuranceReconciliationTab
              snapshot={snapshot}
              onChanged={load}
              onFeedback={handleFeedback}
              actorName={actorName}
            />
          )}
          {activeTab === 'relatorios' && (
            <InsuranceReportsTab snapshot={snapshot} onFeedback={handleFeedback} />
          )}
          {activeTab === 'configuracoes' && (
            <InsuranceSettingsTab
              snapshot={snapshot}
              onChanged={load}
              onFeedback={handleFeedback}
            />
          )}
        </>
      )}
    </div>
  );
}
