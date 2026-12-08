import type {
  AuthMePayload,
  BotProtectionPublicConfig,
  CustomRoleDefinition,
  MfaStatusPayload,
  OrganizationMembershipPublic,
  PasswordResetRequestResult,
  PermissionCode,
  RoleCode,
  SecurityAuditEvent,
  SessionSummary,
} from '@/shared/authContracts';
import {
  apiRequest,
  clearInMemoryCsrfToken,
  setInMemoryCsrfToken,
  type ApiClientResult,
} from '@/src/lib/apiClient';

// ============================================================================
// HEALTHTECH — CLIENTE HTTP DE AUTENTICAÇÃO E SEGURANÇA (V0.9.2+)
// Sessão trafega exclusivamente via cookie HttpOnly (`ht_session`) gerenciado
// pelo navegador/servidor. Token CSRF fica somente em memória JavaScript.
// ============================================================================

export const backendAuthClient = {
  async getBotProtectionConfig(): Promise<ApiClientResult<BotProtectionPublicConfig>> {
    return apiRequest<BotProtectionPublicConfig>('/auth/bot-protection', {
      method: 'GET',
    });
  },

  async login(
    email: string,
    password: string,
    turnstileToken?: string
  ): Promise<ApiClientResult<AuthMePayload>> {
    const body: Record<string, string> = { email, password };
    if (turnstileToken !== undefined) {
      body.turnstileToken = turnstileToken;
    }
    const res = await apiRequest<AuthMePayload>('/auth/login', {
      method: 'POST',
      body,
    });
    if (res.ok && res.data?.csrfToken) {
      setInMemoryCsrfToken(res.data.csrfToken);
    }
    return res;
  },

  async me(refreshCsrf = true): Promise<ApiClientResult<AuthMePayload>> {
    const res = await apiRequest<AuthMePayload>('/auth/me', {
      method: 'GET',
      query: refreshCsrf ? { refreshCsrf: '1' } : undefined,
    });
    if (res.ok && res.data?.csrfToken) {
      setInMemoryCsrfToken(res.data.csrfToken);
    }
    return res;
  },

  async logout(): Promise<ApiClientResult<{ loggedOut: boolean }>> {
    const res = await apiRequest<{ loggedOut: boolean }>('/auth/logout', {
      method: 'POST',
    });
    clearInMemoryCsrfToken();
    return res;
  },

  async listSessions(): Promise<ApiClientResult<SessionSummary[]>> {
    return apiRequest<SessionSummary[]>('/auth/sessions');
  },

  async revokeSession(sessionId: string): Promise<ApiClientResult<{ revoked: boolean }>> {
    return apiRequest<{ revoked: boolean }>(`/auth/sessions/${encodeURIComponent(sessionId)}/revoke`, {
      method: 'POST',
    });
  },

  async revokeOtherSessions(): Promise<ApiClientResult<{ revokedCount: number }>> {
    return apiRequest<{ revokedCount: number }>('/auth/sessions/revoke-others', {
      method: 'POST',
    });
  },

  async switchOrganization(organizationId: string): Promise<ApiClientResult<AuthMePayload>> {
    const res = await apiRequest<AuthMePayload>('/auth/switch-organization', {
      method: 'POST',
      body: { organizationId },
    });
    if (res.ok && res.data?.csrfToken) {
      setInMemoryCsrfToken(res.data.csrfToken);
    }
    return res;
  },

  async requestPasswordReset(
    email: string,
    turnstileToken?: string
  ): Promise<ApiClientResult<PasswordResetRequestResult>> {
    const body: Record<string, string> = { email };
    if (turnstileToken !== undefined) {
      body.turnstileToken = turnstileToken;
    }
    return apiRequest<PasswordResetRequestResult>('/auth/password-reset/request', {
      method: 'POST',
      body,
    });
  },

  async confirmPasswordReset(
    token: string,
    newPassword: string,
    turnstileToken?: string
  ): Promise<ApiClientResult<{ passwordUpdated: true; revokedSessionsCount: number }>> {
    const body: Record<string, string> = { token, newPassword };
    if (turnstileToken !== undefined) {
      body.turnstileToken = turnstileToken;
    }
    return apiRequest<{ passwordUpdated: true; revokedSessionsCount: number }>(
      '/auth/password-reset/confirm',
      {
        method: 'POST',
        body,
      }
    );
  },

  async changePassword(
    currentPassword: string,
    newPassword: string
  ): Promise<
    ApiClientResult<{
      passwordUpdated: true;
      csrfToken: string;
      revokedOtherSessionsCount: number;
    }>
  > {
    const res = await apiRequest<{
      passwordUpdated: true;
      csrfToken: string;
      revokedOtherSessionsCount: number;
    }>('/auth/password/change', {
      method: 'POST',
      body: { currentPassword, newPassword },
    });
    if (res.ok && res.data?.csrfToken) {
      setInMemoryCsrfToken(res.data.csrfToken);
    }
    return res;
  },

  async getMfaStatus(): Promise<ApiClientResult<MfaStatusPayload>> {
    return apiRequest<MfaStatusPayload>('/auth/mfa/status');
  },

  async listSecurityEvents(limit = 100): Promise<ApiClientResult<SecurityAuditEvent[]>> {
    return apiRequest<SecurityAuditEvent[]>('/security/events', {
      query: { limit },
    });
  },

  async createCustomRole(input: {
    name: string;
    description: string;
    baseRoleCode: RoleCode;
    permissions: PermissionCode[];
  }): Promise<ApiClientResult<CustomRoleDefinition>> {
    return apiRequest<CustomRoleDefinition>('/roles/custom', {
      method: 'POST',
      body: input,
    });
  },

  async updateMembershipRole(
    membershipId: string,
    input: { roleCode: RoleCode; membershipStatus?: 'active' | 'suspended' | 'inactive' }
  ): Promise<ApiClientResult<OrganizationMembershipPublic>> {
    return apiRequest<OrganizationMembershipPublic>(
      `/memberships/${encodeURIComponent(membershipId)}/role`,
      {
        method: 'PATCH',
        body: input,
      }
    );
  },
};
