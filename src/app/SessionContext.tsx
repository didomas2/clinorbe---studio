import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type {
  AuthMePayload,
  CustomRoleDefinition,
  MfaStatusPayload,
  OrganizationMembershipPublic,
  PasswordResetRequestResult,
  PermissionCode,
  RoleCode,
  SecurityAuditEvent,
  SessionSummary,
  UserIdentityPublic,
} from '@/shared/authContracts';
import {
  AUTHORIZATION_ENVIRONMENT_NOTICES,
  resolveEffectivePermissions,
  validatePrivilegeGrant,
} from '@/shared/rbacCatalog';
import { useClinicData } from '@/src/hooks/useClinicData';
import { isBackendPersistenceMode } from '@/src/lib/persistenceMode';
import { generateUuid } from '@/src/lib/uuid';
import { sessionRepository } from '@/src/repositories/persistenceAdapter';
import { backendAuthClient } from '@/src/services/backendAuthClient';
import { DemoSession, EntityId, Professional } from '@/src/types/models';

export const DEMO_AUTH_DISCLAIMER =
  'Autenticação simulada. Este ambiente não possui segurança de produção.';

const DEMO_SECONDARY_ORG_ID = '00000000-0000-4000-8000-000000000202';

interface DemoSimulatedResetState {
  token: string;
  email: string;
  expiresAt: string;
  used: boolean;
}

