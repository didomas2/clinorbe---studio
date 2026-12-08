import crypto from 'node:crypto';
import type {
  AccountStatus,
  CustomRoleDefinition,
  MembershipStatus,
  OrganizationMembershipPublic,
  PermissionCode,
  RoleCode,
  SecurityAuditEvent,
  TurnstileAction,
  UserIdentityPublic,
} from '../../../shared/authContracts';
import type { DatabaseHandle } from '../database/pool';
import type { TurnstileReplayStore } from '../security/turnstileService';

// ============================================================================
// HEALTHTECH — REPOSITÓRIO DE IDENTIDADE, SESSÕES, RBAC E AUDITORIA (V0.9.1+)
// Contrato único suportado por:
// - `InMemoryAuthStore` (testes isolados sem PostgreSQL externo)
// - `PostgresAuthStore` (queries SQL parametrizadas sobre migrations 009/010)
// ============================================================================

export interface StoredUserRecord extends UserIdentityPublic {
  passwordHash?: string;
}

export interface StoredMembershipRecord extends OrganizationMembershipPublic {
  customPermissions?: PermissionCode[];
}

export interface StoredSessionRecord {
  id: string;
  userId: string;
  activeOrganizationId: string;
  sessionTokenHash: string;
  csrfTokenHash: string;
  createdAt: string;
  lastActivityAt: string;
  idleExpiresAt: string;
  absoluteExpiresAt: string;
  revokedAt?: string;
  revokedReason?: string;
  rotatedFromSessionId?: string;
  userAgent?: string;
  ipAddress?: string;
}

export interface StoredPasswordResetTokenRecord {
  id: string;
  userId: string;
  tokenHash: string;
  createdAt: string;
  expiresAt: string;
  usedAt?: string;
  requestedIp?: string;
}

export interface StoredOrganizationBasic {
  id: string;
  name: string;
  slug: string;
  status: 'active' | 'suspended' | 'archived';
}

export interface AuthPersistenceStore extends TurnstileReplayStore {
  readonly engine: 'postgresql' | 'in_memory_test_only';

  findUserByEmail(emailNormalized: string): Promise<StoredUserRecord | null>;
  findUserById(userId: string): Promise<StoredUserRecord | null>;
  updateUserLastLogin(userId: string, atIso: string): Promise<void>;
  updateUserPasswordHash(userId: string, newPasswordHash: string, atIso: string): Promise<void>;
  updateUserAccountStatus(userId: string, status: AccountStatus, atIso: string): Promise<void>;

  listUserMemberships(userId: string): Promise<StoredMembershipRecord[]>;
  findMembershipById(membershipId: string): Promise<StoredMembershipRecord | null>;
  countActiveOrgAdmins(organizationId: string): Promise<number>;
  updateMembershipRole(
    membershipId: string,
    patch: { roleCode: RoleCode; customRoleId?: string; membershipStatus?: MembershipStatus },
    atIso: string
  ): Promise<StoredMembershipRecord | null>;

  createCustomRole(role: CustomRoleDefinition): Promise<CustomRoleDefinition>;
  listCustomRoles(organizationId: string): Promise<CustomRoleDefinition[]>;

  createSession(session: StoredSessionRecord): Promise<StoredSessionRecord>;
  findSessionByTokenHash(tokenHash: string): Promise<StoredSessionRecord | null>;
  listSessionsByUser(userId: string): Promise<StoredSessionRecord[]>;
  touchSession(sessionId: string, lastActivityAt: string, idleExpiresAt: string): Promise<void>;
  updateSessionOrganization(
    sessionId: string,
    activeOrganizationId: string,
    newSessionTokenHash: string,
    newCsrfTokenHash: string,
    lastActivityAt: string,
    idleExpiresAt: string
  ): Promise<StoredSessionRecord | null>;
  revokeSession(sessionId: string, revokedAt: string, reason: string): Promise<boolean>;
  revokeOtherSessions(userId: string, keepSessionId: string, revokedAt: string, reason: string): Promise<number>;
  revokeAllUserSessions(userId: string, revokedAt: string, reason: string): Promise<number>;

  createPasswordResetToken(record: StoredPasswordResetTokenRecord): Promise<void>;
  findPasswordResetTokenByHash(tokenHash: string): Promise<StoredPasswordResetTokenRecord | null>;
  markPasswordResetTokenUsed(tokenId: string, usedAt: string): Promise<void>;

  appendSecurityAuditEvent(event: SecurityAuditEvent): Promise<void>;
  listSecurityAuditEvents(organizationId: string, limit?: number): Promise<SecurityAuditEvent[]>;
}

