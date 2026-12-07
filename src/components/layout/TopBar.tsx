import React, { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Building2,
  ChevronDown,
  LogOut,
  Menu,
  Settings,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { BRAND_CONFIG } from '@/shared/brand';
import { ROLE_CATALOG } from '@/shared/rbacCatalog';
import { APP_VERSION_LABEL } from '@/shared/version';
import { useSession } from '@/src/app/SessionContext';
import { useToast } from '@/src/app/ToastContext';
import { useClinicData } from '@/src/hooks/useClinicData';
import { isBackendPersistenceMode } from '@/src/lib/persistenceMode';

interface TopBarProps {
  onOpenMobileMenu: () => void;
}

export function TopBar({ onOpenMobileMenu }: TopBarProps) {
  const { snapshot } = useClinicData();
  const {
    authMode,
    authenticatedUser,
    activeProfessional,
    activeOrganizationId,
    activeOrganizationName,
    authorizedOrganizations,
    activeRoleCode,
    switchDemoProfessional,
    switchOrganization,
    endDemoSession,
  } = useSession();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const backendMode = isBackendPersistenceMode();

  const [menuOpen, setMenuOpen] = useState(false);
  const [orgMenuOpen, setOrgMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const orgMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
      if (orgMenuRef.current && !orgMenuRef.current.contains(e.target as Node)) {
        setOrgMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const clinicName = snapshot?.clinic.tradeName || snapshot?.clinic.name || 'Clínica Demo';
  const roleLabel = ROLE_CATALOG[activeRoleCode]?.label ?? activeRoleCode;

  const handleSwitchProfessional = async (profId: string) => {
    const res = await switchDemoProfessional(profId);
    setMenuOpen(false);
    if (res.ok) {
      showToast({
        variant: 'info',
        title: 'Profissional demonstrativo alterado',
        description: 'Os novos registros serão associados ao profissional selecionado.',
      });
    } else if (res.error) {
      showToast({ variant: 'error', title: 'Erro ao trocar profissional', description: res.error });
    }
  };

  const handleSwitchOrganization = async (orgId: string, orgName: string) => {
    setOrgMenuOpen(false);
    if (orgId === activeOrganizationId) return;
    const res = await switchOrganization(orgId);
    if (res.ok) {
      showToast({
        variant: 'info',
        title: 'Contexto organizacional alterado',
        description: `Organização ativa: ${orgName}. Caches da visualização anterior foram renovados.`,
      });
      navigate('/');
    } else {
      showToast({
        variant: 'error',
        title: 'Troca de organização bloqueada',
        description: res.error ?? 'Organização não autorizada.',
      });
    }
  };

  const handleSignOut = async () => {
    setMenuOpen(false);
    await endDemoSession();
    navigate('/acesso', { replace: true });
  };

  const displayName =
    authMode === 'authenticated_session'
      ? authenticatedUser?.name ?? 'Usuário Autenticado'
      : activeProfessional?.name ?? 'Profissional Demo';

  return (
    <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
      {/* Main Bar */}
      <div className="h-16 px-4 sm:px-6 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Abrir menu de navegação"
            className="lg:hidden p-2 -ml-2 rounded-lg text-[#172B3A] hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-[#24677D]"
          >
            <Menu className="w-5 h-5" />
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-sm sm:text-base font-semibold text-[#142D40] truncate">
                {clinicName}
              </span>
              <span className="hidden sm:inline text-slate-300" aria-hidden="true">
                ·
              </span>
              <span className="hidden sm:inline text-xs font-medium text-[#24677D] whitespace-nowrap">
                {backendMode ? 'Modo Backend (Validação)' : 'Ambiente Demonstrativo'}
              </span>
            </div>

            {/* Authorized Organization Selector */}
            <div className="relative inline-block" ref={orgMenuRef}>
              {authorizedOrganizations.length > 1 ? (
                <>
                  <button
                    type="button"
                    onClick={() => setOrgMenuOpen((prev) => !prev)}
                    aria-expanded={orgMenuOpen}
                    aria-haspopup="listbox"
                    className="flex items-center gap-1 text-[11px] text-[#64748B] hover:text-[#142D40] transition-colors cursor-pointer"
                  >
                    <Building2 className="w-3 h-3 shrink-0" />
                    <span className="truncate max-w-[240px]">{activeOrganizationName}</span>
                    <ChevronDown className="w-3 h-3 shrink-0" />
                  </button>
                  {orgMenuOpen && (
                    <div
                      role="listbox"
                      aria-label="Organizações autorizadas"
                      className="absolute left-0 mt-1.5 w-72 bg-white rounded-xl border border-slate-200 shadow-lg py-1.5 z-40"
                    >
                      <p className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wide text-[#64748B]">
                        Organizações autorizadas
                      </p>
                      {authorizedOrganizations.map((org) => {
                        const isSelected = org.organizationId === activeOrganizationId;
                        return (
                          <button
                            key={org.id}
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            onClick={() =>
                              handleSwitchOrganization(org.organizationId, org.organizationName)
                            }
                            className={`w-full text-left px-3 py-2 text-xs hover:bg-slate-50 flex items-center justify-between gap-2 cursor-pointer ${
                              isSelected
                                ? 'bg-[#24677D]/5 text-[#24677D] font-semibold'
                                : 'text-[#172B3A]'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="truncate">{org.organizationName}</div>
                              <div className="text-[10px] text-[#64748B]">
                                Papel: {ROLE_CATALOG[org.roleCode]?.label ?? org.roleCode}
                              </div>
                            </div>
                            {isSelected && <UserCheck className="w-3.5 h-3.5 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              ) : (
                <p className="text-[11px] text-[#64748B] truncate hidden sm:block">
                  {activeOrganizationName}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Profile & Session Menu */}
        <div className="relative shrink-0" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            className="flex items-center gap-2.5 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 transition-colors focus-visible:outline-2 focus-visible:outline-[#24677D] cursor-pointer"
          >
            <div className="w-7 h-7 rounded-md bg-[#142D40] text-white flex items-center justify-center text-xs font-semibold shrink-0">
              {displayName
                .replace(/^(Dr\.|Dra\.)\s*/i, '')
                .slice(0, 2)
                .toUpperCase() || BRAND_CONFIG.monogram}
            </div>
            <div className="hidden md:block text-left min-w-0 max-w-[210px]">
              <div className="text-xs font-semibold text-[#172B3A] truncate">{displayName}</div>
              <div className="text-[11px] text-[#64748B] truncate">{roleLabel}</div>
            </div>
            <ChevronDown className="w-4 h-4 text-[#64748B] shrink-0" />
          </button>

          {menuOpen && (
            <div
              role="menu"
              className="absolute right-0 mt-2 w-72 bg-white rounded-xl border border-slate-200 shadow-lg py-2 z-40"
            >
              <div className="px-4 py-2.5 border-b border-slate-100">
                <p className="text-xs font-semibold text-[#172B3A]">{displayName}</p>
                <p className="text-[11px] text-[#64748B] mt-0.5">
                  Papel ativo: <span className="font-medium text-[#142D40]">{roleLabel}</span>
                </p>
                {activeProfessional && (
                  <p className="text-[11px] text-[#64748B] mt-0.5">
                    {activeProfessional.specialty} · {activeProfessional.council}{' '}
                    {activeProfessional.registrationNumber}
                  </p>
                )}
              </div>

              {!backendMode && snapshot && snapshot.professionals.length > 1 && (
                <div className="py-1.5 border-b border-slate-100">
                  <p className="px-4 py-1 text-[11px] font-medium text-[#64748B]">
                    Alternar profissional demonstrativo
                  </p>
                  {snapshot.professionals.map((prof) => {
                    const isSelected = prof.id === activeProfessional?.id;
                    return (
                      <button
                        key={prof.id}
                        type="button"
                        role="menuitem"
                        onClick={() => handleSwitchProfessional(prof.id)}
                        className={`w-full text-left px-4 py-2 text-xs flex items-center justify-between gap-2 hover:bg-slate-50 cursor-pointer ${
                          isSelected
                            ? 'text-[#24677D] font-semibold bg-[#24677D]/5'
                            : 'text-[#172B3A]'
                        }`}
                      >
                        <span className="truncate">
                          {prof.name} ({prof.category})
                        </span>
                        {isSelected && <UserCheck className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="py-1">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    navigate('/seguranca');
                  }}
                  className="w-full text-left px-4 py-2 text-xs text-[#172B3A] hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-[#24677D]" />
                  <span>Segurança, sessões e permissões</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    navigate('/configuracoes');
                  }}
                  className="w-full text-left px-4 py-2 text-xs text-[#172B3A] hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                >
                  <Settings className="w-3.5 h-3.5 text-[#64748B]" />
                  <span>Perfil e configurações</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={handleSignOut}
                  className="w-full text-left px-4 py-2 text-xs text-red-700 hover:bg-red-50 flex items-center gap-2 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>
                    {backendMode ? 'Encerrar sessão autenticada' : 'Encerrar sessão demonstrativa'}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Permanent Discreet Demo Notice */}
      <div className="bg-[#F4F7FA] border-t border-slate-200 px-4 sm:px-6 py-1.5 flex items-center justify-between gap-2 text-[11px] text-[#64748B]">
        <span className="flex items-center gap-1.5">
          <ShieldAlert className="w-3.5 h-3.5 text-[#24677D] shrink-0" />
          <span>Ambiente demonstrativo — utilize exclusivamente dados fictícios.</span>
        </span>
        <span className="hidden md:inline font-mono text-[11px] text-[#64748B]">
          {backendMode
            ? `${BRAND_CONFIG.productName} · Backend API (cookie HttpOnly) · ${APP_VERSION_LABEL}`
            : `${BRAND_CONFIG.productName} · Persistência local (LocalStorage) · ${APP_VERSION_LABEL}`}
        </span>
      </div>
    </header>
  );
}
