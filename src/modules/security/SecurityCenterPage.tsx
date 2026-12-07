import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  CheckCircle2,
  KeyRound,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Users,
} from 'lucide-react';
import type { PermissionCode, RoleCode } from '@/shared/authContracts';
import {
  ALL_CONFIGURABLE_ROLE_PROFILES,
  AUTHORIZATION_ENVIRONMENT_NOTICES,
  GRANULAR_MODULE_OPERATION_MATRIX,
  PERMISSION_CATALOG,
  RBAC_OPERATION_CATEGORIES,
  RBAC_OPERATION_LABELS,
  ROLE_CATALOG,
  evaluateModuleOperationMatrix,
  resolveEffectivePermissions,
  resolvePermissionsForConfigurableProfile,
} from '@/shared/rbacCatalog';
import { APP_VERSION_LABEL } from '@/shared/version';
import { useSession } from '@/src/app/SessionContext';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { isBackendPersistenceMode } from '@/src/lib/persistenceMode';

type SecurityTab = 'sessoes' | 'permissoes' | 'mfa' | 'auditoria';

const ALL_ROLES = Object.values(ROLE_CATALOG);

export function SecurityCenterPage() {
  const { tab } = useParams<{ tab?: string }>();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const backendMode = isBackendPersistenceMode();

  const {
    authMode,
    authenticatedUser,
    activeOrganizationName,
    activeRoleCode,
    hasClinicalCareLink,
    effectivePermissions,
    sessions,
    securityEvents,
    customRoles,
    mfaStatus,
    switchDemoRole,
    revokeSession,
    revokeOtherSessions,
    changePassword,
    createCustomRole,
    refreshSecurityData,
  } = useSession();

  const activeTab: SecurityTab =
    tab === 'permissoes' || tab === 'mfa' || tab === 'auditoria' ? tab : 'sessoes';

  const [currentPwd, setCurrentPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [pwdSaving, setPwdSaving] = useState(false);

  const [roleName, setRoleName] = useState('');
  const [roleDesc, setRoleDesc] = useState('');
  const [baseRole, setBaseRole] = useState<RoleCode>('receptionist');
  const [selectedPerms, setSelectedPerms] = useState<PermissionCode[]>([
    'patients.view',
    'agenda.view',
  ]);
  const [roleError, setRoleError] = useState<string | null>(null);
  const [auditFilter, setAuditFilter] = useState<string>('all');

  useEffect(() => {
    if (backendMode) {
      void refreshSecurityData();
    }
  }, [backendMode, refreshSecurityData]);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdSaving(true);
    const res = await changePassword(currentPwd, newPwd);
    setPwdSaving(false);
    if (res.ok) {
      setCurrentPwd('');
      setNewPwd('');
      showToast({
        variant: 'success',
        title: 'Senha atualizada',
        description: backendMode
          ? 'Sessão atual rotacionada e demais sessões encerradas.'
          : 'Fluxo demonstrativo concluído (nenhuma credencial real alterada).',
      });
    } else {
      showToast({
        variant: 'error',
        title: 'Não foi possível alterar a senha',
        description: res.error ?? 'Verifique os requisitos da política de senha.',
      });
    }
  };

  const handleRevokeSession = async (sessionId: string, isCurrent: boolean) => {
    const res = await revokeSession(sessionId);
    if (res.ok) {
      showToast({
        variant: 'info',
        title: isCurrent ? 'Sessão atual encerrada' : 'Sessão revogada',
      });
      if (isCurrent) {
        navigate('/acesso', { replace: true });
      }
    } else {
      showToast({
        variant: 'error',
        title: 'Falha ao revogar sessão',
        description: res.error,
      });
    }
  };

  const handleRevokeOthers = async () => {
    const res = await revokeOtherSessions();
    if (res.ok) {
      showToast({
        variant: 'success',
        title: 'Outras sessões encerradas',
        description: `${res.revokedCount ?? 0} sessão(ões) revogada(s).`,
      });
    } else {
      showToast({
        variant: 'error',
        title: 'Erro ao revogar sessões',
        description: res.error,
      });
    }
  };

  const toggleCustomPerm = (code: PermissionCode) => {
    setSelectedPerms((prev) =>
      prev.includes(code) ? prev.filter((p) => p !== code) : [...prev, code]
    );
  };

  const handleCreateCustomRole = async (e: React.FormEvent) => {
    e.preventDefault();
    setRoleError(null);
    if (!roleName.trim()) {
      setRoleError('Informe um nome para o perfil personalizado.');
      return;
    }
    const res = await createCustomRole({
      name: roleName.trim(),
      description: roleDesc.trim(),
      baseRoleCode: baseRole,
      permissions: selectedPerms,
    });
    if (!res.ok) {
      setRoleError(res.error ?? 'Falha ao criar perfil personalizado.');
      return;
    }
    setRoleName('');
    setRoleDesc('');
    showToast({
      variant: 'success',
      title: 'Perfil personalizado criado',
      description: `Perfil "${res.role?.name}" validado sem escalonamento de privilégios.`,
    });
  };

  const filteredEvents =
    auditFilter === 'all'
      ? securityEvents
      : securityEvents.filter((ev) => ev.category === auditFilter);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[#142D40] tracking-tight flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#24677D]" />
            Segurança, Sessões e Permissões
          </h1>
          <p className="text-xs text-[#64748B] mt-1">
            {activeOrganizationName} · {APP_VERSION_LABEL} ·{' '}
            {authMode === 'authenticated_session'
              ? 'Autenticação backend (cookie HttpOnly)'
              : 'Simulação demonstrativa local (sem segurança de produção)'}
          </p>
        </div>

        {backendMode && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void refreshSecurityData()}
            icon={<RefreshCw className="w-3.5 h-3.5" />}
          >
            Atualizar dados
          </Button>
        )}
      </div>

      {/* Honest Environment Banner */}
      <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-xs text-amber-950">
        <ShieldAlert className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" />
        <div>
          <p className="font-semibold">
            {backendMode
              ? 'Modo Backend em Validação Técnica — validação definitiva em PostgreSQL pendente'
              : 'Modo Demonstrativo Local (demo_local) — controles exibidos para validação de interface e fluxo'}
          </p>
          <p className="mt-0.5 text-amber-900">
            A ocultação de menus no frontend é apenas conveniência visual; a autorização efetiva
            ocorre exclusivamente no servidor (`requirePermission` + escopo de organização + RLS).
            Esta versão não possui homologação LGPD/SBIS para uso clínico real.
          </p>
        </div>
      </div>

      {/* Demo Role Simulator (ONLY in demo_local) */}
      {!backendMode && (
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <div>
              <h2 className="text-xs font-semibold text-[#142D40] uppercase tracking-wide">
                Simulador de Papel Organizacional (apenas demo_local)
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Alterne entre os 9 papéis canônicos para observar a adaptação do menu lateral e a
                regra de acesso clínico restrito.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Papel demonstrativo ativo"
                value={activeRoleCode}
                onChange={(e) => switchDemoRole(e.target.value as RoleCode)}
                className="h-9 px-3 text-xs rounded-lg border border-slate-200 bg-white text-[#172B3A]"
              >
                {ALL_ROLES.map((role) => (
                  <option key={role.code} value={role.code}>
                    {role.label}
                  </option>
                ))}
              </select>
              {activeRoleCode !== 'platform_tech_admin' &&
                activeRoleCode !== 'health_professional' && (
                  <label className="inline-flex items-center gap-1.5 text-xs text-[#172B3A] bg-slate-50 px-2.5 py-1.5 rounded-lg border border-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={hasClinicalCareLink}
                      onChange={(e) => switchDemoRole(activeRoleCode, e.target.checked)}
                    />
                    <span>Vínculo assistencial explícito</span>
                  </label>
                )}
            </div>
          </div>
          <div className="mt-2.5 text-[11px] text-[#64748B]">
            Permissões efetivas atuais:{' '}
            <span className="font-mono font-semibold text-[#142D40]">
              {effectivePermissions.length}
            </span>{' '}
            de {PERMISSION_CATALOG.length}
            {activeRoleCode === 'platform_tech_admin' && (
              <span className="ml-2 text-amber-800 font-medium">
                (Suporte técnico da plataforma não possui acesso clínico automático.)
              </span>
            )}
          </div>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="border-b border-slate-200 flex flex-wrap gap-1">
        {(
          [
            { id: 'sessoes', label: 'Sessões e Senha', icon: Lock },
            { id: 'permissoes', label: 'Papéis e Permissões', icon: Users },
            { id: 'mfa', label: 'MFA e Recuperação', icon: Smartphone },
            { id: 'auditoria', label: 'Trilha de Auditoria', icon: ShieldCheck },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const isCurrent = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => navigate(t.id === 'sessoes' ? '/seguranca' : `/seguranca/${t.id}`)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                isCurrent
                  ? 'border-[#24677D] text-[#142D40]'
                  : 'border-transparent text-[#64748B] hover:text-[#172B3A]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: SESSIONS & PASSWORD */}
      {activeTab === 'sessoes' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[#142D40]">Sessões Ativas e Revogáveis</h2>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Conta: {authenticatedUser?.emailNormalized ?? 'demo@clinica.example.com'} ·
                  Expiração por inatividade (30 min) e absoluta (12h).
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={handleRevokeOthers}
                icon={<LogOut className="w-3.5 h-3.5" />}
              >
                Encerrar outras sessões
              </Button>
            </div>

            <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
              {sessions.length === 0 ? (
                <div className="p-4 text-xs text-[#64748B]">Nenhuma sessão listada no momento.</div>
              ) : (
                sessions.map((s) => (
                  <div
                    key={s.id}
                    className="p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-[#172B3A]">
                          {s.isCurrent ? 'Sessão atual' : 'Sessão secundária'}
                        </span>
                        {s.revokedAt ? (
                          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-red-50 text-red-700 border border-red-200">
                            Revogada
                          </span>
                        ) : (
                          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                            Ativa
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#64748B]">
                        Organização: {s.activeOrganizationName ?? s.activeOrganizationId}
                      </p>
                      <p className="text-[11px] text-[#64748B]">
                        Dispositivo/IP:{' '}
                        {s.userAgent || s.ipAddress
                          ? `${s.userAgent ?? 'Agente não informado'} · ${s.ipAddress ?? 'IP não informado'}`
                          : 'Não informado (nunca fabricado pelo sistema)'}
                      </p>
                      <p className="text-[11px] font-mono text-[#64748B]">
                        Última atividade: {new Date(s.lastActivityAt).toLocaleString('pt-BR')} ·
                        Expira em: {new Date(s.idleExpiresAt).toLocaleTimeString('pt-BR')}
                      </p>
                    </div>

                    {!s.revokedAt && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void handleRevokeSession(s.id, s.isCurrent)}
                      >
                        {s.isCurrent ? 'Encerrar atual' : 'Revogar'}
                      </Button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Change Password Card */}
          <form
            onSubmit={handleChangePassword}
            className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 h-fit"
          >
            <div>
              <h2 className="text-sm font-semibold text-[#142D40] flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#24677D]" />
                Alterar Senha
              </h2>
              <p className="text-xs text-[#64748B] mt-1">
                A alteração rotaciona a sessão atual e revoga todas as demais sessões ativas.
              </p>
            </div>
            <div>
              <label
                htmlFor="sec-current-pwd"
                className="block text-xs font-semibold text-[#172B3A] mb-1"
              >
                Senha atual
              </label>
              <input
                id="sec-current-pwd"
                type="password"
                value={currentPwd}
                onChange={(e) => setCurrentPwd(e.target.value)}
                className="w-full h-9 px-3 text-xs rounded-lg border border-slate-200"
              />
            </div>
            <div>
              <label
                htmlFor="sec-new-pwd"
                className="block text-xs font-semibold text-[#172B3A] mb-1"
              >
                Nova senha (mín. 10 caracteres, letras e números)
              </label>
              <input
                id="sec-new-pwd"
                type="password"
                value={newPwd}
                onChange={(e) => setNewPwd(e.target.value)}
                className="w-full h-9 px-3 text-xs rounded-lg border border-slate-200"
              />
            </div>
            <Button type="submit" variant="primary" className="w-full" disabled={pwdSaving}>
              {pwdSaving ? 'Atualizando...' : 'Atualizar senha'}
            </Button>
          </form>
        </div>
      )}

      {/* TAB 2: ROLES & PERMISSIONS MATRIX */}
      {activeTab === 'permissoes' && (
        <div className="space-y-6">
          {/* Configurable Operational Role Profiles (I013) */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-[#142D40]">
                Perfis Configuráveis por Função Operacional
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Proprietário, Administrador, Profissional de Saúde, Recepcionista, Auxiliar e
                Operador Financeiro — com separação estrita entre domínios clínico, administrativo,
                comercial e financeiro.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {ALL_CONFIGURABLE_ROLE_PROFILES.map((profile) => {
                const resolved = resolvePermissionsForConfigurableProfile({
                  profileCode: profile.code,
                });
                return (
                  <div
                    key={profile.code}
                    className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/60 flex flex-col justify-between gap-2.5"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#142D40]">
                          {profile.label}
                        </span>
                        <span className="text-[10px] font-mono text-[#24677D] bg-[#24677D]/10 px-1.5 py-0.5 rounded">
                          {resolved.length} perms
                        </span>
                      </div>
                      <p className="text-[11px] text-[#64748B] mt-1 leading-relaxed">
                        {profile.description}
                      </p>
                      <p className="text-[10px] text-amber-800 mt-1.5">
                        {profile.restrictionsSummary}
                      </p>
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setRoleName(`${profile.label} (Customizado)`);
                        setRoleDesc(profile.description);
                        setBaseRole(profile.baseRoleCode);
                        setSelectedPerms(resolved);
                        setRoleError(null);
                      }}
                    >
                      Carregar no construtor
                    </Button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Granular Module x Operation Matrix for Active Role */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-[#142D40]">
                Matriz Granular Módulo × Operação (Vínculo Ativo)
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                {backendMode
                  ? AUTHORIZATION_ENVIRONMENT_NOTICES.backendServerEnforced
                  : AUTHORIZATION_ENVIRONMENT_NOTICES.demoLocalSimulated}
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[#64748B]">
                    <th className="py-2.5 px-3 font-semibold">Módulo</th>
                    <th className="py-2.5 px-3 font-semibold">Domínio</th>
                    {RBAC_OPERATION_CATEGORIES.map((op) => (
                      <th key={op} className="py-2.5 px-2 font-semibold text-center whitespace-nowrap">
                        {RBAC_OPERATION_LABELS[op]}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(() => {
                    const activeMatrix = evaluateModuleOperationMatrix(effectivePermissions);
                    return GRANULAR_MODULE_OPERATION_MATRIX.map((mod) => (
                      <tr key={mod.moduleCode} className="hover:bg-slate-50/70">
                        <td className="py-2 px-3 font-medium text-[#142D40] whitespace-nowrap">
                          {mod.moduleLabel}
                        </td>
                        <td className="py-2 px-3 text-[11px] text-[#64748B] capitalize">
                          {mod.domain}
                        </td>
                        {RBAC_OPERATION_CATEGORIES.map((op) => {
                          const supported = Boolean(mod.operations[op]?.length);
                          const granted = activeMatrix[mod.moduleCode][op];
                          return (
                            <td key={op} className="py-2 px-2 text-center">
                              {!supported ? (
                                <span className="text-[10px] text-slate-300">n/a</span>
                              ) : granted ? (
                                <CheckCircle2
                                  className="w-4 h-4 text-emerald-600 mx-auto"
                                  aria-label="Autorizado"
                                />
                              ) : (
                                <span className="text-slate-300" aria-label="Negado">
                                  —
                                </span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ));
                  })()}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-[#142D40]">
                Matriz Oficial de Permissões Granulares (Deny-by-Default)
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                {ALL_ROLES.length} papéis canônicos × {PERMISSION_CATALOG.length} permissões.
                Administrador organizacional não herda acesso clínico sem vínculo assistencial
                explícito; suporte técnico da plataforma nunca acessa prontuário.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[#64748B]">
                    <th className="py-2.5 px-3 font-semibold">Módulo</th>
                    <th className="py-2.5 px-3 font-semibold">Permissão / Operação</th>
                    <th className="py-2.5 px-3 font-semibold">Escopo</th>
                    {ALL_ROLES.map((r) => (
                      <th
                        key={r.code}
                        className={`py-2.5 px-2 font-semibold text-center whitespace-nowrap ${
                          r.code === activeRoleCode ? 'bg-[#24677D]/10 text-[#142D40]' : ''
                        }`}
                      >
                        {r.label.split(' ')[0]}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {PERMISSION_CATALOG.map((perm) => (
                    <tr key={perm.code} className="hover:bg-slate-50/70">
                      <td className="py-2 px-3 font-medium text-[#142D40] whitespace-nowrap">
                        {perm.module}
                      </td>
                      <td className="py-2 px-3">
                        <div className="font-medium text-[#172B3A]">{perm.operation}</div>
                        <div className="text-[10px] font-mono text-[#64748B]">{perm.code}</div>
                        {perm.restrictions && (
                          <div className="text-[10px] text-amber-800">{perm.restrictions}</div>
                        )}
                      </td>
                      <td className="py-2 px-3 text-[11px] text-[#64748B] whitespace-nowrap">
                        {perm.scope}
                      </td>
                      {ALL_ROLES.map((r) => {
                        const granted = resolveEffectivePermissions({
                          roleCode: r.code,
                          hasClinicalCareLink: r.code === 'health_professional',
                        }).includes(perm.code);
                        return (
                          <td
                            key={r.code}
                            className={`py-2 px-2 text-center ${
                              r.code === activeRoleCode ? 'bg-[#24677D]/5' : ''
                            }`}
                          >
                            {granted ? (
                              <CheckCircle2
                                className="w-4 h-4 text-emerald-600 mx-auto"
                                aria-label="Permitido"
                              />
                            ) : (
                              <span className="text-slate-300" aria-label="Negado">
                                —
                              </span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Custom Role Builder with Anti-Escalation */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-[#142D40] flex items-center gap-2">
                <Plus className="w-4 h-4 text-[#24677D]" />
                Criar Perfil Personalizado (Validação Anti-Escalonamento)
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Nenhum usuário pode conceder permissões que não possui no vínculo ativo.
              </p>
            </div>

            {roleError && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                {roleError}
              </div>
            )}

            <form onSubmit={handleCreateCustomRole} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#172B3A] mb-1">
                    Nome do perfil
                  </label>
                  <input
                    type="text"
                    value={roleName}
                    onChange={(e) => setRoleName(e.target.value)}
                    placeholder="Ex.: Recepção Sênior"
                    className="w-full h-9 px-3 text-xs rounded-lg border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#172B3A] mb-1">
                    Papel base
                  </label>
                  <select
                    value={baseRole}
                    onChange={(e) => setBaseRole(e.target.value as RoleCode)}
                    className="w-full h-9 px-3 text-xs rounded-lg border border-slate-200 bg-white"
                  >
                    {ALL_ROLES.filter((r) => r.code !== 'platform_tech_admin').map((r) => (
                      <option key={r.code} value={r.code}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#172B3A] mb-1">
                    Descrição
                  </label>
                  <input
                    type="text"
                    value={roleDesc}
                    onChange={(e) => setRoleDesc(e.target.value)}
                    placeholder="Escopo operacional resumido"
                    className="w-full h-9 px-3 text-xs rounded-lg border border-slate-200"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-56 overflow-y-auto p-3 rounded-lg border border-slate-200 bg-slate-50/50">
                {PERMISSION_CATALOG.map((perm) => {
                  const checked = selectedPerms.includes(perm.code);
                  const actorHas = effectivePermissions.includes(perm.code);
                  return (
                    <label
                      key={perm.code}
                      className="flex items-start gap-2 text-xs text-[#172B3A] cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleCustomPerm(perm.code)}
                        className="mt-0.5"
                      />
                      <span>
                        <span className="font-medium">{perm.operation}</span>
                        {!actorHas && (
                          <span className="ml-1 text-[10px] text-amber-700">(excede papel)</span>
                        )}
                      </span>
                    </label>
                  );
                })}
              </div>

              <Button type="submit" variant="primary" size="sm">
                Salvar perfil personalizado
              </Button>
            </form>

            {customRoles.length > 0 && (
              <div className="pt-3 border-t border-slate-100 space-y-2">
                <p className="text-xs font-semibold text-[#142D40]">Perfis criados nesta sessão</p>
                {customRoles.map((cr) => (
                  <div
                    key={cr.id}
                    className="p-3 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-[#172B3A]">{cr.name}</span>
                      <span className="text-[#64748B] ml-2">
                        ({cr.permissions.length} permissões)
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-[#64748B]">{cr.baseRoleCode}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: MFA & RECOVERY PREPARATION */}
      {activeTab === 'mfa' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h2 className="text-sm font-semibold text-[#142D40] flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-[#24677D]" />
              Autenticação Multifator (MFA / TOTP)
            </h2>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1">
              <p>
                <span className="font-semibold text-[#172B3A]">Status atual:</span>{' '}
                <span className="font-mono">{mfaStatus.status}</span>
              </p>
              <p>
                <span className="font-semibold text-[#172B3A]">Método alvo:</span> Aplicativo
                autenticador TOTP (RFC 6238) + códigos de recuperação de uso único
              </p>
              <p>
                <span className="font-semibold text-[#172B3A]">Tabelas SQL preparadas:</span>{' '}
                <code>mfa_enrollments</code> e <code>mfa_recovery_codes</code> (Migration 009)
              </p>
            </div>
            <p className="text-xs text-[#64748B] leading-relaxed">{mfaStatus.implementationNote}</p>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h2 className="text-sm font-semibold text-[#142D40] flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#24677D]" />
              Política de Recuperação de Senha
            </h2>
            <ul className="text-xs text-[#64748B] space-y-2 list-disc pl-4">
              <li>Resposta genérica ao solicitar recuperação (previne enumeração de contas).</li>
              <li>Token opaco aleatório armazenado apenas como hash SHA-256, de uso único e TTL de 30 minutos.</li>
              <li>A confirmação invalida o token e revoga automaticamente todas as sessões anteriores do usuário.</li>
              <li>
                Adaptador de e-mail transacional não está contratado neste pacote (restrição R$ 0,00);
                fluxo disponível na tela de acesso (`/acesso`).
              </li>
            </ul>
          </div>
        </div>
      )}

      {/* TAB 4: SECURITY AUDIT TRAIL */}
      {activeTab === 'auditoria' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[#142D40]">
                Trilha de Auditoria de Segurança (Append-Only)
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Registra autenticação, sessões, trocas de organização, negações de acesso e acessos
                clínicos sem armazenar senhas, tokens ou corpo completo de prontuário.
              </p>
            </div>
            <select
              aria-label="Filtrar eventos por categoria"
              value={auditFilter}
              onChange={(e) => setAuditFilter(e.target.value)}
              className="h-8 px-2.5 text-xs rounded-lg border border-slate-200 bg-white text-[#172B3A]"
            >
              <option value="all">Todas as categorias</option>
              <option value="authentication">Autenticação</option>
              <option value="session">Sessões</option>
              <option value="authorization">Autorização</option>
              <option value="tenancy">Multi-tenancy</option>
              <option value="clinical">Acesso Clínico</option>
              <option value="administration">Administração</option>
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[#64748B]">
                  <th className="py-2.5 px-3 font-semibold">Data/Hora</th>
                  <th className="py-2.5 px-3 font-semibold">Categoria</th>
                  <th className="py-2.5 px-3 font-semibold">Operação</th>
                  <th className="py-2.5 px-3 font-semibold">Resultado</th>
                  <th className="py-2.5 px-3 font-semibold">Origem / Motivo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredEvents.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 px-3 text-center text-[#64748B]">
                      Nenhum evento registrado nesta sessão/organização.
                    </td>
                  </tr>
                ) : (
                  filteredEvents.map((ev) => (
                    <tr key={ev.id} className="hover:bg-slate-50/60">
                      <td className="py-2 px-3 font-mono text-[11px] whitespace-nowrap">
                        {new Date(ev.occurredAt).toLocaleString('pt-BR')}
                      </td>
                      <td className="py-2 px-3 font-medium text-[#142D40]">{ev.category}</td>
                      <td className="py-2 px-3 font-mono text-[11px]">{ev.operation}</td>
                      <td className="py-2 px-3">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[10px] font-semibold ${
                            ev.outcome === 'allowed'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-red-50 text-red-700 border border-red-200'
                          }`}
                        >
                          {ev.outcome === 'allowed' ? 'Permitido' : 'Negado'}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-[11px] text-[#64748B]">
                        {ev.source}
                        {ev.reasonCode ? ` · ${ev.reasonCode}` : ''}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