// ----------------------------------------------------------------------------
// 1. InMemoryAuthStore (exclusivo para testes automatizados e validação local)
// ----------------------------------------------------------------------------

export class InMemoryAuthStore implements AuthPersistenceStore {
  readonly engine = 'in_memory_test_only' as const;

  readonly organizations = new Map<string, StoredOrganizationBasic>();
  readonly users = new Map<string, StoredUserRecord>();
  readonly memberships = new Map<string, StoredMembershipRecord>();
  readonly customRoles = new Map<string, CustomRoleDefinition>();
  readonly sessions = new Map<string, StoredSessionRecord>();
  readonly resetTokens = new Map<string, StoredPasswordResetTokenRecord>();
  readonly securityEvents: SecurityAuditEvent[] = [];
  readonly consumedTurnstileDigests = new Map<
    string,
    { action: TurnstileAction; reservedAt: string; expiresAt: string }
  >();
  private readonly maxReplayEntries = 10_000;

  seedOrganization(org: StoredOrganizationBasic): void {
    this.organizations.set(org.id, { ...org });
  }

  seedUser(user: StoredUserRecord): void {
    this.users.set(user.id, { ...user });
  }

  seedMembership(membership: StoredMembershipRecord): void {
    this.memberships.set(membership.id, {
      ...membership,
      clinicScopeIds: [...membership.clinicScopeIds],
    });
  }

  async findUserByEmail(emailNormalized: string): Promise<StoredUserRecord | null> {
    for (const user of this.users.values()) {
      if (user.emailNormalized === emailNormalized) return { ...user };
    }
    return null;
  }

  async findUserById(userId: string): Promise<StoredUserRecord | null> {
    const found = this.users.get(userId);
    return found ? { ...found } : null;
  }

  async updateUserLastLogin(userId: string, atIso: string): Promise<void> {
    const u = this.users.get(userId);
    if (u) {
      u.lastLoginAt = atIso;
      u.updatedAt = atIso;
    }
  }

  async updateUserPasswordHash(userId: string, newPasswordHash: string, atIso: string): Promise<void> {
    const u = this.users.get(userId);
    if (u) {
      u.passwordHash = newPasswordHash;
      u.passwordUpdatedAt = atIso;
      u.updatedAt = atIso;
    }
  }

  async updateUserAccountStatus(userId: string, status: AccountStatus, atIso: string): Promise<void> {
    const u = this.users.get(userId);
    if (u) {
      u.accountStatus = status;
      u.updatedAt = atIso;
    }
  }

  async listUserMemberships(userId: string): Promise<StoredMembershipRecord[]> {
    const out: StoredMembershipRecord[] = [];
    for (const m of this.memberships.values()) {
      if (m.userId !== userId) continue;
      const customRole = m.customRoleId ? this.customRoles.get(m.customRoleId) : undefined;
      out.push({
        ...m,
        customRoleName: customRole?.name ?? m.customRoleName,
        customPermissions: customRole ? [...customRole.permissions] : m.customPermissions,
        clinicScopeIds: [...m.clinicScopeIds],
      });
    }
    return out;
  }

  async findMembershipById(membershipId: string): Promise<StoredMembershipRecord | null> {
    const m = this.memberships.get(membershipId);
    if (!m) return null;
    const customRole = m.customRoleId ? this.customRoles.get(m.customRoleId) : undefined;
    return {
      ...m,
      customRoleName: customRole?.name ?? m.customRoleName,
      customPermissions: customRole ? [...customRole.permissions] : m.customPermissions,
      clinicScopeIds: [...m.clinicScopeIds],
    };
  }

  async countActiveOrgAdmins(organizationId: string): Promise<number> {
    let count = 0;
    for (const m of this.memberships.values()) {
      if (
        m.organizationId === organizationId &&
        m.membershipStatus === 'active' &&
        m.roleCode === 'org_admin'
      ) {
        const user = this.users.get(m.userId);
        if (user && user.accountStatus === 'active') {
          count += 1;
        }
      }
    }
    return count;
  }

  async updateMembershipRole(
    membershipId: string,
    patch: { roleCode: RoleCode; customRoleId?: string; membershipStatus?: MembershipStatus },
    atIso: string
  ): Promise<StoredMembershipRecord | null> {
    const existing = this.memberships.get(membershipId);
    if (!existing) return null;
    existing.roleCode = patch.roleCode;
    existing.customRoleId = patch.customRoleId;
    if (patch.membershipStatus) {
      existing.membershipStatus = patch.membershipStatus;
    }
    existing.updatedAt = atIso;
    return this.findMembershipById(membershipId);
  }

