import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  Bell,
  Check,
  Info,
  RotateCcw,
} from 'lucide-react';
import { useSession } from '@/src/app/SessionContext';
import { Button } from '@/src/components/ui/Button';
import { EmptyState } from '@/src/components/ui/EmptyState';
import {
  ALERT_CATEGORY_LABELS,
  OperationalAlertItem,
} from '@/src/domain/analytics/goalsAlertsAndDiagnosticsRules';
import { analyticsService } from '@/src/services/analyticsService';
import type { AnalyticsAlertCategory, AnalyticsAlertSeverity } from '@/src/types/analytics';

interface Props {
  alerts: OperationalAlertItem[];
  onRefresh: () => Promise<void>;
}

const SEVERITY_BADGE: Record<
  AnalyticsAlertSeverity,
  { label: string; className: string; icon: React.ComponentType<{ className?: string }> }
> = {
  critico: {
    label: 'Crítico',
    className: 'bg-rose-50 text-rose-800 border-rose-200',
    icon: AlertCircle,
  },
  atencao: {
    label: 'Atenção',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
    icon: AlertTriangle,
  },
  info: {
    label: 'Informativo',
    className: 'bg-sky-50 text-[#142D40] border-sky-200',
    icon: Info,
  },
};

export function AnalyticsAlertsTab({ alerts, onRefresh }: Props) {
  const { activeProfessional } = useSession();
  const [categoryFilter, setCategoryFilter] = useState<AnalyticsAlertCategory | 'all'>('all');
  const [readFilter, setReadFilter] = useState<'all' | 'unread' | 'read'>('all');
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const filteredAlerts = useMemo(() => {
    return alerts.filter((a) => {
      if (categoryFilter !== 'all' && a.category !== categoryFilter) return false;
      if (readFilter === 'unread' && a.isRead) return false;
      if (readFilter === 'read' && !a.isRead) return false;
      return true;
    });
  }, [alerts, categoryFilter, readFilter]);

  const unreadCount = alerts.filter((a) => !a.isRead).length;
  const criticalCount = alerts.filter((a) => a.severity === 'critico').length;

  const handleToggleRead = async (alert: OperationalAlertItem) => {
    setBusyKey(alert.alertKey);
    await analyticsService.setAlertReadState({
      alertKey: alert.alertKey,
      isRead: !alert.isRead,
      readByName: activeProfessional?.name ?? 'Profissional Demo',
    });
    setBusyKey(null);
    await onRefresh();
  };

  return (
    <div className="space-y-5">
      {/* Administrative Notice & Summary */}
      <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="text-xs text-amber-950 space-y-0.5">
          <p className="font-semibold">
            Central de Alertas Administrativos — Lido ≠ Resolvido
          </p>
          <p className="text-amber-900">
            Marcar um alerta como <strong>lido</strong> registra ciência administrativa, mas{' '}
            <strong>não resolve a pendência</strong>. O alerta só deixa de existir quando a
            condição for sanada no módulo de origem. Estes alertas são exclusivamente
            administrativos e nunca constituem diagnóstico ou triagem clínica.
          </p>
        </div>

        <div className="flex items-center gap-3 text-xs shrink-0">
          <div className="bg-white border border-amber-200 rounded-lg px-3 py-1.5 text-center">
            <div className="text-[10px] text-[#64748B]">Ativos</div>
            <div className="font-mono font-semibold text-[#142D40]">{alerts.length}</div>
          </div>
          <div className="bg-white border border-amber-200 rounded-lg px-3 py-1.5 text-center">
            <div className="text-[10px] text-[#64748B]">Não lidos</div>
            <div className="font-mono font-semibold text-[#24677D]">{unreadCount}</div>
          </div>
          <div className="bg-white border border-rose-200 rounded-lg px-3 py-1.5 text-center">
            <div className="text-[10px] text-[#64748B]">Críticos</div>
            <div className="font-mono font-semibold text-rose-700">{criticalCount}</div>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filtrar alertas por categoria"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as AnalyticsAlertCategory | 'all')}
            className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-[#172B3A]"
          >
            <option value="all">Todas as categorias</option>
            {Object.entries(ALERT_CATEGORY_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar alertas por status de leitura"
            value={readFilter}
            onChange={(e) => setReadFilter(e.target.value as 'all' | 'unread' | 'read')}
            className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-[#172B3A]"
          >
            <option value="all">Lidos e não lidos</option>
            <option value="unread">Apenas não lidos</option>
            <option value="read">Apenas lidos (ainda ativos)</option>
          </select>
        </div>

        <span className="text-xs text-[#64748B]">
          Exibindo {filteredAlerts.length} de {alerts.length} alerta(s) deduplicado(s)
        </span>
      </div>

      {/* Alerts List */}
      {filteredAlerts.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8">
          <EmptyState
            icon={<Bell className="w-5 h-5" />}
            title="Nenhum alerta administrativo para este filtro"
            description="Não há pendências administrativas ativas correspondentes aos filtros selecionados."
          />
        </div>
      ) : (
        <div className="space-y-3">
          {filteredAlerts.map((alert) => {
            const sev = SEVERITY_BADGE[alert.severity];
            const SevIcon = sev.icon;
            return (
              <div
                key={alert.alertKey}
                className={`bg-white border rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 ${
                  alert.isRead ? 'border-slate-200 opacity-90' : 'border-slate-300 shadow-xs'
                }`}
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded border ${sev.className}`}
                    >
                      <SevIcon className="w-3 h-3" />
                      {sev.label}
                    </span>
                    <span className="text-[10px] font-medium px-2 py-0.5 rounded bg-slate-100 text-[#172B3A]">
                      {ALERT_CATEGORY_LABELS[alert.category]}
                    </span>
                    {alert.isRead ? (
                      <span className="text-[10px] font-medium px-2 py-0.5 rounded bg-slate-50 border border-slate-200 text-[#64748B]">
                        Lido (causa ainda ativa)
                      </span>
                    ) : (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-[#24677D]/10 text-[#24677D]">
                        Não lido
                      </span>
                    )}
                  </div>

                  <h3 className="text-sm font-semibold text-[#172B3A]">{alert.title}</h3>
                  <p className="text-xs text-[#64748B]">{alert.description}</p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={busyKey === alert.alertKey}
                    icon={
                      alert.isRead ? (
                        <RotateCcw className="w-3.5 h-3.5" />
                      ) : (
                        <Check className="w-3.5 h-3.5" />
                      )
                    }
                    onClick={() => void handleToggleRead(alert)}
                  >
                    {alert.isRead ? 'Marcar não lido' : 'Marcar como lido'}
                  </Button>
                  <Link to={alert.sourceRoute}>
                    <Button
                      variant="primary"
                      size="sm"
                      icon={<ArrowUpRight className="w-3.5 h-3.5" />}
                    >
                      Resolver em {alert.sourceModuleLabel}
                    </Button>
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
