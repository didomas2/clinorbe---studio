import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard,
  CalendarDays,
  Users,
  FileHeart,
  ClipboardList,
  Scissors,
  Wallet,
  Tags,
  Package,
  UserPlus,
  Building2,
  FileText,
  Workflow,
  BarChart3,
  ShieldCheck,
  Settings,
  ChevronLeft,
  ChevronRight,
  X,
  Landmark,
  UsersRound,
} from 'lucide-react';
import type { PermissionCode } from '@/shared/authContracts';
import { BRAND_CONFIG } from '@/shared/brand';
import { APP_VERSION_LABEL } from '@/shared/version';
import { useSession } from '@/src/app/SessionContext';

export interface NavItemConfig {
  id: string;
  label: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
  requiredPermission?: PermissionCode;
  requiredAnyPermissions?: PermissionCode[];
  planned?: boolean;
  plannedSummary?: string;
}

export const SIDEBAR_NAV_ITEMS: NavItemConfig[] = [
  { id: 'dashboard', label: 'Dashboard', to: '/', icon: LayoutDashboard },
  {
    id: 'agenda',
    label: 'Agenda',
    to: '/agenda',
    icon: CalendarDays,
    requiredPermission: 'agenda.view',
  },
  {
    id: 'pacientes',
    label: 'Pacientes',
    to: '/pacientes',
    icon: Users,
    requiredPermission: 'patients.view',
  },
  {
    id: 'prontuarios',
    label: 'Prontuários',
    to: '/prontuarios',
    icon: FileHeart,
    requiredPermission: 'clinical_records.view',
  },
  {
    id: 'planos-tratamento',
    label: 'Planos de tratamento',
    to: '/planos-tratamento',
    icon: ClipboardList,
    requiredPermission: 'patients.view',
  },
  {
    id: 'cirurgias',
    label: 'Cirurgias',
    to: '/cirurgias',
    icon: Scissors,
    requiredPermission: 'agenda.view',
  },
  {
    id: 'financeiro',
    label: 'Financeiro',
    to: '/financeiro',
    icon: Wallet,
    requiredPermission: 'finance.view',
  },
  {
    id: 'precificacao',
    label: 'Precificação',
    to: '/precificacao',
    icon: Tags,
    requiredPermission: 'pricing.view',
  },
  {
    id: 'estoque',
    label: 'Estoque',
    to: '/estoque',
    icon: Package,
    requiredPermission: 'inventory.manage',
  },
  {
    id: 'crm',
    label: 'CRM',
    to: '/crm',
    icon: UserPlus,
    requiredPermission: 'crm.manage',
  },
  {
    id: 'convenios',
    label: 'Convênios',
    to: '/convenios',
    icon: Building2,
    requiredPermission: 'insurance.reports.view',
  },
  {
    id: 'documentos',
    label: 'Documentos',
    to: '/documentos',
    icon: FileText,
    requiredAnyPermissions: ['documents.view', 'documents.contracts.manage', 'documents.templates.manage'],
  },
  {
    id: 'automacoes',
    label: 'Automações',
    to: '/modulos/automacoes',
    icon: Workflow,
    planned: true,
    plannedSummary:
      'Regras operacionais futuras para lembretes, confirmações e fluxos pós-consulta.',
  },
  {
    id: 'organizacao',
    label: 'Organização & Unidades',
    to: '/organizacao',
    icon: Landmark,
    requiredPermission: 'units.manage',
  },
  {
    id: 'equipe',
    label: 'Equipes & Tarefas',
    to: '/equipe',
    icon: UsersRound,
    requiredPermission: 'tasks.manage',
  },
  {
    id: 'relatorios',
    label: 'Relatórios',
    to: '/relatorios',
    icon: BarChart3,
    requiredPermission: 'pricing.view',
  },
  {
    id: 'seguranca',
    label: 'Segurança e Acessos',
    to: '/seguranca',
    icon: ShieldCheck,
  },
  {
    id: 'configuracoes',
    label: 'Configurações',
    to: '/configuracoes',
    icon: Settings,
    requiredPermission: 'users.manage',
  },
];