  async createCustomRole(role: CustomRoleDefinition): Promise<CustomRoleDefinition> {
    this.customRoles.set(role.id, { ...role, permissions: [...role.permissions] });
    return { ...role, permissions: [...role.permissions] };
  }

  async listCustomRoles(organizationId: string): Promise<CustomRoleDefinition[]> {
    return Array.from(this.customRoles.values())
      .filter((r) => r.organizationId === organizationId)
      .map((r) => ({ ...r, permissions: [...r.permissions] }));
  }

  async createSession(session: StoredSessionRecord): Promise<StoredSessionRecord> {
    this.sessions.set(session.id, { ...session });
    return { ...session };
  }

  async findSessionByTokenHash(tokenHash: string): Promise<StoredSessionRecord | null> {
    for (const s of this.sessions.values()) {
      if (s.sessionTokenHash === tokenHash) return { ...s };
    }
    return null;
  }

  async listSessionsByUser(userId: string): Promise<StoredSessionRecord[]> {
    return Array.from(this.sessions.values())
      .filter((s) => s.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((s) => ({ ...s }));
  }

  async touchSession(sessionId: string, lastActivityAt: string, idleExpiresAt: string): Promise<void> {
    const s = this.sessions.get(sessionId);
    if (s) {
      s.lastActivityAt = lastActivityAt;
      s.idleExpiresAt = idleExpiresAt;
    }
  }

  async updateSessionOrganization(
    sessionId: string,
    activeOrganizationId: string,
    newSessionTokenHash: string,
    newCsrfTokenHash: string,
    lastActivityAt: string,
    idleExpiresAt: string
  ): Promise<StoredSessionRecord | null> {
    const s = this.sessions.get(sessionId);
    if (!s || s.revokedAt) return null;
    s.activeOrganizationId = activeOrganizationId;
    s.sessionTokenHash = newSessionTokenHash;
    s.csrfTokenHash = newCsrfTokenHash;
    s.lastActivityAt = lastActivityAt;
    s.idleExpiresAt = idleExpiresAt;
    return { ...s };
  }

  async revokeSession(sessionId: string, revokedAt: string, reason: string): Promise<boolean> {
    const s = this.sessions.get(sessionId);
    if (!s || s.revokedAt) return false;
    s.revokedAt = revokedAt;
    s.revokedReason = reason;
    return true;
  }

  async revokeOtherSessions(
    userId: string,
    keepSessionId: string,
    revokedAt: string,
    reason: string
  ): Promise<number> {
    let count = 0;
    for (const s of this.sessions.values()) {
      if (s.userId === userId && s.id !== keepSessionId && !s.revokedAt) {
        s.revokedAt = revokedAt;
        s.revokedReason = reason;
        count += 1;
      }
    }
    return count;
  }

  async revokeAllUserSessions(userId: string, revokedAt: string, reason: string): Promise<number> {
    let count = 0;
    for (const s of this.sessions.values()) {
      if (s.userId === userId && !s.revokedAt) {
        s.revokedAt = revokedAt;
        s.revokedReason = reason;
        count += 1;
      }
    }
    return count;
  }

  async createPasswordResetToken(record: StoredPasswordResetTokenRecord): Promise<void> {
    this.resetTokens.set(record.id, { ...record });
  }

  async findPasswordResetTokenByHash(
    tokenHash: string
  ): Promise<StoredPasswordResetTokenRecord | null> {
    for (const t of this.resetTokens.values()) {
      if (t.tokenHash === tokenHash) return { ...t };
    }
    return null;
  }

  async markPasswordResetTokenUsed(tokenId: string, usedAt: string): Promise<void> {
    const t = this.resetTokens.get(tokenId);
    if (t) t.usedAt = usedAt;
  }

  async appendSecurityAuditEvent(event: SecurityAuditEvent): Promise<void> {
    this.securityEvents.unshift({ ...event });
  }

  async listSecurityAuditEvents(organizationId: string, limit = 100): Promise<SecurityAuditEvent[]> {
    return this.securityEvents
      .filter((e) => e.organizationId === organizationId)
      .slice(0, limit)
      .map((e) => ({ ...e }));
  }

  async reserveTurnstileTokenDigest(input: {
    tokenDigest: string;
    action: TurnstileAction;
    reservedAt: string;
    expiresAt: string;
  }): Promise<boolean> {
    // Operação síncrona antes de qualquer await para garantir atomicidade em concorrência
    if (this.consumedTurnstileDigests.has(input.tokenDigest)) {
      return false;
    }
    if (this.consumedTurnstileDigests.size >= this.maxReplayEntries) {
      this.pruneExpiredTurnstileTokensSync(input.reservedAt);
      if (this.consumedTurnstileDigests.size >= this.maxReplayEntries) {
        // Evicta a entrada mais antiga apenas se ainda acima do teto após expiração
        const oldestKey = this.consumedTurnstileDigests.keys().next().value;
        if (oldestKey) {
          this.consumedTurnstileDigests.delete(oldestKey);
        }
      }
    }
    this.consumedTurnstileDigests.set(input.tokenDigest, {
      action: input.action,
      reservedAt: input.reservedAt,
      expiresAt: input.expiresAt,
    });
    return true;
  }

  private pruneExpiredTurnstileTokensSync(nowIso: string): number {
    const nowMs = Date.parse(nowIso);
    let removed = 0;
    for (const [digest, entry] of this.consumedTurnstileDigests.entries()) {
      if (Date.parse(entry.expiresAt) <= nowMs) {
        this.consumedTurnstileDigests.delete(digest);
        removed += 1;
      }
    }
    return removed;
  }

  async pruneExpiredTurnstileTokens(nowIso: string): Promise<number> {
    return this.pruneExpiredTurnstileTokensSync(nowIso);
  }
}

// ----------------------------------------------------------------------------
// 2. PostgresAuthStore (SQL parametrizado sobre migrations 009 e 010)
// ----------------------------------------------------------------------------

function mapLegacyRoleToCanonical(rawRole: string): RoleCode {
  switch (rawRole) {
    case 'org_owner':
    case 'clinic_admin':
    case 'demo_admin':
      return 'org_admin';
    case 'practitioner':
    case 'demo_practitioner':
      return 'health_professional';
    case 'reception':
      return 'receptionist';
    case 'finance':
      return 'financial';
    case 'org_admin':
    case 'manager':
    case 'health_professional':
    case 'receptionist':
    case 'financial':
    case 'commercial':
    case 'inventory_manager':
    case 'auditor':
    case 'platform_tech_admin':
      return rawRole;
    default:
      return 'auditor';
  }
}

export class PostgresAuthStore implements AuthPersistenceStore {
  readonly engine = 'postgresql' as const;

