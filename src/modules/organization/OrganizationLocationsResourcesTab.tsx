import React, { useState } from 'react';
import { Building, CalendarCheck2, DoorOpen, Lock, Plus, Wrench } from 'lucide-react';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { InputField, SelectField } from '@/src/components/ui/FormFields';
import { getTodayIsoDate } from '@/src/lib/date';
import { organizationService } from '@/src/services/organizationService';
import { resourceService } from '@/src/services/resourceService';
import type {
  CareRoomType,
  ClinicDataSnapshot,
  ServiceLocationKind,
  ServiceLocationOwnership,
  SharedResourceCategory,
} from '@/src/types/models';

interface Props {
  snapshot: ClinicDataSnapshot;
  onRefresh: () => Promise<void>;
}

export function OrganizationLocationsResourcesTab({ snapshot, onRefresh }: Props) {
  const { showToast } = useToast();
  const locations = snapshot.serviceLocations ?? [];
  const rooms = snapshot.careRooms ?? [];
  const resources = snapshot.sharedResources ?? [];
  const reservations = snapshot.resourceReservations ?? [];
  const todayIso = getTodayIsoDate(snapshot.clinic.timezone);

  // Novo local (unidade própria ou local externo)
  const [locName, setLocName] = useState('');
  const [locOwnership, setLocOwnership] = useState<ServiceLocationOwnership>('unidade_propria');
  const [locKind, setLocKind] = useState<ServiceLocationKind>('unidade_propria');
  const [locAddress, setLocAddress] = useState('');
  const [locResponsible, setLocResponsible] = useState('');

  // Nova sala
  const [roomLocationId, setRoomLocationId] = useState(locations[0]?.id ?? '');
  const [roomName, setRoomName] = useState('');
  const [roomType, setRoomType] = useState<CareRoomType>('consultorio');
  const [roomExclusive, setRoomExclusive] = useState(true);

  // Novo recurso reservável
  const [resLocationId, setResLocationId] = useState(locations[0]?.id ?? '');
  const [resName, setResName] = useState('');
  const [resCategory, setResCategory] = useState<SharedResourceCategory>('equipamento_compartilhado');
  const [resExclusive, setResExclusive] = useState(true);
  const [resMaxConc, setResMaxConc] = useState(2);

  // Nova reserva
  const [rsvLocationId, setRsvLocationId] = useState(locations[0]?.id ?? '');
  const [rsvRoomId, setRsvRoomId] = useState(rooms[0]?.id ?? '');
  const [rsvResourceId, setRsvResourceId] = useState('');
  const [rsvProfId, setRsvProfId] = useState(snapshot.professionals[0]?.id ?? '');
  const [rsvDate, setRsvDate] = useState(todayIso);
  const [rsvStart, setRsvStart] = useState('10:00');
  const [rsvEnd, setRsvEnd] = useState('11:00');

  const locById = new Map(locations.map((l) => [l.id, l]));
  const roomById = new Map(rooms.map((r) => [r.id, r]));
  const resById = new Map(resources.map((r) => [r.id, r]));
  const profById = new Map(snapshot.professionals.map((p) => [p.id, p]));

  const handleCreateLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await organizationService.createServiceLocation({
      ownership: locOwnership,
      kind: locKind,
      name: locName,
      address: locAddress,
      responsibleName: locResponsible,
      specialties: ['Geral'],
    });
    if (!res.ok) {
      showToast({ variant: 'error', title: 'Erro ao cadastrar local', description: res.error });
      return;
    }
    setLocName('');
    setLocAddress('');
    setLocResponsible('');
    await onRefresh();
    showToast({
      variant: 'success',
      title: locOwnership === 'unidade_propria' ? 'Unidade própria cadastrada' : 'Local externo cadastrado',
      description: 'Registros clínicos e financeiros permanecem isolados na sua organização.',
    });
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await resourceService.createCareRoom({
      serviceLocationId: roomLocationId || locations[0]?.id || '',
      name: roomName,
      roomType,
      exclusive: roomExclusive,
      capacity: roomExclusive ? 1 : 2,
    });
    if (!res.ok) {
      showToast({ variant: 'error', title: 'Erro ao cadastrar sala', description: res.error });
      return;
    }
    setRoomName('');
    await onRefresh();
    showToast({ variant: 'success', title: 'Sala de atendimento criada' });
  };

  const handleCreateResource = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await resourceService.createSharedResource({
      serviceLocationId: resLocationId || locations[0]?.id || '',
      name: resName,
      category: resCategory,
      exclusive: resExclusive,
      maxConcurrentReservations: resExclusive ? 1 : resMaxConc,
    });
    if (!res.ok) {
      showToast({ variant: 'error', title: 'Erro ao cadastrar recurso', description: res.error });
      return;
    }
    setResName('');
    await onRefresh();
    showToast({ variant: 'success', title: 'Recurso reservável cadastrado' });
  };

  const handleCreateReservation = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await resourceService.createResourceReservation({
      serviceLocationId: rsvLocationId || locations[0]?.id || '',
      roomId: rsvRoomId || undefined,
      resourceId: rsvResourceId || undefined,
      professionalId: rsvProfId || snapshot.professionals[0]?.id || '',
      date: rsvDate,
      startTime: rsvStart,
      endTime: rsvEnd,
    });
    if (!res.ok) {
      showToast({ variant: 'error', title: 'Reserva bloqueada por conflito', description: res.error });
      return;
    }
    await onRefresh();
    showToast({ variant: 'success', title: 'Reserva registrada com sucesso' });
  };

  return (
    <div className="space-y-6">
      {/* Unidades Próprias e Locais Externos */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Building className="w-4 h-4 text-[#24677D]" />
            <h2 className="text-sm font-semibold text-[#142D40]">
              Unidades Próprias e Locais Externos de Atendimento
            </h2>
          </div>
          <span className="text-[11px] text-[#64748B] flex items-center gap-1">
            <Lock className="w-3 h-3 text-[#24677D]" />
            Locais externos nunca compartilham prontuários com terceiros
          </span>
        </div>

        <form onSubmit={(e) => void handleCreateLocation(e)} className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
          <InputField
            label="Nome da unidade / local"
            required
            placeholder="Ex.: Consultório Parceiro Sul"
            value={locName}
            onChange={(e) => setLocName(e.target.value)}
          />
          <SelectField
            label="Posse"
            value={locOwnership}
            onChange={(e) => {
              const v = e.target.value as ServiceLocationOwnership;
              setLocOwnership(v);
              setLocKind(v === 'unidade_propria' ? 'unidade_propria' : 'consultorio_alugado');
            }}
            options={[
              { value: 'unidade_propria', label: 'Unidade própria' },
              { value: 'local_externo', label: 'Local externo' },
            ]}
          />
          <SelectField
            label="Tipo"
            value={locKind}
            onChange={(e) => setLocKind(e.target.value as ServiceLocationKind)}
            options={[
              { value: 'unidade_propria', label: 'Unidade própria' },
              { value: 'consultorio_alugado', label: 'Consultório alugado' },
              { value: 'clinica_parceira', label: 'Clínica parceira' },
              { value: 'hospital', label: 'Hospital' },
              { value: 'centro_cirurgico', label: 'Centro cirúrgico' },
              { value: 'atendimento_domiciliar', label: 'Atendimento domiciliar' },
            ]}
          />
          <InputField
            label="Endereço (opcional)"
            value={locAddress}
            onChange={(e) => setLocAddress(e.target.value)}
          />
          <Button type="submit" variant="primary" size="sm" icon={<Plus className="w-3.5 h-3.5" />}>
            Cadastrar local
          </Button>
        </form>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-[#64748B]">
                <th className="py-2 pr-3 font-medium">Código</th>
                <th className="py-2 pr-3 font-medium">Nome</th>
                <th className="py-2 pr-3 font-medium">Posse / Tipo</th>
                <th className="py-2 pr-3 font-medium">Isolamento</th>
                <th className="py-2 pr-3 font-medium">Status</th>
                <th className="py-2 text-right font-medium">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {locations.map((loc) => (
                <tr key={loc.id}>
                  <td className="py-2.5 pr-3 font-mono text-[#64748B]">{loc.internalCode}</td>
                  <td className="py-2.5 pr-3">
                    <div className="font-medium text-[#172B3A]">{loc.name}</div>
                    {loc.address && <div className="text-[11px] text-[#64748B]">{loc.address}</div>}
                  </td>
                  <td className="py-2.5 pr-3 text-[#64748B]">
                    {loc.ownership === 'unidade_propria' ? 'Unidade própria' : 'Local externo'} ·{' '}
                    {loc.kind.replace(/_/g, ' ')}
                  </td>
                  <td className="py-2.5 pr-3 text-emerald-700 text-[11px]">
                    Prontuários isolados na org
                  </td>
                  <td className="py-2.5 pr-3">
                    <span className={loc.active ? 'text-emerald-700 font-medium' : 'text-slate-500'}>
                      {loc.active ? 'Ativo' : 'Inativo'}
                    </span>
                  </td>
                  <td className="py-2.5 text-right">
                    {loc.active ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={async () => {
                          const res = await organizationService.inactivateServiceLocation(loc.id);
                          if (res.ok && res.data) {
                            await onRefresh();
                            showToast({
                              variant: 'info',
                              title: 'Local inativado com preservação histórica',
                              description: `${res.data.historicalRecordsCount} registro(s) histórico(s) preservado(s).`,
                            });
                          }
                        }}
                      >
                        Inativar
                      </Button>
                    ) : (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={async () => {
                          const res = await organizationService.reactivateServiceLocation(loc.id);
                          if (res.ok) await onRefresh();
                        }}
                      >
                        Reativar
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Salas e Recursos Reserváveis */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <DoorOpen className="w-4 h-4 text-[#24677D]" />
            <h2 className="text-sm font-semibold text-[#142D40]">Salas de Atendimento</h2>
          </div>

          <form onSubmit={(e) => void handleCreateRoom(e)} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <SelectField
              label="Local"
              value={roomLocationId}
              onChange={(e) => setRoomLocationId(e.target.value)}
              options={locations.map((l) => ({ value: l.id, label: l.name }))}
            />
            <InputField
              label="Nome da sala"
              required
              placeholder="Ex.: Consultório 02"
              value={roomName}
              onChange={(e) => setRoomName(e.target.value)}
            />
            <SelectField
              label="Tipo de sala"
              value={roomType}
              onChange={(e) => setRoomType(e.target.value as CareRoomType)}
              options={[
                { value: 'consultorio', label: 'Consultório' },
                { value: 'sala_cirurgica', label: 'Sala cirúrgica' },
                { value: 'sala_procedimentos', label: 'Sala de procedimentos' },
                { value: 'sala_avaliacao', label: 'Sala de avaliação' },
                { value: 'sala_exames', label: 'Sala de exames' },
              ]}
            />
            <div className="flex items-end justify-between gap-2">
              <label className="flex items-center gap-2 text-xs text-[#172B3A]">
                <input
                  type="checkbox"
                  checked={roomExclusive}
                  onChange={(e) => setRoomExclusive(e.target.checked)}
                />
                Uso exclusivo
              </label>
              <Button type="submit" variant="secondary" size="sm">
                Adicionar sala
              </Button>
            </div>
          </form>

          <div className="divide-y divide-slate-100 text-xs">
            {rooms.map((r) => (
              <div key={r.id} className="py-2.5 flex items-center justify-between gap-2">
                <div>
                  <div className="font-medium text-[#172B3A]">{r.name}</div>
                  <div className="text-[11px] text-[#64748B]">
                    {locById.get(r.serviceLocationId)?.name ?? '-'} ·{' '}
                    {r.exclusive ? 'Exclusiva (1 por horário)' : `Compartilhada (cap. ${r.capacity})`}
                  </div>
                </div>
                {r.active ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={async () => {
                      const res = await resourceService.inactivateCareRoom(r.id);
                      if (res.ok && res.data) {
                        await onRefresh();
                        showToast({
                          variant: 'info',
                          title: 'Sala inativada',
                          description: res.data.notice,
                        });
                      }
                    }}
                  >
                    Inativar
                  </Button>
                ) : (
                  <span className="text-[11px] text-slate-400">Inativa</span>
                )}
              </div>
            ))}
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Wrench className="w-4 h-4 text-[#24677D]" />
            <h2 className="text-sm font-semibold text-[#142D40]">
              Recursos Reserváveis (Distintos de Estoque Consumível)
            </h2>
          </div>

          <form onSubmit={(e) => void handleCreateResource(e)} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <SelectField
              label="Local"
              value={resLocationId}
              onChange={(e) => setResLocationId(e.target.value)}
              options={locations.map((l) => ({ value: l.id, label: l.name }))}
            />
            <InputField
              label="Nome do equipamento / recurso"
              required
              placeholder="Ex.: Ultrassom Portátil Demo"
              value={resName}
              onChange={(e) => setResName(e.target.value)}
            />
            <SelectField
              label="Categoria"
              value={resCategory}
              onChange={(e) => setResCategory(e.target.value as SharedResourceCategory)}
              options={[
                { value: 'cadeira_odontologica', label: 'Cadeira odontológica' },
                { value: 'equipamento_imagem', label: 'Equipamento de imagem' },
                { value: 'motor_cirurgico', label: 'Motor cirúrgico' },
                { value: 'scanner_intraoral', label: 'Scanner intraoral' },
                { value: 'equipamento_compartilhado', label: 'Equipamento compartilhado' },
              ]}
            />
            <div className="flex items-end justify-between gap-2">
              <label className="flex items-center gap-1.5 text-xs text-[#172B3A]">
                <input
                  type="checkbox"
                  checked={resExclusive}
                  onChange={(e) => setResExclusive(e.target.checked)}
                />
                Exclusivo
              </label>
              {!resExclusive && (
                <input
                  type="number"
                  min={2}
                  max={20}
                  value={resMaxConc}
                  onChange={(e) => setResMaxConc(Number(e.target.value))}
                  className="w-16 border border-slate-300 rounded px-2 py-1 text-xs"
                  aria-label="Capacidade simultânea"
                />
              )}
              <Button type="submit" variant="secondary" size="sm">
                Adicionar
              </Button>
            </div>
          </form>

          <div className="divide-y divide-slate-100 text-xs">
            {resources.map((res) => (
              <div key={res.id} className="py-2.5 flex items-center justify-between gap-2">
                <div>
                  <div className="font-medium text-[#172B3A]">{res.name}</div>
                  <div className="text-[11px] text-[#64748B]">
                    {locById.get(res.serviceLocationId)?.name ?? '-'} ·{' '}
                    {res.exclusive
                      ? 'Exclusivo (cap. 1)'
                      : `Compartilhável (até ${res.maxConcurrentReservations} simultâneas)`}
                  </div>
                </div>
                <span className="text-[11px] font-mono text-[#24677D]">{res.assetCode ?? 'PAT'}</span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Reservas de Salas e Recursos com Bloqueio de Conflito */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <CalendarCheck2 className="w-4 h-4 text-[#24677D]" />
          <h2 className="text-sm font-semibold text-[#142D40]">
            Reservas de Salas e Recursos (Validação Independente de Conflitos)
          </h2>
        </div>

        <form onSubmit={(e) => void handleCreateReservation(e)} className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          <SelectField
            label="Local"
            value={rsvLocationId}
            onChange={(e) => setRsvLocationId(e.target.value)}
            options={locations.filter((l) => l.active).map((l) => ({ value: l.id, label: l.name }))}
          />
          <SelectField
            label="Sala (opcional)"
            value={rsvRoomId}
            onChange={(e) => setRsvRoomId(e.target.value)}
            options={[
              { value: '', label: 'Sem sala específica' },
              ...rooms.filter((r) => r.active).map((r) => ({ value: r.id, label: r.name })),
            ]}
          />
          <SelectField
            label="Recurso reservável (opcional)"
            value={rsvResourceId}
            onChange={(e) => setRsvResourceId(e.target.value)}
            options={[
              { value: '', label: 'Sem recurso adicional' },
              ...resources.filter((r) => r.active).map((r) => ({ value: r.id, label: r.name })),
            ]}
          />
          <SelectField
            label="Profissional"
            value={rsvProfId}
            onChange={(e) => setRsvProfId(e.target.value)}
            options={snapshot.professionals.map((p) => ({ value: p.id, label: p.name }))}
          />
          <InputField label="Data" type="date" value={rsvDate} onChange={(e) => setRsvDate(e.target.value)} />
          <InputField label="Início" type="time" value={rsvStart} onChange={(e) => setRsvStart(e.target.value)} />
          <InputField label="Fim" type="time" value={rsvEnd} onChange={(e) => setRsvEnd(e.target.value)} />
          <Button type="submit" variant="primary" size="sm">
            Registrar reserva
          </Button>
        </form>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-[#64748B]">
                <th className="py-2 pr-3 font-medium">Data / Horário</th>
                <th className="py-2 pr-3 font-medium">Local / Sala</th>
                <th className="py-2 pr-3 font-medium">Recurso</th>
                <th className="py-2 pr-3 font-medium">Profissional</th>
                <th className="py-2 pr-3 font-medium">Status</th>
                <th className="py-2 text-right font-medium">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {reservations.map((r) => (
                <tr key={r.id}>
                  <td className="py-2.5 pr-3 font-mono text-[#172B3A]">
                    {r.date} · {r.startTime}–{r.endTime}
                  </td>
                  <td className="py-2.5 pr-3 text-[#64748B]">
                    {locById.get(r.serviceLocationId)?.name ?? '-'}
                    {r.roomId ? ` · ${roomById.get(r.roomId)?.name ?? ''}` : ''}
                  </td>
                  <td className="py-2.5 pr-3 text-[#64748B]">
                    {r.resourceId ? (resById.get(r.resourceId)?.name ?? '-') : '-'}
                  </td>
                  <td className="py-2.5 pr-3 text-[#172B3A]">
                    {profById.get(r.professionalId)?.name ?? '-'}
                  </td>
                  <td className="py-2.5 pr-3">
                    <span
                      className={`font-medium ${
                        r.status === 'reservado'
                          ? 'text-emerald-700'
                          : r.status === 'cancelado'
                            ? 'text-rose-700'
                            : 'text-slate-500'
                      }`}
                    >
                      {r.status}
                    </span>
                  </td>
                  <td className="py-2.5 text-right">
                    {r.status === 'reservado' && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={async () => {
                          const res = await resourceService.updateResourceReservationStatus(
                            r.id,
                            'cancelado'
                          );
                          if (res.ok) await onRefresh();
                        }}
                      >
                        Cancelar
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
