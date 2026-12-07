import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ALL_CONFIGURABLE_ROLE_PROFILES,
  AUTHORIZATION_ENVIRONMENT_NOTICES,
  CONFIGURABLE_ROLE_PROFILES,
  GRANULAR_MODULE_OPERATION_MATRIX,
  RBAC_OPERATION_CATEGORIES,
  ROLE_CATALOG,
  evaluateModuleOperationMatrix,
  resolveEffectivePermissions,
  resolvePermissionsForConfigurableProfile,
  validateNotRemovingLastOrgAdmin,
  validatePrivilegeGrant,
  validateSelfPrivilegeAssignment,
} from '../shared/rbacCatalog';
import { DATA_SCHEMA_VERSION } from '../shared/version';
import { evaluateRouteAccess } from '../src/domain/rbacRoutePolicy';
import {
  classifyServiceLocationGovernance,
  validateAuthorizedOperationalAssignment,
} from '../src/domain/organization/organizationAndTeamRules';
import { validateStoreReferentialIntegrity } from '../src/domain/storeIntegrityRules';
import { setPersistenceModeOverrideForTests } from '../src/lib/persistenceMode';
import { clinicStoreRepository } from '../src/repositories/localStorageRepository';
import { organizationService } from '../src/services/organizationService';
import { teamService } from '../src/services/teamService';
import { InMemoryAuthStore } from '../server/src/repositories/authStore';
import { AuthService } from '../server/src/services/authService';
import { createLogger } from '../server/src/config/logger';
import { hashPassword } from '../server/src/security/passwordHash';
import type { StorageSchemaV1 } from '../src/types/models';