  constructor(private readonly db: DatabaseHandle) {}

  private requirePool() {
    if (!this.db.configured) {
      throw new Error('PostgreSQL não inicializado para operações de autenticação.');
    }
    return this.db;
  }

  async findUserByEmail(emailNormalized: string): Promise<StoredUserRecord | null> {
    const pool = this.requirePool();
    const res = await pool.query(
      `SELECT id, name, email_normalized, auth_identifier, password_hash, account_status,
              email_verified_at, mfa_enabled, mfa_method, last_login_at, password_updated_at,
              created_at, updated_at
       FROM users
       WHERE email_normalized = $1
       LIMIT 1`,
      [emailNormalized]
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      emailNormalized: row.email_normalized,
      authIdentifier: row.auth_identifier,
      passwordHash: row.password_hash ?? undefined,
      accountStatus: row.account_status as AccountStatus,
      emailVerified: Boolean(row.email_verified_at),
      emailVerifiedAt: row.email_verified_at ? new Date(row.email_verified_at).toISOString() : undefined,
      mfaEnabled: Boolean(row.mfa_enabled),
      mfaMethod: row.mfa_method ?? null,
      lastLoginAt: row.last_login_at ? new Date(row.last_login_at).toISOString() : undefined,
      passwordUpdatedAt: row.password_updated_at ? new Date(row.password_updated_at).toISOString() : undefined,
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
    };
  }

  async findUserById(userId: string): Promise<StoredUserRecord | null> {
    const pool = this.requirePool();
    const res = await pool.query(
      `SELECT id, name, email_normalized, auth_identifier, password_hash, account_status,
              email_verified_at, mfa_enabled, mfa_method, last_login_at, password_updated_at,
              created_at, updated_at
       FROM users
       WHERE id = $1
       LIMIT 1`,
      [userId]
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      emailNormalized: row.email_normalized,
      authIdentifier: row.auth_identifier,
      passwordHash: row.password_hash ?? undefined,
      accountStatus: row.account_status as AccountStatus,
      emailVerified: Boolean(row.email_verified_at),
      emailVerifiedAt: row.email_verified_at ? new Date(row.email_verified_at).toISOString() : undefined,
      mfaEnabled: Boolean(row.mfa_enabled),
      mfaMethod: row.mfa_method ?? null,
      lastLoginAt: row.last_login_at ? new Date(row.last_login_at).toISOString() : undefined,
      passwordUpdatedAt: row.password_updated_at ? new Date(row.password_updated_at).toISOString() : undefined,
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
    };
  }

  async updateUserLastLogin(userId: string, atIso: string): Promise<void> {
    const pool = this.requirePool();
    await pool.query(
      `UPDATE users SET last_login_at = $2, updated_at = $2 WHERE id = $1`,
      [userId, atIso]
    );
  }

