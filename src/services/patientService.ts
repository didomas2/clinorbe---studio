import {
  PatientInput,
  QuickPatientInput,
  buildPatientInputFromQuickInput,
  evaluatePatientRegistrationCompleteness,
  findDuplicateCpfConflict,
  generateNextPatientInternalCode,
  matchesPatientSearch,
  validatePatientInput,
} from '@/src/domain/patientValidation';
import { isValidEntityId } from '@/src/domain/validation/centralValidationRules';
import { generateUuid } from '@/src/lib/uuid';
import { clinicStoreRepository } from '@/src/repositories/persistenceAdapter';
import {
  PatientQueryParams,
  VerticalSlicePaginatedResult,
  verticalSliceAdapter,
} from '@/src/services/verticalSliceAdapter';
import {
  EntityId,
  Patient,
  PatientGuardianHistoryEntry,
  RepositoryResult,
  StorageSchemaV1,
} from '@/src/types/models';

function validateActivePatientScope(store: StorageSchemaV1): string | null {
  if (!isValidEntityId(store.selectedOrganizationId) || !isValidEntityId(store.selectedClinicId)) {
    return 'Contexto ativo de organização ou clínica inválido.';
  }
  const activeOrg = store.organizations.find((o) => o.id === store.selectedOrganizationId);
  if (!activeOrg) {
    return 'Organização ativa não encontrada no contexto autorizado.';
  }
  const activeClinic = store.clinics.find(
    (c) => c.id === store.selectedClinicId && c.organizationId === activeOrg.id
  );
  if (!activeClinic) {
    return 'Clínica ativa não encontrada ou incompatível com a organização autorizada.';
  }
  return null;
}

function validateOptionalReferenceProfessional(
  store: StorageSchemaV1,
  referenceProfessionalId: EntityId | undefined
): string | null {
  if (referenceProfessionalId === undefined || referenceProfessionalId === '') {
    return null;
  }
  if (!isValidEntityId(referenceProfessionalId)) {
    return 'Identificador do profissional de referência inválido.';
  }
  const professional = store.professionals.find((p) => p.id === referenceProfessionalId);
  if (!professional) {
    return 'Profissional de referência não encontrado.';
  }
  if (
    professional.organizationId !== store.selectedOrganizationId ||
    professional.clinicId !== store.selectedClinicId
  ) {
    return 'O profissional de referência não pertence à organização/clínica ativa.';
  }
  return null;
}

function validateOptionalAcquisitionChannel(
  store: StorageSchemaV1,
  acquisitionChannelId: EntityId | undefined
): { error: string | null; channelName?: string } {
  if (acquisitionChannelId === undefined || acquisitionChannelId === '') {
    return { error: null };
  }
  if (!isValidEntityId(acquisitionChannelId)) {
    return { error: 'Identificador do canal de aquisição inválido.' };
  }
  const channel = (store.crmAcquisitionChannels ?? []).find(
    (c) => c.id === acquisitionChannelId
  );
  if (!channel) {
    return { error: 'Canal de aquisição informado não encontrado.' };
  }
  if (channel.organizationId !== store.selectedOrganizationId) {
    return {
      error: 'O canal de aquisição informado não pertence à organização ativa autorizada.',
    };
  }
  return { error: null, channelName: channel.name };
}

