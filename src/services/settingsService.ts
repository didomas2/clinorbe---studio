import { isBackendPersistenceMode } from '@/src/lib/persistenceMode';
import { clinicStoreRepository } from '@/src/repositories/persistenceAdapter';
import { Clinic, EntityId, Professional, RepositoryResult } from '@/src/types/models';

export interface ClinicSettingsInput {
  name: string;
  tradeName: string;
  phone: string;
  email: string;
  address: string;
  businessHours: string;
  timezone: string;
}

export interface ProfessionalSettingsInput {
  name: string;
  category: string;
  specialty: string;
  council: string;
  registrationNumber: string;
  phone: string;
  email: string;
}

export const settingsService = {
  async updateClinicSettings(
    clinicId: EntityId,
    input: ClinicSettingsInput
  ): Promise<RepositoryResult<Clinic>> {
    if (!input.name.trim() || !input.tradeName.trim()) {
      return { ok: false, error: 'Nome da clínica e nome fantasia são obrigatórios.' };
    }

    if (isBackendPersistenceMode()) {
      return {
        ok: false,
        error:
          'Fluxo incompleto no modo backend: a leitura de clínicas já usa a API REST v1, mas a edição via API ainda não foi implementada. Nenhum dado foi gravado em LocalStorage.',
      };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const existing = store.clinics.find((c) => c.id === clinicId);
    if (!existing) {
      return { ok: false, error: 'Clínica não encontrada.' };
    }

    const updated: Clinic = {
      ...existing,
      name: input.name.trim(),
      tradeName: input.tradeName.trim(),
      phone: input.phone.trim(),
      email: input.email.trim(),
      address: input.address.trim(),
      businessHours: input.businessHours.trim(),
      timezone: input.timezone,
      updatedAt: new Date().toISOString(),
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      clinics: store.clinics.map((c) => (c.id === clinicId ? updated : c)),
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: updated };
  },

  async updateProfessionalSettings(
    professionalId: EntityId,
    input: ProfessionalSettingsInput
  ): Promise<RepositoryResult<Professional>> {
    if (!input.name.trim() || !input.category.trim() || !input.specialty.trim()) {
      return {
        ok: false,
        error: 'Nome, categoria profissional e especialidade são obrigatórios.',
      };
    }

    if (isBackendPersistenceMode()) {
      return {
        ok: false,
        error:
          'Fluxo incompleto no modo backend: a leitura de profissionais já usa a API REST v1, mas a edição via API ainda não foi implementada. Nenhum dado foi gravado em LocalStorage.',
      };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const existing = store.professionals.find((p) => p.id === professionalId);
    if (!existing) {
      return { ok: false, error: 'Profissional não encontrado.' };
    }

    const updated: Professional = {
      ...existing,
      name: input.name.trim(),
      category: input.category.trim(),
      specialty: input.specialty.trim(),
      council: input.council.trim(),
      registrationNumber: input.registrationNumber.trim(),
      phone: input.phone.trim(),
      email: input.email.trim(),
      updatedAt: new Date().toISOString(),
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      professionals: store.professionals.map((p) =>
        p.id === professionalId ? updated : p
      ),
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: updated };
  },
};