  async updateUserPasswordHash(userId: string, newPasswordHash: string, atIso: string): Promise<void> {
    const pool = this.requirePool();
    await pool.query(
      `UPDATE users SET password_hash = $2, password_updated_at = $3, updated_at = $3 WHERE id = $1`,
      [userId, newPasswordHash, atIso]
    );
  }

  async updateUserAccountStatus(userId: string, status: AccountStatus, atIso: string): Promise<void> {
    const pool = this.requirePool();
    await pool.query(
      `UPDATE users SET account_status = $2, updated_at = $3 WHERE id = $1`,
      [userId, status, atIso]
    );
  }

  async listUserMemberships(userId: string): Promise<StoredMembershipRecord[]> {
    const pool = this.requirePool();
    const res = await pool.query(
      `SELECT m.id, m.organization_id, o.name AS org_name, o.slug AS org_slug,
              m.user_id, m.role, m.membership_status, m.custom_role_id,
              cr.name AS custom_role_name, cr.permissions_json AS custom_permissions,
              m.professional_id, m.employee_id, m.has_clinical_care_link, m.clinic_scope_ids,
              m.created_at, m.updated_at
       FROM user_organization_memberships m
       JOIN organizations o ON o.id = m.organization_id
       LEFT JOIN custom_roles cr ON cr.id = m.custom_role_id AND cr.organization_id = m.organization_id
       WHERE m.user_id = $1`,
      [userId]
    );
    return res.rows.map((row: Record<string, any>) => ({
      id: row.id,
      organizationId: row.organization_id,
      organizationName: row.org_name,
      organizationSlug: row.org_slug,
      userId: row.user_id,
      roleCode: mapLegacyRoleToCanonical(row.role),
      customRoleId: row.custom_role_id ?? undefined,
      customRoleName: row.custom_role_name ?? undefined,
      customPermissions: Array.isArray(row.custom_permissions) ? row.custom_permissions : undefined,
      membershipStatus: (row.membership_status ?? 'active') as MembershipStatus,
      professionalId: row.professional_id ?? undefined,
      employeeId: row.employee_id ?? undefined,
      hasClinicalCareLink: Boolean(row.has_clinical_care_link),
      clinicScopeIds: Array.isArray(row.clinic_scope_ids) ? row.clinic_scope_ids : [],
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
    }));
  }

  async findMembershipById(membershipId: string): Promise<StoredMembershipRecord | null> {
    const pool = this.requirePool();
    const res = await pool.query(
      `SELECT m.id, m.organization_id, o.name AS org_name, o.slug AS org_slug,
              m.user_id, m.role, m.membership_status, m.custom_role_id,
              cr.name AS custom_role_name, cr.permissions_json AS custom_permissions,
              m.professional_id, m.employee_id, m.has_clinical_care_link, m.clinic_scope_ids,
              m.created_at, m.updated_at
       FROM user_organization_memberships m
       JOIN organizations o ON o.id = m.organization_id
       LEFT JOIN custom_roles cr ON cr.id = m.custom_role_id AND cr.organization_id = m.organization_id
       WHERE m.id = $1
       LIMIT 1`,
      [membershipId]
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      organizationId: row.organization_id,
      organizationName: row.org_name,
      organizationSlug: row.org_slug,
      userId: row.user_id,
      roleCode: mapLegacyRoleToCanonical(row.role),
      customRoleId: row.custom_role_id ?? undefined,
      customRoleName: row.custom_role_name ?? undefined,
      customPermissions: Array.isArray(row.custom_permissions) ? row.custom_permissions : undefined,
      membershipStatus: (row.membership_status ?? 'active') as MembershipStatus,
      professionalId: row.professional_id ?? undefined,
      employeeId: row.employee_id ?? undefined,
      hasClinicalCareLink: Boolean(row.has_clinical_care_link),
      clinicScopeIds: Array.isArray(row.clinic_scope_ids) ? row.clinic_scope_ids : [],
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
    };
  }

  async countActiveOrgAdmins(organizationId: string): Promise<number> {
    const res = await this.db.withTenantTransaction(organizationId, async (client) => {
      return client.query(
        `SELECT COUNT(*)::int AS total
         FROM user_organization_memberships m
         JOIN users u ON u.id = m.user_id
         WHERE m.organization_id = $1
           AND m.membership_status = 'active'
           AND m.role IN ('org_admin', 'org_owner')
           AND u.account_status = 'active'`,
        [organizationId]
      );
    });
    return Number(res.rows[0]?.total ?? 0);
  }

