import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { Clock, ArrowLeft } from 'lucide-react';
import { BRAND_CONFIG } from '@/shared/brand';
import { APP_VERSION_LABEL } from '@/shared/version';
import { SIDEBAR_NAV_ITEMS } from '@/src/components/layout/Sidebar';
import { Button } from '@/src/components/ui/Button';

export function PlannedModulePage() {
  const { moduleId } = useParams<{ moduleId: string }>();
  const moduleInfo = SIDEBAR_NAV_ITEMS.find((item) => item.id === moduleId && item.planned);
  const Icon = moduleInfo?.icon ?? Clock;

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-medium text-[#24677D]">Módulo do Roadmap</p>
        <h1 className="text-xl sm:text-2xl font-semibold text-[#142D40] mt-1">
          {moduleInfo?.label ?? 'Módulo Planejado'}
        </h1>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 max-w-2xl">
        <div className="flex items-start gap-4">
          <div className="w-11 h-11 rounded-lg bg-[#F4F7FA] border border-slate-200 flex items-center justify-center text-[#24677D] shrink-0">
            <Icon className="w-5 h-5" />
          </div>
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
              <span className="font-medium text-[#142D40]">Disponibilidade futura</span>
              <span aria-hidden="true">·</span>
              <span>Não implementado na {APP_VERSION_LABEL}</span>
            </div>

            <p className="text-sm text-[#172B3A] leading-relaxed">
              {moduleInfo?.plannedSummary ??
                `Este módulo faz parte da arquitetura incremental do ${BRAND_CONFIG.productName} (${BRAND_CONFIG.descriptor}) e será disponibilizado em versões futuras.`}
            </p>

            <p className="text-xs text-[#64748B] leading-relaxed">
              Na versão demonstrativa {APP_VERSION_LABEL} estão ativos os módulos de Dashboard Executivo, Agenda
              (diária/semanal/mensal/lista, disponibilidade, bloqueios e lista de espera),
              Pacientes, Prontuários, Central de Documentos, Planos de tratamento, Cirurgias e Pós-Operatório, Financeiro
              integrado, Precificação/Custos/Rentabilidade, Estoque/Compras/Fornecedores, CRM e
              Captação Comercial, Convênios e Faturamento, Organização &amp; Unidades, Equipes &amp; Tarefas,
              Relatórios / Inteligência Gerencial (Indicadores, Produtividade,
              Metas, Alertas e Diagnóstico), Segurança e Acessos e Configurações. Nenhuma operação deste módulo
              planejado é simulada nesta entrega.
            </p>

            <div className="pt-2 flex flex-wrap gap-2">
              <Link to="/">
                <Button variant="primary" size="sm" icon={<ArrowLeft className="w-3.5 h-3.5" />}>
                  Voltar ao Dashboard
                </Button>
              </Link>
              <Link to="/agenda">
                <Button variant="secondary" size="sm">
                  Ir para Agenda
                </Button>
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