class MemoryStorage {
  private map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  clear() {
    this.map.clear();
  }
  getItem(key: string) {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  key(index: number) {
    return Array.from(this.map.keys())[index] ?? null;
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
  setItem(key: string, value: string) {
    this.map.set(key, String(value));
  }
}

async function resetTestStore() {
  const storage = new MemoryStorage();
  Object.defineProperty(globalThis, 'window', {
    value: { localStorage: storage },
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'localStorage', {
    value: storage,
    configurable: true,
    writable: true,
  });
  setPersistenceModeOverrideForTests('demo_local');
  await clinicStoreRepository.resetDemoStore();
}

test('I013-01: Supports configurable operational roles (owner, administrator, healthcare professional, receptionist, assistant, financial operator) and granular module x operation matrix with strict domain separation', () => {
  const expectedProfiles = [
    'owner',
    'administrator',
    'healthcare_professional',
    'receptionist',
    'assistant',
    'financial_operator',
  ] as const;

  assert.equal(ALL_CONFIGURABLE_ROLE_PROFILES.length, expectedProfiles.length);
  for (const code of expectedProfiles) {
    assert.ok(CONFIGURABLE_ROLE_PROFILES[code], `Profile ${code} must be defined`);
  }

  // All 7 operation categories exist in matrix
  assert.deepEqual(RBAC_OPERATION_CATEGORIES, [
    'view',
    'create',
    'edit',
    'finalize',
    'cancel',
    'export',
    'administer',
  ]);
  assert.ok(GRANULAR_MODULE_OPERATION_MATRIX.length >= 10);

  // Domain separation: Receptionist, Assistant, Financial Operator, and Owner/Admin WITHOUT clinical link
  // MUST NOT have clinical record access
  for (const nonClinical of ['owner', 'administrator', 'receptionist', 'assistant', 'financial_operator'] as const) {
    const perms = resolvePermissionsForConfigurableProfile({
      profileCode: nonClinical,
      hasClinicalCareLink: false,
    });
    const matrix = evaluateModuleOperationMatrix(perms);
    assert.equal(
      matrix.clinical_records.view,
      false,
      `${nonClinical} without clinical care link must NOT view clinical records`
    );
    assert.equal(
      matrix.clinical_records.finalize,
      false,
      `${nonClinical} without clinical care link must NOT finalize clinical records`
    );
  }

  // Owner WITH explicit clinical care link gets clinical + governance
  const clinicalOwnerPerms = resolvePermissionsForConfigurableProfile({
    profileCode: 'owner',
    hasClinicalCareLink: true,
  });
  const clinicalOwnerMatrix = evaluateModuleOperationMatrix(clinicalOwnerPerms);
  assert.equal(clinicalOwnerMatrix.clinical_records.view, true);
  assert.equal(clinicalOwnerMatrix.team.administer, true);

  // Healthcare professional has clinical access, NO finance/administer permissions
  const profPerms = resolvePermissionsForConfigurableProfile({
    profileCode: 'healthcare_professional',
  });
  const profMatrix = evaluateModuleOperationMatrix(profPerms);
  assert.equal(profMatrix.clinical_records.view, true);
  assert.equal(profMatrix.clinical_records.finalize, true);
  assert.equal(profMatrix.finance.view, false);
  assert.equal(profMatrix.team.administer, false);

  // Assistant has operational/agenda/inventory support, NO clinical records, NO finance, NO admin
  const assistantPerms = resolvePermissionsForConfigurableProfile({
    profileCode: 'assistant',
  });
  const assistantMatrix = evaluateModuleOperationMatrix(assistantPerms);
  assert.equal(assistantMatrix.agenda.view, true);
  assert.equal(assistantMatrix.inventory.view, true);
  assert.equal(assistantMatrix.clinical_records.view, false);
  assert.equal(assistantMatrix.finance.view, false);
  assert.equal(assistantMatrix.team.administer, false);

  // Financial operator has finance/pricing/insurance, NO clinical records, NO admin
  const finPerms = resolvePermissionsForConfigurableProfile({
    profileCode: 'financial_operator',
  });
  const finMatrix = evaluateModuleOperationMatrix(finPerms);
  assert.equal(finMatrix.finance.view, true);
  assert.equal(finMatrix.finance.cancel, true);
  assert.equal(finMatrix.clinical_records.view, false);
  assert.equal(finMatrix.team.administer, false);

  // Simulated vs production authorization notices are explicit and distinct
  assert.match(AUTHORIZATION_ENVIRONMENT_NOTICES.demoLocalSimulated, /simulada/i);
  assert.match(AUTHORIZATION_ENVIRONMENT_NOTICES.backendServerEnforced, /servidor/i);
});

test('I013-02: Enforces direct URL route permissions and blocks unauthorized service calls & manipulated identifiers', async () => {
  await resetTestStore();

  const receptionistPerms = resolvePermissionsForConfigurableProfile({ profileCode: 'receptionist' });
  const financialPerms = resolvePermissionsForConfigurableProfile({ profileCode: 'financial_operator' });
  const profPerms = resolvePermissionsForConfigurableProfile({ profileCode: 'healthcare_professional' });
  const adminNoClinicalPerms = resolvePermissionsForConfigurableProfile({
    profileCode: 'administrator',
    hasClinicalCareLink: false,
  });

  // Direct URL navigation checks
  assert.equal(evaluateRouteAccess('/prontuarios', receptionistPerms).allowed, false);
  assert.equal(evaluateRouteAccess('/prontuarios', financialPerms).allowed, false);
  assert.equal(evaluateRouteAccess('/prontuarios', adminNoClinicalPerms).allowed, false);
  assert.equal(evaluateRouteAccess('/prontuarios', profPerms).allowed, true);

  assert.equal(evaluateRouteAccess('/financeiro', profPerms).allowed, false);
  assert.equal(evaluateRouteAccess('/financeiro/contas-receber', receptionistPerms).allowed, false);
  assert.equal(evaluateRouteAccess('/financeiro/contas-receber', financialPerms).allowed, true);

  assert.equal(evaluateRouteAccess('/configuracoes', profPerms).allowed, false);
  assert.equal(evaluateRouteAccess('/configuracoes', receptionistPerms).allowed, false);
  assert.equal(evaluateRouteAccess('/configuracoes', adminNoClinicalPerms).allowed, true);

  assert.equal(evaluateRouteAccess('/seguranca/auditoria', receptionistPerms).allowed, false);
  assert.equal(evaluateRouteAccess('/seguranca/auditoria', adminNoClinicalPerms).allowed, true);

  // Service-level permission denial
  const deniedProfCreate = await teamService.createExtendedProfessional({
    name: 'Profissional Não Autorizado',
    profession: 'Dentista',
    specialties: ['Clínica Geral'],
    council: 'CRO',
    registrationNumber: 'CRO-AL 99999',
    phone: '(82) 99999-1111',
    email: 'nao.autorizado@example.com',
    linkType: 'outro',
    startDate: '2026-01-10',
    effectivePermissions: receptionistPerms,
  });
  assert.equal(deniedProfCreate.ok, false);
  assert.match(deniedProfCreate.error ?? '', /Permissão insuficiente/i);

  // Manipulated cross-org identifier rejection on location assignment and tasks
  const store = (await clinicStoreRepository.getStore()).data!;
  const prof = store.professionals[0];
  const manipulatedLocationAssign = await organizationService.assignProfessionalServiceLocations({
    professionalId: prof.id,
    serviceLocationIds: ['00000000-0000-4000-8000-999999999999'],
    effectivePermissions: adminNoClinicalPerms,
  });
  assert.equal(manipulatedLocationAssign.ok, false);
  assert.match(manipulatedLocationAssign.error ?? '', /não encontrado na organização ativa/i);

  const manipulatedTask = await teamService.createInternalTask({
    category: 'operacional',
    title: 'Tarefa com responsável de outra organização',
    description: 'Tentativa com ID manipulado.',
    responsibleKind: 'professional',
    responsibleId: '00000000-0000-4000-8000-888888888888',
    responsibleName: 'Inexistente',
    dueDate: '2026-12-30',
    priority: 'media',
    effectivePermissions: adminNoClinicalPerms,
  });
  assert.equal(manipulatedTask.ok, false);
  assert.match(manipulatedTask.error ?? '', /não encontrado na organização ativa/i);
});

test('I013-03: Prevents privilege escalation, self-assignment of administrative privileges, and removal/deactivation of last organization admin (domain + server)', async () => {
  // 1. Domain validation: self-assignment of admin privileges blocked even if actor has permissions
  const selfEscalation = validateSelfPrivilegeAssignment({
    actorUserId: 'user-1',
    targetUserId: 'user-1',
    currentRoleCode: 'manager',
    nextRoleCode: 'org_admin',
  });
  assert.equal(selfEscalation.allowed, false);
  assert.equal(selfEscalation.reasonCode, 'SELF_PRIVILEGE_ASSIGNMENT_BLOCKED');

  // Privilege escalation via teamService governance check
  const escalated = teamService.validateOrganizationMemberRoleChange({
    actorUserId: 'user-rec',
    actorPermissions: ROLE_CATALOG.receptionist.basePermissions,
    targetUserId: 'user-target',
    currentRoleCode: 'receptionist',
    nextRoleCode: 'org_admin',
    targetHasClinicalCareLink: false,
    targetCurrentlyActive: true,
    nextActive: true,
    activeOrgAdminsCount: 2,
  });
  assert.equal(escalated.allowed, false);
  assert.equal(escalated.reasonCode, 'PRIVILEGE_ESCALATION_BLOCKED');

  // Last active org admin cannot be deactivated or demoted
  const lastAdminDemote = validateNotRemovingLastOrgAdmin({
    activeOrgAdminsCount: 1,
    targetCurrentlyActiveOrgAdmin: true,
    nextRoleCode: 'manager',
    nextActive: true,
  });
  assert.equal(lastAdminDemote.allowed, false);

  const lastAdminDeactivate = validateNotRemovingLastOrgAdmin({
    activeOrgAdminsCount: 1,
    targetCurrentlyActiveOrgAdmin: true,
    nextRoleCode: 'org_admin',
    nextActive: false,
  });
  assert.equal(lastAdminDeactivate.allowed, false);

  // 2. Real Server AuthService verification: self-assignment blocked (HTTP 403), last-admin blocked (HTTP 409),
  //    deactivating a secondary user revokes all their active sessions and logs audit events.
  const store = new InMemoryAuthStore();
  const logger = createLogger('error');
  const authService = new AuthService({ store, logger });

  const orgId = '00000000-0000-4000-8000-000000000101';
  const clinicId = '00000000-0000-4000-8000-000000000201';
  const adminUserId = '00000000-0000-4000-8000-000000000301';
  const managerUserId = '00000000-0000-4000-8000-000000000302';
  const adminMembershipId = '00000000-0000-4000-8000-000000000401';
  const managerMembershipId = '00000000-0000-4000-8000-000000000402';
  const nowIso = new Date().toISOString();
  const pwdHash = await hashPassword('ClinorbeTest#2026');

  store.seedUser({
    id: adminUserId,
    name: 'Admin Demo',
    emailNormalized: 'admin.i013@example.com',
    authIdentifier: 'admin.i013@example.com',
    passwordHash: pwdHash,
    accountStatus: 'active',
    emailVerified: true,
    mfaEnabled: false,
    mfaMethod: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  });
  store.seedUser({
    id: managerUserId,
    name: 'Gerente Demo',
    emailNormalized: 'manager.i013@example.com',
    authIdentifier: 'manager.i013@example.com',
    passwordHash: pwdHash,
    accountStatus: 'active',
    emailVerified: true,
    mfaEnabled: false,
    mfaMethod: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  });
  store.seedMembership({
    id: adminMembershipId,
    organizationId: orgId,
    organizationName: 'Org I013 Demo',
    organizationSlug: 'org-i013-demo',
    userId: adminUserId,
    roleCode: 'org_admin',
    membershipStatus: 'active',
    hasClinicalCareLink: false,
    clinicScopeIds: [clinicId],
    createdAt: nowIso,
    updatedAt: nowIso,
  });
  store.seedMembership({
    id: managerMembershipId,
    organizationId: orgId,
    organizationName: 'Org I013 Demo',
    organizationSlug: 'org-i013-demo',
    userId: managerUserId,
    roleCode: 'manager',
    membershipStatus: 'active',
    hasClinicalCareLink: false,
    clinicScopeIds: [clinicId],
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  const adminLogin = await authService.login({
    email: 'admin.i013@example.com',
    password: 'ClinorbeTest#2026',
    correlationId: 'corr-admin-login',
  });
  const managerLogin = await authService.login({
    email: 'manager.i013@example.com',
    password: 'ClinorbeTest#2026',
    correlationId: 'corr-manager-login',
  });

  const adminCtx = (await authService.resolveSession(adminLogin.rawSessionToken))!;
  const managerCtx = (await authService.resolveSession(managerLogin.rawSessionToken))!;
  assert.ok(adminCtx && managerCtx);

  // Manager attempting self-elevation to org_admin -> HTTP 403 SELF_PRIVILEGE_ASSIGNMENT_BLOCKED
  await assert.rejects(
    () =>
      authService.updateMembershipRole(managerCtx, managerMembershipId, {
        roleCode: 'org_admin',
        correlationId: 'corr-self-elevate',
      }),
    (err: unknown) => {
      const e = err as { statusCode?: number; message?: string };
      assert.equal(e.statusCode, 403);
      assert.match(e.message ?? '', /autoatribuir/i);
      return true;
    }
  );

  // Admin attempting to deactivate the last active org_admin -> HTTP 409 LAST_ORG_ADMIN_PROTECTED
  await assert.rejects(
    () =>
      authService.updateMembershipRole(adminCtx, adminMembershipId, {
        roleCode: 'org_admin',
        membershipStatus: 'inactive',
        correlationId: 'corr-last-admin',
      }),
    (err: unknown) => {
      const e = err as { statusCode?: number };
      assert.equal(e.statusCode, 409);
      return true;
    }
  );

  // Admin deactivates manager -> succeeds AND immediately revokes manager's active session
  const deactivated = await authService.updateMembershipRole(adminCtx, managerMembershipId, {
    roleCode: 'manager',
    membershipStatus: 'inactive',
    correlationId: 'corr-deactivate-manager',
  });
  assert.equal(deactivated.membershipStatus, 'inactive');

  const managerSessionAfter = await authService.resolveSession(managerLogin.rawSessionToken);
  assert.equal(managerSessionAfter, null, 'Deactivating a user must immediately revoke active sessions');

  // Audit events recorded for self-assignment denial, last-admin protection, and deactivation
  const auditEvents = await authService.listSecurityEvents(adminCtx, 50);
  assert.equal(
    auditEvents.some((e) => e.reasonCode === 'SELF_PRIVILEGE_ASSIGNMENT_BLOCKED' && e.outcome === 'denied'),
    true
  );
  assert.equal(
    auditEvents.some((e) => e.reasonCode === 'LAST_ORG_ADMIN_PROTECTED' && e.outcome === 'denied'),
    true
  );
  assert.equal(
    auditEvents.some((e) => e.operation === 'rbac.membership.update' && e.outcome === 'allowed'),
    true
  );
});

test('I013-04: Supports user/professional deactivation and reactivation while preserving 100% of historical clinical/document authorship', async () => {
  await resetTestStore();

  const initialStore = (await clinicStoreRepository.getStore()).data!;
  const prof = initialStore.professionals[0];
  const initialNoteIds = initialStore.clinicalNotes
    .filter((n) => n.professionalId === prof.id)
    .map((n) => n.id);
  const initialDocIds = initialStore.clinicalDocuments
    .filter((d) => d.professionalId === prof.id)
    .map((d) => d.id);
  const adminPerms = ROLE_CATALOG.org_admin.basePermissions;

  // Deactivate professional link
  const termRes = await teamService.terminateOrSuspendProfessionalLink({
    professionalId: prof.id,
    nextStatus: 'suspenso',
    endDate: '2026-12-05',
    reason: 'Afastamento temporário programado.',
    effectivePermissions: adminPerms,
  });
  assert.equal(termRes.ok, true, termRes.error);

  const afterSuspend = (await clinicStoreRepository.getStore()).data!;
  const suspendedProf = afterSuspend.professionals.find((p) => p.id === prof.id)!;
  assert.equal(suspendedProf.active, false);

  // Historical clinical notes and documents authored by this professional remain 100% preserved
  const afterNoteIds = afterSuspend.clinicalNotes
    .filter((n) => n.professionalId === prof.id)
    .map((n) => n.id);
  const afterDocIds = afterSuspend.clinicalDocuments
    .filter((d) => d.professionalId === prof.id)
    .map((d) => d.id);
  assert.deepEqual(afterNoteIds, initialNoteIds);
  assert.deepEqual(afterDocIds, initialDocIds);

  // Inactive professional cannot receive new operational task assignments
  const taskToInactive = await teamService.createInternalTask({
    category: 'operacional',
    title: 'Tarefa para profissional suspenso',
    description: 'Deve ser bloqueada enquanto inativo.',
    responsibleKind: 'professional',
    responsibleId: prof.id,
    responsibleName: prof.name,
    dueDate: '2026-12-20',
    priority: 'alta',
    effectivePermissions: adminPerms,
  });
  assert.equal(taskToInactive.ok, false);
  assert.match(taskToInactive.error ?? '', /inativo ou desligado/i);

  // Reactivate professional -> active again, historical authorship preserved, can receive assignments again
  const reactivateRes = await teamService.reactivateProfessionalLink({
    professionalId: prof.id,
    reason: 'Retorno às atividades.',
    effectivePermissions: adminPerms,
  });
  assert.equal(reactivateRes.ok, true, reactivateRes.error);
  assert.equal(reactivateRes.data!.professional.active, true);
  assert.equal(reactivateRes.data!.link.status, 'ativo');
});

test('I013-05: Supports multi-location professionals distinguishing owned clinics vs external partner clinics, authorized operational assignments, and backup/restore compatibility', async () => {
  await resetTestStore();

  const adminPerms = ROLE_CATALOG.org_admin.basePermissions;
  const store = (await clinicStoreRepository.getStore()).data!;
  const prof = store.professionals[0];
  const activePatient = store.patients.find((p) => p.status === 'active')!;

  // Create one owned clinic location and one external partner clinic location
  const ownedRes = await organizationService.createServiceLocation({
    ownership: 'unidade_propria',
    kind: 'unidade_propria',
    name: 'Unidade Própria Centro I013',
    specialties: ['Odontologia Clínica'],
    linkedProfessionalIds: [],
  });
  assert.equal(ownedRes.ok, true, ownedRes.error);

  const partnerRes = await organizationService.createServiceLocation({
    ownership: 'local_externo',
    kind: 'clinica_parceira',
    name: 'Clínica Parceira Externa I013',
    specialties: ['Cirurgia Oral'],
    linkedProfessionalIds: [],
  });
  assert.equal(partnerRes.ok, true, partnerRes.error);

  const ownedClass = classifyServiceLocationGovernance(ownedRes.data!);
  const partnerClass = classifyServiceLocationGovernance(partnerRes.data!);
  assert.equal(ownedClass.isOwnedClinic, true);
  assert.equal(ownedClass.isExternalPartnerClinic, false);
  assert.equal(partnerClass.isOwnedClinic, false);
  assert.equal(partnerClass.isExternalPartnerClinic, true);
  assert.equal(partnerClass.isolatesRecordsFromExternalOwner, true);

  // Assign professional across BOTH owned clinic and external partner clinic
  const assignRes = await organizationService.assignProfessionalServiceLocations({
    professionalId: prof.id,
    serviceLocationIds: [ownedRes.data!.id, partnerRes.data!.id],
    effectivePermissions: adminPerms,
  });
  assert.equal(assignRes.ok, true, assignRes.error);
  assert.equal(assignRes.data!.ownedClinicCount, 1);
  assert.equal(assignRes.data!.externalPartnerLocationCount, 1);

  // Create a third unassigned partner location -> professional must be rejected when assigned there
  const unassignedPartnerRes = await organizationService.createServiceLocation({
    ownership: 'local_externo',
    kind: 'hospital',
    name: 'Hospital Parceiro Não Autorizado I013',
    specialties: ['Cirurgia'],
    linkedProfessionalIds: [],
  });
  assert.equal(unassignedPartnerRes.ok, true);

  const updatedStore = (await clinicStoreRepository.getStore()).data!;
  const profProfile = (updatedStore.professionalExtendedProfiles ?? []).find(
    (ep) => ep.professionalId === prof.id
  );
  const updatedOwned = (updatedStore.serviceLocations ?? []).find((l) => l.id === ownedRes.data!.id)!;
  const updatedUnassigned = (updatedStore.serviceLocations ?? []).find(
    (l) => l.id === unassignedPartnerRes.data!.id
  )!;

  const validAssignment = validateAuthorizedOperationalAssignment({
    activeOrganizationId: updatedStore.selectedOrganizationId,
    activeClinicId: updatedStore.selectedClinicId,
    professional: prof,
    professionalExtendedProfile: profProfile,
    patient: activePatient,
    serviceLocation: updatedOwned,
    requireActivePatient: true,
  });
  assert.equal(validAssignment.valid, true);

  const unauthorizedLocationAssignment = validateAuthorizedOperationalAssignment({
    activeOrganizationId: updatedStore.selectedOrganizationId,
    activeClinicId: updatedStore.selectedClinicId,
    professional: prof,
    professionalExtendedProfile: profProfile,
    patient: activePatient,
    serviceLocation: updatedUnassigned,
    requireActivePatient: true,
  });
  assert.equal(unauthorizedLocationAssignment.valid, false);
  if (!unauthorizedLocationAssignment.valid) {
    assert.equal(
      unauthorizedLocationAssignment.reasonCode,
      'PROFESSIONAL_NOT_AUTHORIZED_FOR_LOCATION'
    );
  }

  // Task assignment to authorized location succeeds; to unauthorized location fails
  const okTask = await teamService.createInternalTask({
    category: 'operacional',
    title: 'Preparação de sala autorizada',
    description: 'Local vinculado ao profissional.',
    responsibleKind: 'professional',
    responsibleId: prof.id,
    responsibleName: prof.name,
    serviceLocationId: ownedRes.data!.id,
    dueDate: '2026-12-28',
    priority: 'media',
    effectivePermissions: adminPerms,
  });
  assert.equal(okTask.ok, true, okTask.error);

  const blockedTask = await teamService.createInternalTask({
    category: 'operacional',
    title: 'Tarefa em hospital não autorizado',
    description: 'Deve ser rejeitada pela regra de escopo multi-local.',
    responsibleKind: 'professional',
    responsibleId: prof.id,
    responsibleName: prof.name,
    serviceLocationId: unassignedPartnerRes.data!.id,
    dueDate: '2026-12-28',
    priority: 'media',
    effectivePermissions: adminPerms,
  });
  assert.equal(blockedTask.ok, false);
  assert.match(blockedTask.error ?? '', /não está autorizado a atuar neste local/i);

  // Verify privilege grant utility rejects non-managers
  const deniedGrant = validatePrivilegeGrant({
    actorPermissions: resolveEffectivePermissions({ roleCode: 'receptionist' }),
    requestedPermissions: ['users.manage'],
  });
  assert.equal(deniedGrant.allowed, false);

  // Backup/restore referential integrity preserved
  const finalStore = (await clinicStoreRepository.getStore()).data!;
  assert.equal(finalStore.schemaVersion, DATA_SCHEMA_VERSION);
  const roundtrip = JSON.parse(JSON.stringify(finalStore)) as StorageSchemaV1;
  const integrity = validateStoreReferentialIntegrity(roundtrip);
  assert.equal(integrity.valid, true, `Store integrity failed: ${integrity.errors.join('; ')}`);
});