  async updateMembershipRole(
    membershipId: string,
    patch: { roleCode: RoleCode; customRoleId?: string; membershipStatus?: MembershipStatus },
    atIso: string
  ): Promise<StoredMembershipRecord | null> {
    const existing = await this.findMembershipById(membershipId);
    if (!existing) return null;
    await this.db.withTenantTransaction(existing.organizationId, async (client) => {
      await client.query(
        `UPDATE user_organization_memberships
         SET role = $2,
             custom_role_id = $3,
             membership_status = COALESCE($4, membership_status),
             updated_at = $5
         WHERE id = $1 AND organization_id = $6`,
        [
          membershipId,
          patch.roleCode,
          patch.customRoleId ?? null,
          patch.membershipStatus ?? null,
          atIso,
          existing.organizationId,
        ]
      );
    });
    return this.findMembershipById(membershipId);
  }

  async createCustomRole(role: CustomRoleDefinition): Promise<CustomRoleDefinition> {
    await this.db.withTenantTransaction(role.organizationId, async (client) => {
      await client.query(
        `INSERT INTO custom_roles (id, organization_id, name, description, base_role_code, permissions_json, created_by_user_id, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9)`,
        [
          role.id,
          role.organizationId,
          role.name,
          role.description,
          role.baseRoleCode,
          JSON.stringify(role.permissions),
          role.createdByUserId,
          role.createdAt,
          role.updatedAt,
        ]
      );
    });
    return role;
  }

  async listCustomRoles(organizationId: string): Promise<CustomRoleDefinition[]> {
    const res = await this.db.withTenantTransaction(organizationId, async (client) => {
      return client.query(
        `SELECT id, organization_id, name, description, base_role_code, permissions_json,
                created_by_user_id, created_at, updated_at
         FROM custom_roles
         WHERE organization_id = $1
         ORDER BY name ASC`,
        [organizationId]
      );
    });
    return res.rows.map((r) => ({
      id: r.id,
      organizationId: r.organization_id,
      name: r.name,
      description: r.description,
      baseRoleCode: r.base_role_code as RoleCode,
      permissions: Array.isArray(r.permissions_json) ? r.permissions_json : [],
      createdByUserId: r.created_by_user_id,
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
    }));
  }

