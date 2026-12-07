import React, { useEffect, useState } from 'react';
import { Save, SlidersHorizontal } from 'lucide-react';
import { useSession } from '@/src/app/SessionContext';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { SelectField } from '@/src/components/ui/FormFields';
import {
  findUserWorkspacePreference,
  resolveAuthorizedServiceLocations,
} from '@/src/domain/agendaPreferencesRules';
import { organizationService } from '@/src/services/organizationService';
import type {
  AgendaViewPreference,
  ClinicDataSnapshot,
  UserWorkspacePreference,
} from '@/src/types/models';

interface Props {
  snapshot: ClinicDataSnapshot;
  onRefresh: () => Promise<void>;
}

export function UserPreferencesSection({ snapshot, onRefresh }: Props) {
  const { session, activeProfessional } = useSession();
  const { showToast } = useToast();
  const currentUserId = session?.userId ?? 'demo-user';
  const locations = resolveAuthorizedServiceLocations({
    serviceLocations: snapshot.serviceLocations,
    organizationId: snapshot.selectedOrganizationId,
    clinicId: snapshot.selectedClinicId,
    includeInactive: false,
  });

  const existingPref = findUserWorkspacePreference(
    snapshot.userWorkspacePreferences,
    snapshot.selectedOrganizationId,
    currentUserId
  );

  const [defaultLocationId, setDefaultLocationId] = useState(
    existingPref?.defaultServiceLocationId ?? ''
  );
  const [defaultAgendaView, setDefaultAgendaView] = useState<AgendaViewPreference>(
    existingPref?.defaultAgendaView ?? 'week'
  );
  const [dashboardProfile, setDashboardProfile] = useState<
    NonNullable<UserWorkspacePreference['preferredDashboardProfile']>
  >(existingPref?.preferredDashboardProfile ?? 'gestor');
  const [compactNav, setCompactNav] = useState<boolean>(existingPref?.compactNavigation ?? false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!existingPref) {
      setDefaultLocationId('');
      setDefaultAgendaView('week');
      setDashboardProfile('gestor');
      setCompactNav(false);
      return;
    }
    setDefaultLocationId(existingPref.defaultServiceLocationId ?? '');
    setDefaultAgendaView(existingPref.defaultAgendaView ?? 'week');
    setDashboardProfile(existingPref.preferredDashboardProfile ?? 'gestor');
    setCompactNav(Boolean(existingPref.compactNavigation));
  }, [existingPref]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const res = await organizationService.saveUserWorkspacePreference({
      userId: currentUserId,
      defaultUnitId: snapshot.clinic.id,
      defaultServiceLocationId: defaultLocationId || undefined,
      defaultAgendaView,
      preferredDashboardProfile: dashboardProfile,
      pinnedShortcuts: existingPref?.pinnedShortcuts ?? ['/agenda', '/pacientes', '/organizacao'],
      compactNavigation: compactNav,
    });
    setSaving(false);
    if (!res.ok) {
      showToast({ variant: 'error', title: 'Erro ao salvar preferências', description: res.error });
      return;
    }
    await onRefresh();
    showToast({
      variant: 'success',
      title: 'Preferências individuais salvas',
      description: 'Alterações aplicadas exclusivamente ao seu usuário sem afetar outros membros.',
    });
  };

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="w-4 h-4 text-[#24677D]" />
          <h2 className="text-sm font-semibold text-[#142D40]">
            Preferências Individuais do Usuário ({activeProfessional?.name ?? currentUserId})
          </h2>
        </div>
        <span className="text-[11px] text-[#64748B]">
          Isoladas por usuário — nunca alteram a configuração de outros membros da organização.
        </span>
      </div>

      <form onSubmit={(e) => void handleSave(e)} className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <SelectField
          label="Local de atendimento padrão"
          value={defaultLocationId}
          onChange={(e) => setDefaultLocationId(e.target.value)}
          options={[
            { value: '', label: 'Todos os locais' },
            ...locations.map((l) => ({ value: l.id, label: l.name })),
          ]}
        />
        <SelectField
          label="Visualização padrão da Agenda"
          value={defaultAgendaView}
          onChange={(e) => setDefaultAgendaView(e.target.value as AgendaViewPreference)}
          options={[
            { value: 'week', label: 'Semanal (padrão)' },
            { value: 'day', label: 'Diária' },
            { value: 'month', label: 'Mensal' },
          ]}
        />
        <SelectField
          label="Perfil inicial de Dashboard"
          value={dashboardProfile}
          onChange={(e) =>
            setDashboardProfile(
              e.target.value as NonNullable<UserWorkspacePreference['preferredDashboardProfile']>
            )
          }
          options={[
            { value: 'gestor', label: 'Gestor / Multiunidade' },
            { value: 'profissional_autonomo', label: 'Profissional autônomo' },
            { value: 'recepcao_comercial', label: 'Recepção / Comercial' },
            { value: 'financeiro', label: 'Financeiro / Repasses' },
          ]}
        />
        <div className="md:col-span-3 flex items-center justify-between pt-2">
          <label className="flex items-center gap-2 text-xs text-[#172B3A]">
            <input
              type="checkbox"
              checked={compactNav}
              onChange={(e) => setCompactNav(e.target.checked)}
            />
            Preferir navegação lateral compacta ao iniciar
          </label>
          <Button
            type="submit"
            variant="primary"
            size="sm"
            disabled={saving}
            icon={<Save className="w-3.5 h-3.5" />}
          >
            {saving ? 'Salvando...' : 'Salvar preferências individuais'}
          </Button>
        </div>
      </form>
    </section>
  );
}