interface SessionContextValue {
  session: DemoSession | null;
  sessionReady: boolean;
  authMode: 'demo_simulated' | 'authenticated_session';
  authenticatedUser: UserIdentityPublic | null;
  activeProfessional: Professional | null;
  activeOrganizationId: string;
  activeOrganizationName: string;
  authorizedOrganizations: OrganizationMembershipPublic[];
  activeMembership: OrganizationMembershipPublic | null;
  activeRoleCode: RoleCode;
  hasClinicalCareLink: boolean;
  effectivePermissions: PermissionCode[];
  sessions: SessionSummary[];
  securityEvents: SecurityAuditEvent[];
  customRoles: CustomRoleDefinition[];
  mfaStatus: MfaStatusPayload;
  hasPermission: (permission: PermissionCode) => boolean;
  startDemoSession: (professionalId?: EntityId) => Promise<{ ok: boolean; error?: string }>;
  loginWithCredentials: (
    email: string,
    password: string,
    turnstileToken?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  switchDemoProfessional: (professionalId: EntityId) => Promise<{ ok: boolean; error?: string }>;
  switchOrganization: (organizationId: string) => Promise<{ ok: boolean; error?: string }>;
  switchDemoRole: (roleCode: RoleCode, hasClinicalCareLink?: boolean) => void;
  revokeSession: (sessionId: string) => Promise<{ ok: boolean; error?: string }>;
  revokeOtherSessions: () => Promise<{ ok: boolean; revokedCount?: number; error?: string }>;
  requestPasswordReset: (
    email: string,
    turnstileToken?: string
  ) => Promise<{ ok: boolean; result?: PasswordResetRequestResult; demoTokenPreview?: string; error?: string }>;
  confirmPasswordReset: (
    token: string,
    newPassword: string,
    turnstileToken?: string
  ) => Promise<{ ok: boolean; revokedSessionsCount?: number; error?: string }>;
  changePassword: (
    currentPassword: string,
    newPassword: string
  ) => Promise<{ ok: boolean; error?: string }>;
  createCustomRole: (input: {
    name: string;
    description: string;
    baseRoleCode: RoleCode;
    permissions: PermissionCode[];
  }) => Promise<{ ok: boolean; role?: CustomRoleDefinition; error?: string }>;
  refreshSecurityData: () => Promise<void>;
  recordUnauthorizedAccess: (input: { path: string; requiredPermission: string }) => void;
  authorizationEnvironmentNotice: string;
  endDemoSession: () => Promise<void>;
}

const SessionContext = createContext<SessionContextValue | undefined>(undefined);

const DEFAULT_MFA_STATUS: MfaStatusPayload = {
  enabled: false,
  method: null,
  status: 'not_enrolled',
  recoveryCodesRemaining: 0,
  implementationNote:
    'Contrato preparado para TOTP (RFC 6238) com códigos de recuperação de uso único. Sem códigos fixos simulados; ativação real pendente de homologação em ambiente PostgreSQL/KMS.',
};

export function SessionProvider({
  children,
  initialDemoRoleCode = 'health_professional',
  initialDemoClinicalLink = true,
}: {
  children: React.ReactNode;
  initialDemoRoleCode?: RoleCode;
  initialDemoClinicalLink?: boolean;
}) {
  const { snapshot, refresh: refreshClinicData } = useClinicData();
  const backendMode = isBackendPersistenceMode();

  const [session, setSession] = useState<DemoSession | null>(null);
  const [sessionReady, setSessionReady] = useState<boolean>(false);
  const [backendAuth, setBackendAuth] = useState<AuthMePayload | null>(null);

  // Estado demonstrativo (usado apenas em demo_local; claramente rotulado como simulado)
  const [demoRoleCode, setDemoRoleCode] = useState<RoleCode>(initialDemoRoleCode);
  const [demoClinicalLink, setDemoClinicalLink] = useState<boolean>(initialDemoClinicalLink);
  const [demoSelectedOrgId, setDemoSelectedOrgId] = useState<string>('');
  const [demoSessions, setDemoSessions] = useState<SessionSummary[]>([]);
  const [demoSecurityEvents, setDemoSecurityEvents] = useState<SecurityAuditEvent[]>([]);
  const [demoCustomRoles, setDemoCustomRoles] = useState<CustomRoleDefinition[]>([]);
  const [demoResetState, setDemoResetState] = useState<DemoSimulatedResetState | null>(null);

  // Estado carregado da API em modo backend_dev/production
  const [backendSessions, setBackendSessions] = useState<SessionSummary[]>([]);
  const [backendSecurityEvents, setBackendSecurityEvents] = useState<SecurityAuditEvent[]>([]);
  const [mfaStatus, setMfaStatus] = useState<MfaStatusPayload>(DEFAULT_MFA_STATUS);

  const appendDemoAudit = useCallback(
    (input: {
      category: SecurityAuditEvent['category'];
      operation: string;
      resourceType: string;
      resourceId?: string;
      outcome: SecurityAuditEvent['outcome'];
      reasonCode?: string;
    }) => {
      const ev: SecurityAuditEvent = {
        id: generateUuid(),
        occurredAt: new Date().toISOString(),
        organizationId: demoSelectedOrgId || snapshot?.selectedOrganizationId,
        userId: session?.userId,
        category: input.category,
        operation: input.operation,
        resourceType: input.resourceType,
        resourceId: input.resourceId,
        outcome: input.outcome,
        correlationId: generateUuid(),
        source: 'demo_local_simulated',
        reasonCode: input.reasonCode,
      };
      setDemoSecurityEvents((prev) => [ev, ...prev].slice(0, 100));
    },
    [demoSelectedOrgId, session?.userId, snapshot?.selectedOrganizationId]
  );

  // Hidratação inicial conforme o modo de persistência
  useEffect(() => {
    let active = true;
    async function hydrate() {
      if (backendMode) {
        const res = await backendAuthClient.me(true);
        if (!active) return;
        if (res.ok && res.data?.authenticated) {
          setBackendAuth(res.data);
          setSession({
            id: res.data.session.id,
            organizationId: res.data.activeOrganizationId,
            clinicId: res.data.activeMembership.clinicScopeIds[0] ?? snapshot?.selectedClinicId ?? '',
            userId: res.data.user.id,
            professionalId: res.data.activeMembership.professionalId ?? res.data.user.id,
            startedAt: res.data.session.createdAt,
            active: true,
            disclaimer: 'Sessão autenticada via API REST com cookie HttpOnly.',
          });
        } else {
          setBackendAuth(null);
          setSession(null);
        }
        setSessionReady(true);
        return;
      }

      const res = await sessionRepository.getSession();
      if (!active) return;
      if (res.ok && res.data && res.data.active) {
        setSession(res.data);
        setDemoSelectedOrgId(res.data.organizationId);
      }
      setSessionReady(true);
    }
    void hydrate();
    return () => {
      active = false;
    };
  }, [backendMode, snapshot?.selectedClinicId]);

  // Sincroniza profissional demonstrativo em demo_local se os dados forem restaurados
  useEffect(() => {
    if (backendMode || !session || !snapshot || snapshot.professionals.length === 0) return;
    const exists = snapshot.professionals.some((p) => p.id === session.professionalId);
    if (!exists) {
      const fallbackProf = snapshot.professionals[0];
      const synced: DemoSession = {
        ...session,
        organizationId: snapshot.selectedOrganizationId,
        clinicId: snapshot.selectedClinicId,
        professionalId: fallbackProf.id,
      };
      setSession(synced);
      setDemoSelectedOrgId(snapshot.selectedOrganizationId);
      void sessionRepository.saveSession(synced);
    } else if (!demoSelectedOrgId) {
      setDemoSelectedOrgId(snapshot.selectedOrganizationId);
    }
  }, [backendMode, session, snapshot, demoSelectedOrgId]);

  // Inicializa lista demonstrativa de sessões ativas quando entra no modo demo_local
  useEffect(() => {
    if (backendMode || !session) return;
    setDemoSessions((prev) => {
      if (prev.some((s) => s.id === session.id)) return prev;
      const now = new Date();
      const idleExp = new Date(now.getTime() + 30 * 60 * 1000).toISOString();
      const absExp = new Date(now.getTime() + 12 * 60 * 60 * 1000).toISOString();
      return [
        {
          id: session.id,
          activeOrganizationId: demoSelectedOrgId || session.organizationId,
          activeOrganizationName: snapshot?.organization.name ?? 'Organização Demo Principal',
          createdAt: session.startedAt,
          lastActivityAt: now.toISOString(),
          idleExpiresAt: idleExp,
          absoluteExpiresAt: absExp,
          isCurrent: true,
        },
        {
          id: generateUuid(),
          activeOrganizationId: demoSelectedOrgId || session.organizationId,
          activeOrganizationName: snapshot?.organization.name ?? 'Organização Demo Principal',
          createdAt: new Date(now.getTime() - 45 * 60 * 1000).toISOString(),
          lastActivityAt: new Date(now.getTime() - 12 * 60 * 1000).toISOString(),
          idleExpiresAt: new Date(now.getTime() + 18 * 60 * 1000).toISOString(),
          absoluteExpiresAt: new Date(now.getTime() + 11 * 60 * 60 * 1000).toISOString(),
          isCurrent: false,
        },
      ];
    });
  }, [backendMode, session, demoSelectedOrgId, snapshot?.organization.name]);

  const demoAuthorizedOrgs = useMemo<OrganizationMembershipPublic[]>(() => {
    const primaryOrgId = snapshot?.selectedOrganizationId || session?.organizationId || 'org-demo-1';
    const primaryOrgName = snapshot?.organization.name || 'Grupo Saúde Integrada (Demo)';
    const clinicId = snapshot?.selectedClinicId || session?.clinicId || '';
    const nowIso = session?.startedAt || new Date().toISOString();
    return [
      {
        id: 'demo-membership-primary',
        organizationId: primaryOrgId,
        organizationName: primaryOrgName,
        organizationSlug: 'grupo-saude-demo',
        userId: session?.userId || 'demo-user',
        roleCode: demoRoleCode,
        membershipStatus: 'active',
        professionalId: session?.professionalId,
        hasClinicalCareLink: demoClinicalLink,
        clinicScopeIds: clinicId ? [clinicId] : [],
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: 'demo-membership-secondary',
        organizationId: DEMO_SECONDARY_ORG_ID,
        organizationName: 'Unidade Multidisciplinar Filial (Demo)',
        organizationSlug: 'unidade-filial-demo',
        userId: session?.userId || 'demo-user',
        roleCode: demoRoleCode === 'platform_tech_admin' ? 'platform_tech_admin' : 'manager',
        membershipStatus: 'active',
        professionalId: session?.professionalId,
        hasClinicalCareLink: false,
        clinicScopeIds: [],
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ];
  }, [snapshot, session, demoRoleCode, demoClinicalLink]);

  const activeOrganizationId = backendMode
    ? backendAuth?.activeOrganizationId ?? ''
    : demoSelectedOrgId || snapshot?.selectedOrganizationId || '';

  const authorizedOrganizations = backendMode
    ? backendAuth?.authorizedOrganizations ?? []
    : demoAuthorizedOrgs;

  const activeMembership = backendMode
    ? backendAuth?.activeMembership ?? null
    : authorizedOrganizations.find((m) => m.organizationId === activeOrganizationId) ??
      authorizedOrganizations[0] ??
      null;

  const activeOrganizationName =
    activeMembership?.organizationName ?? snapshot?.organization.name ?? 'Organização Demo';

  const activeRoleCode: RoleCode = backendMode
    ? backendAuth?.activeMembership.roleCode ?? 'receptionist'
    : activeMembership?.roleCode ?? demoRoleCode;

  const hasClinicalCareLink = backendMode
    ? Boolean(backendAuth?.activeMembership.hasClinicalCareLink)
    : Boolean(activeMembership?.hasClinicalCareLink);

  const effectivePermissions = useMemo<PermissionCode[]>(() => {
    if (backendMode) {
      return backendAuth?.effectivePermissions ?? [];
    }
    return resolveEffectivePermissions({
      roleCode: activeRoleCode,
      hasClinicalCareLink,
    });
  }, [backendMode, backendAuth?.effectivePermissions, activeRoleCode, hasClinicalCareLink]);

  const hasPermission = useCallback(
    (permission: PermissionCode): boolean => effectivePermissions.includes(permission),
    [effectivePermissions]
  );

  const refreshSecurityData = useCallback(async () => {
    if (!backendMode || !backendAuth?.authenticated) return;
    const [sessionsRes, mfaRes] = await Promise.all([
      backendAuthClient.listSessions(),
      backendAuthClient.getMfaStatus(),
    ]);
    if (sessionsRes.ok && sessionsRes.data) {
      setBackendSessions(sessionsRes.data);
    }
    if (mfaRes.ok && mfaRes.data) {
      setMfaStatus(mfaRes.data);
    }
    if (backendAuth.effectivePermissions.includes('audit.view')) {
      const evRes = await backendAuthClient.listSecurityEvents(100);
      if (evRes.ok && evRes.data) {
        setBackendSecurityEvents(evRes.data);
      }
    }
  }, [backendMode, backendAuth]);

  const startDemoSession = useCallback(
    async (professionalId?: EntityId): Promise<{ ok: boolean; error?: string }> => {
      if (backendMode) {
        return {
          ok: false,
          error:
            'No modo backend/produção, utilize e-mail e senha válidos. O acesso demonstrativo simplificado é exclusivo do modo demo_local.',
        };
      }
      if (!snapshot || snapshot.professionals.length === 0) {
        return { ok: false, error: 'Dados demonstrativos ainda não carregados.' };
      }
      const chosenProf =
        snapshot.professionals.find((p) => p.id === professionalId) ??
        snapshot.professionals[0];

      const newSession: DemoSession = {
        id: generateUuid(),
        organizationId: snapshot.selectedOrganizationId,
        clinicId: snapshot.selectedClinicId,
        userId: chosenProf.id,
        professionalId: chosenProf.id,
        startedAt: new Date().toISOString(),
        active: true,
        disclaimer: DEMO_AUTH_DISCLAIMER,
      };

      const res = await sessionRepository.saveSession(newSession);
      if (!res.ok) {
        return { ok: false, error: res.error ?? 'Erro ao iniciar sessão demonstrativa.' };
      }
      setSession(newSession);
      setDemoSelectedOrgId(snapshot.selectedOrganizationId);
      setDemoRoleCode('org_admin');
      setDemoClinicalLink(true);
      setDemoSecurityEvents((prev) => [
        {
          id: generateUuid(),
          occurredAt: new Date().toISOString(),
          organizationId: snapshot.selectedOrganizationId,
          userId: chosenProf.id,
          category: 'authentication',
          operation: 'demo.session.start',
          resourceType: 'session',
          resourceId: newSession.id,
          outcome: 'allowed',
          correlationId: generateUuid(),
          source: 'demo_local_simulated',
        },
        ...prev,
      ]);
      return { ok: true };
    },
    [backendMode, snapshot]
  );

  const loginWithCredentials = useCallback(
    async (
      email: string,
      password: string,
      turnstileToken?: string
    ): Promise<{ ok: boolean; error?: string }> => {
      const cleanEmail = email.trim().toLowerCase();
      if (!cleanEmail || !password) {
        return { ok: false, error: 'Informe e-mail e senha para continuar.' };
      }

      if (backendMode) {
        const res = await backendAuthClient.login(cleanEmail, password, turnstileToken);
        if (!res.ok || !res.data) {
          return {
            ok: false,
            error: res.error?.message ?? 'Não foi possível autenticar. Verifique suas credenciais.',
          };
        }
        setBackendAuth(res.data);
        setSession({
          id: res.data.session.id,
          organizationId: res.data.activeOrganizationId,
          clinicId: res.data.activeMembership.clinicScopeIds[0] ?? '',
          userId: res.data.user.id,
          professionalId: res.data.activeMembership.professionalId ?? res.data.user.id,
          startedAt: res.data.session.createdAt,
          active: true,
          disclaimer: 'Sessão autenticada via API REST com cookie HttpOnly.',
        });
        await refreshClinicData();
        return { ok: true };
      }

      // Em modo demo_local, o formulário permite demonstrar o fluxo sem criar senha fixa falsa de produção
      if (!cleanEmail.includes('@') || password.length < 4) {
        return {
          ok: false,
          error:
            'No ambiente demonstrativo local, informe um e-mail fictício (ex.: profissional@clinica-demo.example.com) e uma senha de teste (mín. 4 caracteres), ou utilize o acesso rápido demonstrativo.',
        };
      }
      return startDemoSession();
    },
    [backendMode, refreshClinicData, startDemoSession]
  );

  const switchDemoProfessional = useCallback(
    async (professionalId: EntityId): Promise<{ ok: boolean; error?: string }> => {
      if (!session || !snapshot) {
        return { ok: false, error: 'Nenhuma sessão ativa.' };
      }
      const target = snapshot.professionals.find((p) => p.id === professionalId);
      if (!target) {
        return { ok: false, error: 'Profissional demonstrativo não encontrado.' };
      }
      const updated: DemoSession = {
        ...session,
        userId: target.id,
        professionalId: target.id,
      };
      if (!backendMode) {
        const res = await sessionRepository.saveSession(updated);
        if (!res.ok) return { ok: false, error: res.error };
      }
      setSession(updated);
      return { ok: true };
    },
    [backendMode, session, snapshot]
  );

  const switchOrganization = useCallback(
    async (organizationId: string): Promise<{ ok: boolean; error?: string }> => {
      if (backendMode) {
        const res = await backendAuthClient.switchOrganization(organizationId);
        if (!res.ok || !res.data) {
          return { ok: false, error: res.error?.message ?? 'Troca de organização não autorizada.' };
        }
        setBackendAuth(res.data);
        setSession((prev) =>
          prev
            ? {
                ...prev,
                id: res.data!.session.id,
                organizationId: res.data!.activeOrganizationId,
              }
            : prev
        );
        // Limpa/recarrega caches de dados da organização anterior
        await refreshClinicData();
        return { ok: true };
      }

      const target = demoAuthorizedOrgs.find((o) => o.organizationId === organizationId);
      if (!target) {
        appendDemoAudit({
          category: 'tenancy',
          operation: 'demo.switch_organization',
          resourceType: 'organization',
          resourceId: organizationId,
          outcome: 'denied',
          reasonCode: 'UNAUTHORIZED_ORG',
        });
        return { ok: false, error: 'Organização não autorizada para este usuário.' };
      }
      setDemoSelectedOrgId(organizationId);
      appendDemoAudit({
        category: 'tenancy',
        operation: 'demo.switch_organization',
        resourceType: 'organization',
        resourceId: organizationId,
        outcome: 'allowed',
      });
      await refreshClinicData();
      return { ok: true };
    },
    [backendMode, demoAuthorizedOrgs, appendDemoAudit, refreshClinicData]
  );

  const switchDemoRole = useCallback(
    (roleCode: RoleCode, clinicalLink?: boolean) => {
      if (backendMode) return;
      setDemoRoleCode(roleCode);
      if (clinicalLink !== undefined) {
        setDemoClinicalLink(clinicalLink);
      } else {
        setDemoClinicalLink(roleCode === 'health_professional');
      }
      appendDemoAudit({
        category: 'administration',
        operation: 'demo.role.switch',
        resourceType: 'role',
        resourceId: roleCode,
        outcome: 'allowed',
      });
    },
    [backendMode, appendDemoAudit]
  );

  const revokeSession = useCallback(
    async (sessionId: string): Promise<{ ok: boolean; error?: string }> => {
      if (backendMode) {
        const res = await backendAuthClient.revokeSession(sessionId);
        if (!res.ok) {
          return { ok: false, error: res.error?.message ?? 'Erro ao revogar sessão.' };
        }
        if (sessionId === backendAuth?.session.id) {
          setBackendAuth(null);
          setSession(null);
        } else {
          await refreshSecurityData();
        }
        return { ok: true };
      }

      const nowIso = new Date().toISOString();
      setDemoSessions((prev) =>
        prev.map((s) => (s.id === sessionId ? { ...s, revokedAt: nowIso } : s))
      );
      appendDemoAudit({
        category: 'session',
        operation: 'demo.session.revoke',
        resourceType: 'session',
        resourceId: sessionId,
        outcome: 'allowed',
      });
      if (sessionId === session?.id) {
        await sessionRepository.clearSession();
        setSession(null);
      }
      return { ok: true };
    },
    [backendMode, backendAuth?.session.id, refreshSecurityData, appendDemoAudit, session?.id]
  );

  const revokeOtherSessions = useCallback(async (): Promise<{
    ok: boolean;
    revokedCount?: number;
    error?: string;
  }> => {
    if (backendMode) {
      const res = await backendAuthClient.revokeOtherSessions();
      if (!res.ok) {
        return { ok: false, error: res.error?.message ?? 'Erro ao encerrar outras sessões.' };
      }
      await refreshSecurityData();
      return { ok: true, revokedCount: res.data?.revokedCount ?? 0 };
    }

    const nowIso = new Date().toISOString();
    let count = 0;
    setDemoSessions((prev) =>
      prev.map((s) => {
        if (!s.isCurrent && !s.revokedAt) {
          count += 1;
          return { ...s, revokedAt: nowIso };
        }
        return s;
      })
    );
    appendDemoAudit({
      category: 'session',
      operation: 'demo.session.revoke_others',
      resourceType: 'session',
      outcome: 'allowed',
    });
    return { ok: true, revokedCount: count };
  }, [backendMode, refreshSecurityData, appendDemoAudit]);

  const requestPasswordReset = useCallback(
    async (
      email: string,
      turnstileToken?: string
    ): Promise<{
      ok: boolean;
      result?: PasswordResetRequestResult;
      demoTokenPreview?: string;
      error?: string;
    }> => {
      if (backendMode) {
        const res = await backendAuthClient.requestPasswordReset(email, turnstileToken);
        if (!res.ok || !res.data) {
          return { ok: false, error: res.error?.message ?? 'Falha ao solicitar recuperação.' };
        }
        return { ok: true, result: res.data };
      }

      const token = `demo-reset-${generateUuid().slice(0, 12)}`;
      const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
      setDemoResetState({ token, email: email.trim().toLowerCase(), expiresAt, used: false });
      appendDemoAudit({
        category: 'authentication',
        operation: 'demo.password_reset.request',
        resourceType: 'password_reset_token',
        outcome: 'allowed',
      });
      return {
        ok: true,
        result: {
          accepted: true,
          message:
            'Se o endereço informado corresponder a uma conta ativa, um token de uso único será processado. No modo demonstrativo, nenhum e-mail real é enviado.',
          deliveryMode: 'adapter_not_configured',
          expiresInMinutes: 30,
        },
        demoTokenPreview: token,
      };
    },
    [backendMode, appendDemoAudit]
  );

  const confirmPasswordReset = useCallback(
    async (
      token: string,
      newPassword: string,
      turnstileToken?: string
    ): Promise<{ ok: boolean; revokedSessionsCount?: number; error?: string }> => {
      if (backendMode) {
        const res = await backendAuthClient.confirmPasswordReset(token, newPassword, turnstileToken);
        if (!res.ok || !res.data) {
          return { ok: false, error: res.error?.message ?? 'Token inválido ou expirado.' };
        }
        return { ok: true, revokedSessionsCount: res.data.revokedSessionsCount };
      }

      if (newPassword.length < 10 || !/[A-Za-z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
        return {
          ok: false,
          error: 'A nova senha deve ter no mínimo 10 caracteres, contendo letras e números.',
        };
      }
      if (
        !demoResetState ||
        demoResetState.used ||
        demoResetState.token !== token.trim() ||
        Date.now() >= Date.parse(demoResetState.expiresAt)
      ) {
        return { ok: false, error: 'Token de recuperação inválido, já utilizado ou expirado.' };
      }
      setDemoResetState({ ...demoResetState, used: true });
      const nowIso = new Date().toISOString();
      let revokedCount = 0;
      setDemoSessions((prev) =>
        prev.map((s) => {
          if (!s.revokedAt) {
            revokedCount += 1;
            return { ...s, revokedAt: nowIso };
          }
          return s;
        })
      );
      appendDemoAudit({
        category: 'authentication',
        operation: 'demo.password_reset.confirm',
        resourceType: 'user',
        outcome: 'allowed',
      });
      return { ok: true, revokedSessionsCount: revokedCount };
    },
    [backendMode, demoResetState, appendDemoAudit]
  );

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string): Promise<{ ok: boolean; error?: string }> => {
      if (backendMode) {
        const res = await backendAuthClient.changePassword(currentPassword, newPassword);
        if (!res.ok) {
          return { ok: false, error: res.error?.message ?? 'Erro ao alterar senha.' };
        }
        await refreshSecurityData();
        return { ok: true };
      }

      if (!currentPassword || newPassword.length < 10) {
        return {
          ok: false,
          error: 'Informe a senha atual e uma nova senha com pelo menos 10 caracteres.',
        };
      }
      appendDemoAudit({
        category: 'authentication',
        operation: 'demo.password.change',
        resourceType: 'user',
        outcome: 'allowed',
      });
      return { ok: true };
    },
    [backendMode, refreshSecurityData, appendDemoAudit]
  );

  const createCustomRole = useCallback(
    async (input: {
      name: string;
      description: string;
      baseRoleCode: RoleCode;
      permissions: PermissionCode[];
    }): Promise<{ ok: boolean; role?: CustomRoleDefinition; error?: string }> => {
      const check = validatePrivilegeGrant({
        actorPermissions: effectivePermissions,
        requestedPermissions: input.permissions,
      });
      if (!check.allowed) {
        appendDemoAudit({
          category: 'authorization',
          operation: 'rbac.custom_role.create',
          resourceType: 'custom_role',
          outcome: 'denied',
          reasonCode: 'PRIVILEGE_ESCALATION_BLOCKED',
        });
        return {
          ok: false,
          error: `Escalonamento de privilégios bloqueado: seu papel atual não possui (${check.unauthorizedPermissions.join(', ')}).`,
        };
      }

      if (backendMode) {
        const res = await backendAuthClient.createCustomRole(input);
        if (!res.ok || !res.data) {
          return { ok: false, error: res.error?.message ?? 'Falha ao criar perfil personalizado.' };
        }
        setDemoCustomRoles((prev) => [res.data!, ...prev]);
        return { ok: true, role: res.data };
      }

      const nowIso = new Date().toISOString();
      const created: CustomRoleDefinition = {
        id: generateUuid(),
        organizationId: activeOrganizationId,
        name: input.name.trim(),
        description: input.description.trim(),
        baseRoleCode: input.baseRoleCode,
        permissions: Array.from(new Set(input.permissions)).sort(),
        createdByUserId: session?.userId || 'demo-user',
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      setDemoCustomRoles((prev) => [created, ...prev]);
      appendDemoAudit({
        category: 'administration',
        operation: 'demo.rbac.custom_role.create',
        resourceType: 'custom_role',
        resourceId: created.id,
        outcome: 'allowed',
      });
      return { ok: true, role: created };
    },
    [backendMode, effectivePermissions, activeOrganizationId, session?.userId, appendDemoAudit]
  );

  const endDemoSession = useCallback(async () => {
    if (backendMode) {
      await backendAuthClient.logout();
      setBackendAuth(null);
      setSession(null);
      return;
    }
    await sessionRepository.clearSession();
    setSession(null);
  }, [backendMode]);

  const activeProfessional =
    snapshot && session
      ? snapshot.professionals.find((p) => p.id === session.professionalId) ??
        snapshot.professionals[0] ??
        null
      : null;

  const authenticatedUser = useMemo<UserIdentityPublic | null>(() => {
    if (backendMode) return backendAuth?.user ?? null;
    if (!session) return null;
    return {
      id: session.userId,
      name: activeProfessional?.name ?? 'Usuário Demonstrativo',
      emailNormalized: activeProfessional?.email ?? 'demo@clinica.example.com',
      authIdentifier: activeProfessional?.email ?? 'demo@clinica.example.com',
      accountStatus: 'active',
      emailVerified: true,
      mfaEnabled: false,
      mfaMethod: null,
      lastLoginAt: session.startedAt,
      createdAt: session.startedAt,
      updatedAt: session.startedAt,
    };
  }, [backendMode, backendAuth?.user, session, activeProfessional]);

  const recordUnauthorizedAccess = useCallback(
    (input: { path: string; requiredPermission: string }) => {
      if (backendMode) return;
      appendDemoAudit({
        category: 'authorization',
        operation: 'ui.route.access_denied',
        resourceType: input.path,
        resourceId: input.requiredPermission,
        outcome: 'denied',
        reasonCode: 'UNAUTHORIZED_ROUTE_ACCESS',
      });
    },
    [backendMode, appendDemoAudit]
  );

  const authorizationEnvironmentNotice = backendMode
    ? AUTHORIZATION_ENVIRONMENT_NOTICES.backendServerEnforced
    : AUTHORIZATION_ENVIRONMENT_NOTICES.demoLocalSimulated;

  return (
    <SessionContext.Provider
      value={{
        session,
        sessionReady,
        authMode: backendMode ? 'authenticated_session' : 'demo_simulated',
        authenticatedUser,
        activeProfessional,
        activeOrganizationId,
        activeOrganizationName,
        authorizedOrganizations,
        activeMembership,
        activeRoleCode,
        hasClinicalCareLink,
        effectivePermissions,
        sessions: backendMode ? backendSessions : demoSessions,
        securityEvents: backendMode ? backendSecurityEvents : demoSecurityEvents,
        customRoles: demoCustomRoles,
        mfaStatus,
        hasPermission,
        startDemoSession,
        loginWithCredentials,
        switchDemoProfessional,
        switchOrganization,
        switchDemoRole,
        revokeSession,
        revokeOtherSessions,
        requestPasswordReset,
        confirmPasswordReset,
        changePassword,
        createCustomRole,
        refreshSecurityData,
        recordUnauthorizedAccess,
        authorizationEnvironmentNotice,
        endDemoSession,
      }}
    >
      {children}
    </SessionContext.Provider>
  );
}

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) {
    throw new Error('useSession deve ser usado dentro de SessionProvider.');
  }
  return ctx;
}