  async createSession(session: StoredSessionRecord): Promise<StoredSessionRecord> {
    const pool = this.requirePool();
    await pool.query(
      `INSERT INTO auth_sessions
        (id, user_id, active_organization_id, session_token_hash, csrf_token_hash,
         created_at, last_activity_at, idle_expires_at, absolute_expires_at,
         rotated_from_session_id, user_agent, ip_address)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        session.id,
        session.userId,
        session.activeOrganizationId,
        session.sessionTokenHash,
        session.csrfTokenHash,
        session.createdAt,
        session.lastActivityAt,
        session.idleExpiresAt,
        session.absoluteExpiresAt,
        session.rotatedFromSessionId ?? null,
        session.userAgent ?? null,
        session.ipAddress ?? null,
      ]
    );
    return session;
  }

  async findSessionByTokenHash(tokenHash: string): Promise<StoredSessionRecord | null> {
    const pool = this.requirePool();
    const res = await pool.query(
      `SELECT id, user_id, active_organization_id, session_token_hash, csrf_token_hash,
              created_at, last_activity_at, idle_expires_at, absolute_expires_at,
              revoked_at, revoked_reason, rotated_from_session_id, user_agent, ip_address
       FROM auth_sessions
       WHERE session_token_hash = $1
       LIMIT 1`,
      [tokenHash]
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      userId: row.user_id,
      activeOrganizationId: row.active_organization_id,
      sessionTokenHash: row.session_token_hash,
      csrfTokenHash: row.csrf_token_hash,
      createdAt: new Date(row.created_at).toISOString(),
      lastActivityAt: new Date(row.last_activity_at).toISOString(),
      idleExpiresAt: new Date(row.idle_expires_at).toISOString(),
      absoluteExpiresAt: new Date(row.absolute_expires_at).toISOString(),
      revokedAt: row.revoked_at ? new Date(row.revoked_at).toISOString() : undefined,
      revokedReason: row.revoked_reason ?? undefined,
      rotatedFromSessionId: row.rotated_from_session_id ?? undefined,
      userAgent: row.user_agent ?? undefined,
      ipAddress: row.ip_address ?? undefined,
    };
  }

  async listSessionsByUser(userId: string): Promise<StoredSessionRecord[]> {
    const pool = this.requirePool();
    const res = await pool.query(
      `SELECT id, user_id, active_organization_id, session_token_hash, csrf_token_hash,
              created_at, last_activity_at, idle_expires_at, absolute_expires_at,
              revoked_at, revoked_reason, rotated_from_session_id, user_agent, ip_address
       FROM auth_sessions
       WHERE user_id = $1
       ORDER BY created_at DESC`,
      [userId]
    );
    return res.rows.map((row: Record<string, any>) => ({
      id: row.id,
      userId: row.user_id,
      activeOrganizationId: row.active_organization_id,
      sessionTokenHash: row.session_token_hash,
      csrfTokenHash: row.csrf_token_hash,
      createdAt: new Date(row.created_at).toISOString(),
      lastActivityAt: new Date(row.last_activity_at).toISOString(),
      idleExpiresAt: new Date(row.idle_expires_at).toISOString(),
      absoluteExpiresAt: new Date(row.absolute_expires_at).toISOString(),
      revokedAt: row.revoked_at ? new Date(row.revoked_at).toISOString() : undefined,
      revokedReason: row.revoked_reason ?? undefined,
      rotatedFromSessionId: row.rotated_from_session_id ?? undefined,
      userAgent: row.user_agent ?? undefined,
      ipAddress: row.ip_address ?? undefined,
    }));
  }

  async touchSession(sessionId: string, lastActivityAt: string, idleExpiresAt: string): Promise<void> {
    const pool = this.requirePool();
    await pool.query(
      `UPDATE auth_sessions SET last_activity_at = $2, idle_expires_at = $3 WHERE id = $1`,
      [sessionId, lastActivityAt, idleExpiresAt]
    );
  }

  async updateSessionOrganization(
    sessionId: string,
    activeOrganizationId: string,
    newSessionTokenHash: string,
    newCsrfTokenHash: string,
    lastActivityAt: string,
    idleExpiresAt: string
  ): Promise<StoredSessionRecord | null> {
    const pool = this.requirePool();
    const res = await pool.query(
      `UPDATE auth_sessions
       SET active_organization_id = $2,
           session_token_hash = $3,
           csrf_token_hash = $4,
           last_activity_at = $5,
           idle_expires_at = $6
       WHERE id = $1 AND revoked_at IS NULL
       RETURNING id, user_id, active_organization_id, session_token_hash, csrf_token_hash,
                 created_at, last_activity_at, idle_expires_at, absolute_expires_at,
                 revoked_at, revoked_reason, rotated_from_session_id, user_agent, ip_address`,
      [
        sessionId,
        activeOrganizationId,
        newSessionTokenHash,
        newCsrfTokenHash,
        lastActivityAt,
        idleExpiresAt,
      ]
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      userId: row.user_id,
      activeOrganizationId: row.active_organization_id,
      sessionTokenHash: row.session_token_hash,
      csrfTokenHash: row.csrf_token_hash,
      createdAt: new Date(row.created_at).toISOString(),
      lastActivityAt: new Date(row.last_activity_at).toISOString(),
      idleExpiresAt: new Date(row.idle_expires_at).toISOString(),
      absoluteExpiresAt: new Date(row.absolute_expires_at).toISOString(),
      revokedAt: row.revoked_at ? new Date(row.revoked_at).toISOString() : undefined,
      revokedReason: row.revoked_reason ?? undefined,
      rotatedFromSessionId: row.rotated_from_session_id ?? undefined,
      userAgent: row.user_agent ?? undefined,
      ipAddress: row.ip_address ?? undefined,
    };
  }

  async revokeSession(sessionId: string, revokedAt: string, reason: string): Promise<boolean> {
    const pool = this.requirePool();
    const res = await pool.query(
      `UPDATE auth_sessions SET revoked_at = $2, revoked_reason = $3 WHERE id = $1 AND revoked_at IS NULL`,
      [sessionId, revokedAt, reason]
    );
    return (res.rowCount ?? 0) > 0;
  }

  async revokeOtherSessions(
    userId: string,
    keepSessionId: string,
    revokedAt: string,
    reason: string
  ): Promise<number> {
    const pool = this.requirePool();
    const res = await pool.query(
      `UPDATE auth_sessions SET revoked_at = $3, revoked_reason = $4
       WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL`,
      [userId, keepSessionId, revokedAt, reason]
    );
    return res.rowCount ?? 0;
  }

  async revokeAllUserSessions(userId: string, revokedAt: string, reason: string): Promise<number> {
    const pool = this.requirePool();
    const res = await pool.query(
      `UPDATE auth_sessions SET revoked_at = $2, revoked_reason = $3
       WHERE user_id = $1 AND revoked_at IS NULL`,
      [userId, revokedAt, reason]
    );
    return res.rowCount ?? 0;
  }

  async createPasswordResetToken(record: StoredPasswordResetTokenRecord): Promise<void> {
    const pool = this.requirePool();
    await pool.query(
      `INSERT INTO password_reset_tokens (id, user_id, token_hash, created_at, expires_at, requested_ip)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        record.id,
        record.userId,
        record.tokenHash,
        record.createdAt,
        record.expiresAt,
        record.requestedIp ?? null,
      ]
    );
  }