interface SidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const { hasPermission } = useSession();

  const visibleItems = SIDEBAR_NAV_ITEMS.filter((item) => {
    if (item.requiredAnyPermissions && item.requiredAnyPermissions.length > 0) {
      return item.requiredAnyPermissions.some((perm) => hasPermission(perm));
    }
    return !item.requiredPermission || hasPermission(item.requiredPermission);
  });

  const renderNavContent = (isMobile: boolean) => {
    const showLabels = isMobile || !collapsed;

    return (
      <div className="flex flex-col h-full bg-[#142D40] text-slate-100 select-none">
        {/* Brand Header */}
        <div className="h-16 flex items-center justify-between px-4 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#24677D] flex items-center justify-center shrink-0 border border-white/15">
              <svg
                viewBox="0 0 24 24"
                className="w-4 h-4 text-white"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 5v14M5 12h14" />
              </svg>
            </div>
            {showLabels && (
              <div
                className="min-w-0"
                title={`${BRAND_CONFIG.productName} — ${BRAND_CONFIG.descriptor} · ${BRAND_CONFIG.tagline}`}
              >
                <div className="flex items-center gap-1.5 text-sm font-semibold tracking-tight text-white whitespace-nowrap truncate">
                  <span>{BRAND_CONFIG.productName}</span>
                  <span className="text-[10px] font-mono font-normal text-slate-300/80">
                    {APP_VERSION_LABEL}
                  </span>
                </div>
                <div className="text-[10px] text-slate-300/80 leading-tight mt-0.5 truncate">
                  {BRAND_CONFIG.descriptor}
                </div>
              </div>
            )}
          </div>

          {isMobile ? (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Fechar menu lateral"
              className="p-1.5 rounded-md text-slate-300 hover:text-white hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label={collapsed ? 'Expandir menu lateral' : 'Recolher menu lateral'}
              title={collapsed ? 'Expandir menu' : 'Recolher menu'}
              className="p-1.5 rounded-md text-slate-300 hover:text-white hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white cursor-pointer"
            >
              {collapsed ? (
                <ChevronRight className="w-4 h-4" />
              ) : (
                <ChevronLeft className="w-4 h-4" />
              )}
            </button>
          )}
        </div>

        {/* Navigation Links (adapted to active permissions; server remains source of truth) */}
        <nav aria-label="Menu principal" className="flex-1 overflow-y-auto py-3 px-2.5 space-y-0.5">
          {visibleItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.id}
                to={item.to}
                end={item.to === '/'}
                onClick={isMobile ? onCloseMobile : undefined}
                title={!showLabels ? `${item.label}${item.planned ? ' (Planejado)' : ''}` : undefined}
                className={({ isActive }) =>
                  `group flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-white ${
                    isActive
                      ? 'bg-[#24677D] text-white'
                      : item.planned
                        ? 'text-slate-300/70 hover:text-slate-100 hover:bg-white/5'
                        : 'text-slate-200 hover:text-white hover:bg-white/10'
                  }`
                }
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  {showLabels && <span className="truncate whitespace-nowrap">{item.label}</span>}
                </span>
                {showLabels && item.planned && (
                  <span className="text-[10px] text-slate-400 shrink-0 whitespace-nowrap">
                    Planejado
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>

        {/* Bottom Demo Reminder */}
        {showLabels && (
          <div className="px-4 py-3 border-t border-white/10 text-[11px] text-slate-300/80 leading-snug shrink-0">
            Versão demonstrativa. Ocultação de menu não substitui autorização no servidor.
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 transition-[width] duration-200 border-r border-slate-200 ${
          collapsed ? 'w-[68px]' : 'w-[252px]'
        }`}
      >
        <div className="sticky top-0 h-screen">{renderNavContent(false)}</div>
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#142D40]/50"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative w-72 max-w-[85vw] h-full shadow-xl z-10">
            {renderNavContent(true)}
          </aside>
        </div>
      )}
    </>
  );
}