export const patientService = {
  async queryPatients(
    params: PatientQueryParams = {}
  ): Promise<RepositoryResult<VerticalSlicePaginatedResult<Patient>>> {
    if (verticalSliceAdapter.isBackendActive()) {
      return verticalSliceAdapter.queryPatients(params);
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error ?? 'Falha ao acessar o armazenamento local.' };
    }
    const store = storeRes.data;
    const statusFilter = params.status ?? 'all';
    const completenessFilter = params.completeness ?? 'all';
    const search = params.search ?? '';
    const sortBy = params.sortBy ?? 'full_name';
    const sortOrder = params.sortOrder ?? 'asc';
    const page = Math.max(1, params.page ?? 1);
    const pageSize = Math.max(1, Math.min(100, params.pageSize ?? 20));

    const filtered = store.patients
      .filter((p) => {
        if (
          p.organizationId !== store.selectedOrganizationId ||
          p.clinicId !== store.selectedClinicId
        ) {
          return false;
        }
        if (statusFilter !== 'all' && p.status !== statusFilter) return false;
        if (completenessFilter !== 'all') {
          const evalComp = evaluatePatientRegistrationCompleteness(p);
          if (evalComp.status !== completenessFilter) return false;
        }
        return matchesPatientSearch(p, search);
      })
      .sort((a, b) => {
        const cmp =
          sortBy === 'created_at'
            ? a.createdAt.localeCompare(b.createdAt)
            : a.fullName.localeCompare(b.fullName, 'pt-BR');
        return sortOrder === 'desc' ? -cmp : cmp;
      });

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * pageSize;

    return {
      ok: true,
      data: {
        items: filtered.slice(start, start + pageSize),
        page: safePage,
        pageSize,
        total,
        totalPages,
        source: 'demo_local',
      },
    };
  },

  async getPatientById(patientId: EntityId): Promise<RepositoryResult<Patient>> {
    if (!isValidEntityId(patientId)) {
      return { ok: false, error: 'Identificador de paciente inválido.' };
    }
    if (verticalSliceAdapter.isBackendActive()) {
      return verticalSliceAdapter.getPatientById(patientId);
    }
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error ?? 'Falha ao acessar o armazenamento local.' };
    }
    const store = storeRes.data;
    const scopeError = validateActivePatientScope(store);
    if (scopeError) {
      return { ok: false, error: scopeError };
    }
    const found = store.patients.find(
      (p) =>
        p.id === patientId &&
        p.organizationId === store.selectedOrganizationId &&
        p.clinicId === store.selectedClinicId
    );
    if (!found) {
      return { ok: false, error: 'Paciente não encontrado.' };
    }
    return { ok: true, data: found };
  },

  async createQuickPatient(input: QuickPatientInput): Promise<RepositoryResult<Patient>> {
    return this.createPatient(buildPatientInputFromQuickInput(input));
  },

  async createPatient(input: PatientInput): Promise<RepositoryResult<Patient>> {
    const errors = validatePatientInput(input);
    const firstError = Object.values(errors)[0];
    if (firstError) {
      return { ok: false, error: firstError };
    }

    if (verticalSliceAdapter.isBackendActive()) {
      return verticalSliceAdapter.createPatient(input);
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error ?? 'Falha ao acessar o armazenamento local.' };
    }
    const store = storeRes.data;
    const scopeError = validateActivePatientScope(store);
    if (scopeError) {
      return { ok: false, error: scopeError };
    }
    const refProfError = validateOptionalReferenceProfessional(
      store,
      input.referenceProfessionalId
    );
    if (refProfError) {
      return { ok: false, error: refProfError };
    }
    const channelCheck = validateOptionalAcquisitionChannel(store, input.acquisitionChannelId);
    if (channelCheck.error) {
      return { ok: false, error: channelCheck.error };
    }

    const cpfConflict = findDuplicateCpfConflict(
      input.cpf,
      store.patients,
      store.selectedOrganizationId
    );
    if (cpfConflict?.blocking) {
      return {
        ok: false,
        error: `Já existe um paciente cadastrado com este CPF nesta organização (${cpfConflict.conflictPatient.fullName} — ${cpfConflict.conflictPatient.internalCode}). Selecione o cadastro existente ou verifique o documento informado.`,
      };
    }

    const now = new Date().toISOString();

    const normalizedContacts = (input.contactsGuardians ?? []).map((c) => ({
      ...c,
      id: c.id || generateUuid(),
      name: c.name.trim(),
      relationship: c.relationship.trim(),
      phone: c.phone.trim(),
      email: c.email?.trim() || undefined,
      notes: c.notes?.trim() || undefined,
    }));

    const firstLegal = normalizedContacts.find((c) => c.isLegalGuardian);
    const guardianName = input.guardianName?.trim() || firstLegal?.name || '';
    const guardianContact = input.guardianContact?.trim() || firstLegal?.phone || '';
    const cleanBirthDate = input.birthDate?.trim() || undefined;
    const resolvedOrigin = input.origin?.trim() || channelCheck.channelName || undefined;

    const draftPatient: Patient = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      internalCode: generateNextPatientInternalCode(store.patients),
      fullName: input.fullName.trim(),
      socialName: input.socialName?.trim() || undefined,
      ...(cleanBirthDate ? { birthDate: cleanBirthDate } : {}),
      sex: input.sex || 'nao_informar',
      phone: input.phone.trim(),
      secondaryPhone: input.secondaryPhone?.trim() || undefined,
      email: (input.email ?? '').trim(),
      cpf: input.cpf?.trim() ?? '',
      additionalDocument: input.additionalDocument?.trim() || undefined,
      address: input.address?.trim() ?? '',
      emergencyContact: input.emergencyContact?.trim() || undefined,
      contactPreference: input.contactPreference ?? 'nao_informado',
      contactReason: input.contactReason?.trim() || undefined,
      acquisitionChannelId: input.acquisitionChannelId || undefined,
      origin: resolvedOrigin,
      referral: input.referral?.trim() || undefined,
      referenceProfessionalId: input.referenceProfessionalId || undefined,
      insuranceName: input.insuranceName?.trim() || undefined,
      guardianName,
      guardianContact,
      contactsGuardians: normalizedContacts,
      administrativeNotes: input.administrativeNotes?.trim() ?? '',
      status: input.status || 'active',
      createdAt: now,
      updatedAt: now,
    };

    const completeness = evaluatePatientRegistrationCompleteness(draftPatient);
    const newPatient: Patient = {
      ...draftPatient,
      registrationCompleteness: completeness.status,
    };

    const nextStore: StorageSchemaV1 = {
      ...store,
      patients: [newPatient, ...store.patients],
    };
    const saveRes = await clinicStoreRepository.saveStore(nextStore);
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error ?? 'Falha ao persistir o cadastro do paciente.' };
    }
    return { ok: true, data: newPatient };
  },

  async updatePatient(
    patientId: EntityId,
    input: PatientInput,
    expectedRowVersion?: number
  ): Promise<RepositoryResult<Patient>> {
    if (!isValidEntityId(patientId)) {
      return { ok: false, error: 'Identificador de paciente inválido.' };
    }
    const errors = validatePatientInput(input);
    const firstError = Object.values(errors)[0];
    if (firstError) {
      return { ok: false, error: firstError };
    }

    if (verticalSliceAdapter.isBackendActive()) {
      return verticalSliceAdapter.updatePatient(patientId, input, expectedRowVersion);
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error ?? 'Falha ao acessar o armazenamento local.' };
    }
    const store = storeRes.data;
    const scopeError = validateActivePatientScope(store);
    if (scopeError) {
      return { ok: false, error: scopeError };
    }

    const existing = store.patients.find((p) => p.id === patientId);
    if (!existing) {
      return { ok: false, error: 'Paciente não encontrado.' };
    }
    if (
      existing.organizationId !== store.selectedOrganizationId ||
      existing.clinicId !== store.selectedClinicId
    ) {
      return {
        ok: false,
        error:
          'Acesso negado: o paciente não pertence à organização ou clínica ativa autorizada.',
      };
    }

    const refProfError = validateOptionalReferenceProfessional(
      store,
      input.referenceProfessionalId
    );
    if (refProfError) {
      return { ok: false, error: refProfError };
    }
    const channelCheck = validateOptionalAcquisitionChannel(store, input.acquisitionChannelId);
    if (channelCheck.error) {
      return { ok: false, error: channelCheck.error };
    }

    const cpfConflict = findDuplicateCpfConflict(
      input.cpf,
      store.patients,
      store.selectedOrganizationId,
      existing.id
    );
    if (cpfConflict?.blocking) {
      return {
        ok: false,
        error: `Já existe outro paciente cadastrado com este CPF nesta organização (${cpfConflict.conflictPatient.fullName} — ${cpfConflict.conflictPatient.internalCode}). Não é permitido duplicar CPF na mesma organização.`,
      };
    }

    const normalizedContacts = (input.contactsGuardians ?? []).map((c) => ({
      ...c,
      id: c.id || generateUuid(),
      name: c.name.trim(),
      relationship: c.relationship.trim(),
      phone: c.phone.trim(),
      email: c.email?.trim() || undefined,
      notes: c.notes?.trim() || undefined,
    }));

    const firstLegal = normalizedContacts.find((c) => c.isLegalGuardian);
    const guardianName = input.guardianName?.trim() || firstLegal?.name || '';
    const guardianContact = input.guardianContact?.trim() || firstLegal?.phone || '';

    const now = new Date().toISOString();
    const prevSerialized = JSON.stringify({
      gName: existing.guardianName ?? '',
      gContact: existing.guardianContact ?? '',
      list: (existing.contactsGuardians ?? []).map((c) => ({
        name: c.name,
        relationship: c.relationship,
        phone: c.phone,
        email: c.email ?? '',
        isLegalGuardian: c.isLegalGuardian,
        isFinancialResponsible: c.isFinancialResponsible,
        isPrimaryContact: c.isPrimaryContact,
      })),
    });
    const nextSerialized = JSON.stringify({
      gName: guardianName,
      gContact: guardianContact,
      list: normalizedContacts.map((c) => ({
        name: c.name,
        relationship: c.relationship,
        phone: c.phone,
        email: c.email ?? '',
        isLegalGuardian: c.isLegalGuardian,
        isFinancialResponsible: c.isFinancialResponsible,
        isPrimaryContact: c.isPrimaryContact,
      })),
    });

    const hadPreviousGuardian = Boolean(
      (existing.contactsGuardians && existing.contactsGuardians.length > 0) ||
        existing.guardianName?.trim() ||
        existing.guardianContact?.trim()
    );

    const nextGuardianHistory: PatientGuardianHistoryEntry[] | undefined =
      hadPreviousGuardian && prevSerialized !== nextSerialized
        ? [
            ...(existing.guardianHistory ?? []),
            {
              id: generateUuid(),
              recordedAt: now,
              snapshotGuardians: existing.contactsGuardians ?? [],
              legacyGuardianName: existing.guardianName?.trim() || undefined,
              legacyGuardianContact: existing.guardianContact?.trim() || undefined,
            },
          ]
        : existing.guardianHistory;

    const cleanBirthDate = input.birthDate?.trim() || undefined;
    const resolvedOrigin = input.origin?.trim() || channelCheck.channelName || undefined;

    const draftUpdated: Patient = {
      ...existing,
      id: existing.id,
      organizationId: existing.organizationId,
      clinicId: existing.clinicId,
      internalCode: existing.internalCode,
      createdAt: existing.createdAt,
      fullName: input.fullName.trim(),
      socialName: input.socialName?.trim() || undefined,
      birthDate: cleanBirthDate,
      sex: input.sex || 'nao_informar',
      phone: input.phone.trim(),
      secondaryPhone: input.secondaryPhone?.trim() || undefined,
      email: (input.email ?? '').trim(),
      cpf: input.cpf?.trim() ?? '',
      additionalDocument: input.additionalDocument?.trim() || undefined,
      address: input.address?.trim() ?? '',
      emergencyContact: input.emergencyContact?.trim() || undefined,
      contactPreference: input.contactPreference ?? 'nao_informado',
      contactReason: input.contactReason?.trim() || undefined,
      acquisitionChannelId: input.acquisitionChannelId || undefined,
      origin: resolvedOrigin,
      referral: input.referral?.trim() || undefined,
      referenceProfessionalId: input.referenceProfessionalId || undefined,
      insuranceName: input.insuranceName?.trim() || undefined,
      guardianName,
      guardianContact,
      contactsGuardians: normalizedContacts,
      guardianHistory: nextGuardianHistory,
      administrativeNotes: input.administrativeNotes?.trim() ?? '',
      status: input.status,
      updatedAt: now,
    };

    const completeness = evaluatePatientRegistrationCompleteness(draftUpdated);
    const updated: Patient = {
      ...draftUpdated,
      registrationCompleteness: completeness.status,
    };

    const nextStore: StorageSchemaV1 = {
      ...store,
      patients: store.patients.map((p) =>
        p.id === existing.id &&
        p.organizationId === store.selectedOrganizationId &&
        p.clinicId === store.selectedClinicId
          ? updated
          : p
      ),
    };
    const saveRes = await clinicStoreRepository.saveStore(nextStore);
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error ?? 'Falha ao persistir a atualização do paciente.' };
    }
    return { ok: true, data: updated };
  },

  async togglePatientStatus(
    patientId: EntityId,
    nextStatus: 'active' | 'inactive',
    expectedRowVersion?: number
  ): Promise<RepositoryResult<Patient>> {
    if (!isValidEntityId(patientId)) {
      return { ok: false, error: 'Identificador de paciente inválido.' };
    }
    if (nextStatus !== 'active' && nextStatus !== 'inactive') {
      return { ok: false, error: 'Situação cadastral inválida para o paciente.' };
    }
    if (verticalSliceAdapter.isBackendActive()) {
      return verticalSliceAdapter.togglePatientStatus(patientId, nextStatus, expectedRowVersion);
    }
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error ?? 'Falha ao acessar o armazenamento local.' };
    }
    const store = storeRes.data;
    const scopeError = validateActivePatientScope(store);
    if (scopeError) {
      return { ok: false, error: scopeError };
    }

    const existing = store.patients.find((p) => p.id === patientId);
    if (!existing) {
      return { ok: false, error: 'Paciente não encontrado.' };
    }
    if (
      existing.organizationId !== store.selectedOrganizationId ||
      existing.clinicId !== store.selectedClinicId
    ) {
      return {
        ok: false,
        error:
          'Acesso negado: o paciente não pertence à organização ou clínica ativa autorizada.',
      };
    }

    const updated: Patient = {
      ...existing,
      id: existing.id,
      organizationId: existing.organizationId,
      clinicId: existing.clinicId,
      internalCode: existing.internalCode,
      createdAt: existing.createdAt,
      status: nextStatus,
      updatedAt: new Date().toISOString(),
    };

    const nextStore: StorageSchemaV1 = {
      ...store,
      patients: store.patients.map((p) =>
        p.id === existing.id &&
        p.organizationId === store.selectedOrganizationId &&
        p.clinicId === store.selectedClinicId
          ? updated
          : p
      ),
    };
    const saveRes = await clinicStoreRepository.saveStore(nextStore);
    if (!saveRes.ok) {
      return {
        ok: false,
        error: saveRes.error ?? 'Falha ao persistir a alteração de situação do paciente.',
      };
    }
    return { ok: true, data: updated };
  },
};