  async findPasswordResetTokenByHash(
    tokenHash: string
  ): Promise<StoredPasswordResetTokenRecord | null> {
    const pool = this.requirePool();
    const res = await pool.query(
      `SELECT id, user_id, token_hash, created_at, expires_at, used_at, requested_ip
       FROM password_reset_tokens
       WHERE token_hash = $1
       LIMIT 1`,
      [tokenHash]
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      userId: row.user_id,
      tokenHash: row.token_hash,
      createdAt: new Date(row.created_at).toISOString(),
      expiresAt: new Date(row.expires_at).toISOString(),
      usedAt: row.used_at ? new Date(row.used_at).toISOString() : undefined,
      requestedIp: row.requested_ip ?? undefined,
    };
  }

  async markPasswordResetTokenUsed(tokenId: string, usedAt: string): Promise<void> {
    const pool = this.requirePool();
    await pool.query(`UPDATE password_reset_tokens SET used_at = $2 WHERE id = $1`, [
      tokenId,
      usedAt,
    ]);
  }

  async appendSecurityAuditEvent(event: SecurityAuditEvent): Promise<void> {
    const pool = this.requirePool();
    const id = event.id || crypto.randomUUID();
    if (event.organizationId) {
      await this.db.withTenantTransaction(event.organizationId, async (client) => {
        await client.query(
          `INSERT INTO security_audit_events
            (id, organization_id, user_id, category, operation, resource_type, resource_id, outcome, correlation_id, reason_code, occurred_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
          [
            id,
            event.organizationId,
            event.userId ?? null,
            event.category,
            event.operation,
            event.resourceType,
            event.resourceId ?? null,
            event.outcome,
            event.correlationId,
            event.reasonCode ?? null,
            event.occurredAt,
          ]
        );
      });
      return;
    }

    await pool.query(
      `INSERT INTO security_audit_events
        (id, organization_id, user_id, category, operation, resource_type, resource_id, outcome, correlation_id, reason_code, occurred_at)
       VALUES ($1, NULL, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        id,
        event.userId ?? null,
        event.category,
        event.operation,
        event.resourceType,
        event.resourceId ?? null,
        event.outcome,
        event.correlationId,
        event.reasonCode ?? null,
        event.occurredAt,
      ]
    );
  }

  async listSecurityAuditEvents(organizationId: string, limit = 100): Promise<SecurityAuditEvent[]> {
    const res = await this.db.withTenantTransaction(organizationId, async (client) => {
      return client.query(
        `SELECT id, occurred_at, user_id, organization_id, category, operation,
                resource_type, resource_id, outcome, correlation_id, reason_code
         FROM security_audit_events
         WHERE organization_id = $1
         ORDER BY occurred_at DESC
         LIMIT $2`,
        [organizationId, Math.min(200, Math.max(1, limit))]
      );
    });
    return res.rows.map((r) => ({
      id: r.id,
      occurredAt: new Date(r.occurred_at).toISOString(),
      userId: r.user_id ?? undefined,
      organizationId: r.organization_id ?? undefined,
      category: r.category,
      operation: r.operation,
      resourceType: r.resource_type,
      resourceId: r.resource_id ?? undefined,
      outcome: r.outcome,
      correlationId: r.correlation_id,
      source: 'api_v1',
      reasonCode: r.reason_code ?? undefined,
    }));
  }

  async reserveTurnstileTokenDigest(input: {
    tokenDigest: string;
    action: TurnstileAction;
    reservedAt: string;
    expiresAt: string;
  }): Promise<boolean> {
    const pool = this.requirePool();
    const res = await pool.query(
      `INSERT INTO turnstile_consumed_tokens (token_digest, action, reserved_at, expires_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (token_digest) DO NOTHING
       RETURNING token_digest`,
      [input.tokenDigest, input.action, input.reservedAt, input.expiresAt]
    );
    return (res.rowCount ?? 0) === 1;
  }

  async pruneExpiredTurnstileTokens(nowIso: string): Promise<number> {
    const pool = this.requirePool();
    const res = await pool.query(
      `DELETE FROM turnstile_consumed_tokens
       WHERE token_digest IN (
         SELECT token_digest
         FROM turnstile_consumed_tokens
         WHERE expires_at <= $1
         LIMIT 500
       )`,
      [nowIso]
    );
    return res.rowCount ?? 0;
  }
}
