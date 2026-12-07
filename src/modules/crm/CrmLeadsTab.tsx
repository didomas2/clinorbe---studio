import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarPlus,
  Edit3,
  History,
  Link2,
  Plus,
  Search,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { Modal } from '@/src/components/ui/Modal';
import {
  CRM_CONTACT_CHANNEL_LABELS,
  CRM_LEAD_STATUS_LABELS,
  CRM_PROMOTIONAL_PERMISSION_LABELS,
} from '@/src/domain/crm/crmLabelsAndDefaults';
import type { CrmDuplicateCandidate } from '@/src/domain/crm/crmLeadAndDuplicateRules';
import { parseOptionalCurrencyInputToCents } from '@/src/domain/financialMath';
import { getTodayIsoDate } from '@/src/lib/date';
import { CONTACT_PREFERENCE_LABELS } from '@/src/lib/locale';
import { AppointmentFormModal } from '@/src/modules/appointments/AppointmentFormModal';
import { PatientFormModal } from '@/src/modules/patients/PatientFormModal';
import type { ClinicDataSnapshot } from '@/src/repositories/contracts';
import { crmService, type CrmActor } from '@/src/services/crmService';
import type {
  CrmContactChannelType,
  CrmLead,
  CrmLeadStatus,
  CrmPromotionalPermission,
} from '@/src/types/crm';
import type { ContactPreference } from '@/src/types/models';

interface CrmLeadsTabProps {
  snapshot: ClinicDataSnapshot;
  actor: CrmActor;
  onRefresh: () => Promise<void>;
  onFeedback: (fb: { type: 'success' | 'error'; text: string }) => void;
}

export function CrmLeadsTab({ snapshot, actor, onRefresh, onFeedback }: CrmLeadsTabProps) {
  const todayIso = getTodayIsoDate(snapshot.clinic.timezone);
  const leads = snapshot.crmLeads ?? [];
  const channels = snapshot.crmAcquisitionChannels ?? [];
  const campaigns = snapshot.crmCampaigns ?? [];
  const careProfiles = snapshot.careStructureProfiles ?? [];

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [channelFilter, setChannelFilter] = useState<string>('all');

  // Lead modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingLead, setEditingLead] = useState<CrmLead | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [acquisitionChannelId, setAcquisitionChannelId] = useState('');
  const [initialContactChannel, setInitialContactChannel] =
    useState<CrmContactChannelType>('whatsapp');
  const [campaignId, setCampaignId] = useState('');
  const [firstContactDate, setFirstContactDate] = useState(todayIso);
  const [interestProfessionalId, setInterestProfessionalId] = useState('');
  const [interestSpecialty, setInterestSpecialty] = useState('');
  const [interestService, setInterestService] = useState('');
  const [careStructureProfileId, setCareStructureProfileId] = useState('');
  const [commercialOwnerName, setCommercialOwnerName] = useState(actor.name);
  const [contactPreference, setContactPreference] = useState<ContactPreference>('whatsapp');
  const [status, setStatus] = useState<CrmLeadStatus>('novo');
  const [promotionalPermission, setPromotionalPermission] =
    useState<CrmPromotionalPermission>('nao_informado');
  const [optedOutPromotional, setOptedOutPromotional] = useState(false);
  const [utmSource, setUtmSource] = useState('');
  const [utmMedium, setUtmMedium] = useState('');
  const [utmCampaign, setUtmCampaign] = useState('');
  const [adIdentifier, setAdIdentifier] = useState('');
  const [declaredOrigin, setDeclaredOrigin] = useState('');
  const [administrativeNotes, setAdministrativeNotes] = useState('');
  const [createInitialOpp, setCreateInitialOpp] = useState(true);
  const [estimatedValueStr, setEstimatedValueStr] = useState('');
  const [duplicateCandidates, setDuplicateCandidates] = useState<CrmDuplicateCandidate[]>([]);

  // Attribution correction modal
  const [attrLead, setAttrLead] = useState<CrmLead | null>(null);
  const [attrFirstChId, setAttrFirstChId] = useState('');
  const [attrLatestChId, setAttrLatestChId] = useState('');
  const [attrCampaignId, setAttrCampaignId] = useState('');
  const [attrReason, setAttrReason] = useState('');

  // Link to existing patient / create patient / schedule evaluation modals
  const [linkingLead, setLinkingLead] = useState<CrmLead | null>(null);
  const [selectedExistingPatientId, setSelectedExistingPatientId] = useState('');
  const [markAsRecurring, setMarkAsRecurring] = useState(false);

  const [convertingLead, setConvertingLead] = useState<CrmLead | null>(null);
  const [schedulingLead, setSchedulingLead] = useState<CrmLead | null>(null);

  const channelMap = useMemo(() => new Map(channels.map((c) => [c.id, c])), [channels]);
  const profMap = useMemo(
    () => new Map(snapshot.professionals.map((p) => [p.id, p])),
    [snapshot.professionals]
  );
  const patientMap = useMemo(
    () => new Map(snapshot.patients.map((p) => [p.id, p])),
    [snapshot.patients]
  );
  const campMap = useMemo(() => new Map(campaigns.map((c) => [c.id, c])), [campaigns]);

  const filteredLeads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads.filter((l) => {
      if (statusFilter !== 'all' && l.status !== statusFilter) return false;
      if (channelFilter === '__unattributed__' && l.acquisitionChannelId) return false;
      if (
        channelFilter !== 'all' &&
        channelFilter !== '__unattributed__' &&
        l.acquisitionChannelId !== channelFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        l.name.toLowerCase().includes(q) ||
        l.internalCode.toLowerCase().includes(q) ||
        l.phone.toLowerCase().includes(q) ||
        (l.email ?? '').toLowerCase().includes(q) ||
        (l.interestService ?? '').toLowerCase().includes(q)
      );
    });
  }, [leads, search, statusFilter, channelFilter]);

  function openNewLeadModal() {
    setEditingLead(null);
    setName('');
    setPhone('');
    setEmail('');
    setAcquisitionChannelId('');
    setInitialContactChannel('whatsapp');
    setCampaignId('');
    setFirstContactDate(todayIso);
    setInterestProfessionalId(snapshot.professionals[0]?.id ?? '');
    setInterestSpecialty(snapshot.professionals[0]?.specialty ?? '');
    setInterestService('');
    setCareStructureProfileId(careProfiles[0]?.id ?? '');
    setCommercialOwnerName(actor.name);
    setContactPreference('whatsapp');
    setStatus('novo');
    setPromotionalPermission('nao_informado');
    setOptedOutPromotional(false);
    setUtmSource('');
    setUtmMedium('');
    setUtmCampaign('');
    setAdIdentifier('');
    setDeclaredOrigin('');
    setAdministrativeNotes('');
    setCreateInitialOpp(true);
    setEstimatedValueStr('');
    setDuplicateCandidates([]);
    setModalOpen(true);
  }

  function openEditLeadModal(lead: CrmLead) {
    setEditingLead(lead);
    setName(lead.name);
    setPhone(lead.phone);
    setEmail(lead.email ?? '');
    setAcquisitionChannelId(lead.acquisitionChannelId ?? '');
    setInitialContactChannel(lead.initialContactChannel);
    setCampaignId(lead.campaignId ?? '');
    setFirstContactDate(lead.firstContactDate);
    setInterestProfessionalId(lead.interestProfessionalId ?? '');
    setInterestSpecialty(lead.interestSpecialty ?? '');
    setInterestService(lead.interestService ?? '');
    setCareStructureProfileId(lead.careStructureProfileId ?? '');
    setCommercialOwnerName(lead.commercialOwnerName);
    setContactPreference(lead.contactPreference);
    setStatus(lead.status);
    setPromotionalPermission(lead.promotionalContactPermission);
    setOptedOutPromotional(lead.optedOutPromotional);
    setUtmSource(lead.attribution.utmSource ?? '');
    setUtmMedium(lead.attribution.utmMedium ?? '');
    setUtmCampaign(lead.attribution.utmCampaign ?? '');
    setAdIdentifier(lead.attribution.adIdentifier ?? '');
    setDeclaredOrigin(lead.attribution.declaredOriginByPatient ?? '');
    setAdministrativeNotes(lead.administrativeNotes ?? '');
    setCreateInitialOpp(false);
    setEstimatedValueStr('');
    setDuplicateCandidates([]);
    setModalOpen(true);
  }

  async function handleSaveLead(ignoreDuplicateWarning = false) {
    let estCents: number | undefined;
    if (estimatedValueStr.trim()) {
      const parsed = parseOptionalCurrencyInputToCents(estimatedValueStr);
      if (parsed === null) {
        onFeedback({ type: 'error', text: 'Valor estimado inválido. Use formato pt-BR (ex.: 1.250,00).' });
        return;
      }
      estCents = parsed;
    }

    const res = await crmService.saveLead(
      {
        id: editingLead?.id,
        name,
        phone,
        email,
        acquisitionChannelId: acquisitionChannelId || undefined,
        initialContactChannel,
        campaignId: campaignId || undefined,
        firstContactDate,
        interestProfessionalId: interestProfessionalId || undefined,
        interestSpecialty,
        interestService,
        careStructureProfileId: careStructureProfileId || undefined,
        commercialOwnerName,
        contactPreference,
        status,
        promotionalContactPermission: promotionalPermission,
        optedOutPromotional,
        utmSource,
        utmMedium,
        utmCampaign,
        adIdentifier,
        declaredOriginByPatient: declaredOrigin,
        administrativeNotes,
        createInitialOpportunity: !editingLead && createInitialOpp,
        estimatedValueCents: estCents,
        ignoreDuplicateWarning,
      },
      actor
    );

    if (!res.ok) {
      if (res.duplicateWarning && res.duplicateWarning.length > 0) {
        setDuplicateCandidates(res.duplicateWarning);
        return;
      }
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao salvar lead.' });
      return;
    }

    setModalOpen(false);
    setDuplicateCandidates([]);
    await onRefresh();
    onFeedback({
      type: 'success',
      text: editingLead
        ? `Lead ${res.data?.internalCode} atualizado com sucesso.`
        : `Lead ${res.data?.internalCode} cadastrado (sem criar prontuário automaticamente).`,
    });
  }

  async function handleSaveAttribution() {
    if (!attrLead) return;
    const res = await crmService.updateLeadAttribution(
      {
        leadId: attrLead.id,
        firstOriginChannelId: attrFirstChId || undefined,
        latestOriginChannelId: attrLatestChId || undefined,
        campaignId: attrCampaignId || undefined,
        reason: attrReason,
      },
      actor
    );
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao atualizar atribuição.' });
      return;
    }
    setAttrLead(null);
    setAttrReason('');
    await onRefresh();
    onFeedback({
      type: 'success',
      text: 'Atribuição de origem atualizada com registro auditável preservado.',
    });
  }

  async function handleLinkExistingPatient() {
    if (!linkingLead || !selectedExistingPatientId) return;
    const res = await crmService.linkLeadToPatient(
      {
        leadId: linkingLead.id,
        patientId: selectedExistingPatientId,
        isExistingPatientBeforeLead: markAsRecurring,
      },
      actor
    );
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao vincular paciente.' });
      return;
    }
    setLinkingLead(null);
    setSelectedExistingPatientId('');
    await onRefresh();
    onFeedback({
      type: 'success',
      text: 'Lead vinculado ao paciente existente preservando origem e histórico comercial.',
    });
  }

  const convertingPrefill = useMemo(() => {
    if (!convertingLead) return undefined;
    const ch = convertingLead.acquisitionChannelId
      ? channelMap.get(convertingLead.acquisitionChannelId)?.name
      : undefined;
    return {
      fullName: convertingLead.name,
      phone: convertingLead.phone,
      email: convertingLead.email ?? '',
      acquisitionChannelId: convertingLead.acquisitionChannelId ?? '',
      origin: ch ?? '',
      contactPreference: convertingLead.contactPreference,
      referenceProfessionalId: convertingLead.interestProfessionalId ?? '',
      administrativeNotes: convertingLead.administrativeNotes ?? '',
    };
  }, [convertingLead, channelMap]);

  return (
    <div className="space-y-4">
      {/* Barra superior */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar lead por nome, telefone, e-mail..."
              className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg text-[#172B3A]"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-[#172B3A]"
          >
            <option value="all">Todas as situações</option>
            {Object.entries(CRM_LEAD_STATUS_LABELS).map(([k, lbl]) => (
              <option key={k} value={k}>
                {lbl}
              </option>
            ))}
          </select>
          <select
            value={channelFilter}
            onChange={(e) => setChannelFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-[#172B3A]"
          >
            <option value="all">Todas as origens</option>
            {channels.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            <option value="__unattributed__">Não atribuída</option>
          </select>
        </div>

        <Button size="sm" variant="primary" icon={<Plus className="w-4 h-4" />} onClick={openNewLeadModal}>
          Novo lead
        </Button>
      </div>

      {/* Aviso administrativo */}
      <div className="text-[11px] text-[#64748B] bg-white border border-slate-200 rounded-lg px-3.5 py-2">
        O CRM armazena apenas dados administrativos e comerciais. Não registre anamneses, diagnósticos ou informações clínicas sensíveis neste módulo.
      </div>

      {/* Tabela de leads */}
      {filteredLeads.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8">
          <EmptyState
            icon={<UserPlus className="w-5 h-5" />}
            title="Nenhum lead encontrado"
            description="Ajuste os filtros ou cadastre um novo contato interessado."
            action={
              <Button size="sm" variant="primary" onClick={openNewLeadModal}>
                Cadastrar lead
              </Button>
            }
          />
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[920px]">
            <thead>
              <tr className="border-b border-slate-200 bg-[#F4F7FA] text-[11px] font-semibold text-[#64748B] uppercase tracking-wider">
                <th className="py-2.5 px-3">Lead / Contato</th>
                <th className="py-2.5 px-3">Origem × Canal de Contato</th>
                <th className="py-2.5 px-3">Interesse / Profissional</th>
                <th className="py-2.5 px-3">Situação / Vínculo</th>
                <th className="py-2.5 px-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredLeads.map((lead) => {
                const originCh = lead.acquisitionChannelId
                  ? channelMap.get(lead.acquisitionChannelId)
                  : undefined;
                const prof = lead.interestProfessionalId
                  ? profMap.get(lead.interestProfessionalId)
                  : undefined;
                const linkedPatient = lead.linkedPatientId
                  ? patientMap.get(lead.linkedPatientId)
                  : undefined;
                const camp = lead.campaignId ? campMap.get(lead.campaignId) : undefined;

                return (
                  <tr key={lead.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-3">
                      <div className="font-semibold text-[#172B3A]">
                        {lead.name}{' '}
                        <span className="font-mono text-[11px] font-normal text-[#64748B]">
                          ({lead.internalCode})
                        </span>
                      </div>
                      <div className="text-[11px] text-[#64748B] mt-0.5">
                        {lead.phone}
                        {lead.email ? ` · ${lead.email}` : ''}
                      </div>
                      <div className="text-[10px] text-[#64748B] mt-0.5">
                        1º contato: {lead.firstContactDate} · Resp.: {lead.commercialOwnerName}
                      </div>
                    </td>

                    <td className="py-3 px-3">
                      <div className="font-medium text-[#142D40]">
                        Origem: {originCh ? originCh.name : 'Não atribuída'}
                      </div>
                      <div className="text-[11px] text-[#64748B] mt-0.5">
                        Contato via: {CRM_CONTACT_CHANNEL_LABELS[lead.initialContactChannel]}
                      </div>
                      {camp && (
                        <div className="text-[10px] text-[#24677D] mt-0.5 truncate max-w-[220px]">
                          Campanha: {camp.name}
                        </div>
                      )}
                      {lead.attributionHistory.length > 0 && (
                        <div className="text-[10px] text-amber-700 mt-0.5">
                          {lead.attributionHistory.length} correção(ões) de origem registrada(s)
                        </div>
                      )}
                    </td>

                    <td className="py-3 px-3">
                      <div className="font-medium text-[#172B3A]">
                        {lead.interestService || 'Não especificado'}
                      </div>
                      <div className="text-[11px] text-[#64748B] mt-0.5">
                        {prof?.name ?? 'Profissional não definido'}
                        {lead.interestSpecialty ? ` · ${lead.interestSpecialty}` : ''}
                      </div>
                      {lead.optedOutPromotional && (
                        <div className="text-[10px] text-red-700 font-medium mt-0.5">
                          Restrição: sem contatos promocionais
                        </div>
                      )}
                    </td>

                    <td className="py-3 px-3">
                      <span className="inline-block text-[11px] font-medium px-2 py-0.5 rounded bg-slate-100 text-[#142D40]">
                        {CRM_LEAD_STATUS_LABELS[lead.status]}
                      </span>
                      {linkedPatient ? (
                        <div className="text-[11px] text-emerald-700 mt-1 flex items-center gap-1">
                          <UserCheck className="w-3.5 h-3.5" />
                          <span>
                            Paciente: {linkedPatient.internalCode}
                            {lead.isExistingPatientLead ? ' (Recorrente)' : ''}
                          </span>
                        </div>
                      ) : (
                        <div className="text-[11px] text-[#64748B] mt-1">Sem cadastro de paciente</div>
                      )}
                    </td>

                    <td className="py-3 px-3 text-right">
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => openEditLeadModal(lead)}
                          icon={<Edit3 className="w-3.5 h-3.5" />}
                        >
                          Editar
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setAttrLead(lead);
                            setAttrFirstChId(lead.attribution.firstOriginChannelId ?? '');
                            setAttrLatestChId(lead.attribution.latestOriginChannelId ?? '');
                            setAttrCampaignId(lead.campaignId ?? '');
                            setAttrReason('');
                          }}
                          icon={<History className="w-3.5 h-3.5" />}
                        >
                          Origem
                        </Button>
                        {!linkedPatient ? (
                          <>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => setConvertingLead(lead)}
                              icon={<UserPlus className="w-3.5 h-3.5" />}
                            >
                              Criar paciente
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                setLinkingLead(lead);
                                setSelectedExistingPatientId('');
                                setMarkAsRecurring(true);
                              }}
                              icon={<Link2 className="w-3.5 h-3.5" />}
                            >
                              Vincular
                            </Button>
                          </>
                        ) : (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => setSchedulingLead(lead)}
                            icon={<CalendarPlus className="w-3.5 h-3.5" />}
                          >
                            Agendar avaliação
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal Criar / Editar Lead */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingLead ? `Editar Lead ${editingLead.internalCode}` : 'Novo Lead Comercial'}
        size="xl"
      >
        <div className="space-y-4">
          {duplicateCandidates.length > 0 && (
            <div className="bg-amber-50 border border-amber-300 rounded-lg p-3.5 space-y-2">
              <div className="flex items-start gap-2 text-amber-900">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="text-xs">
                  <div className="font-semibold">
                    Possível duplicidade detectada (nenhum registro foi mesclado automaticamente)
                  </div>
                  <p className="mt-0.5">
                    Encontramos registros compatíveis por telefone, e-mail ou nome. Você pode vincular um contato ao registro existente ou confirmar a criação de um lead separado.
                  </p>
                </div>
              </div>
              <div className="space-y-1.5">
                {duplicateCandidates.map((cand) => (
                  <div
                    key={`${cand.kind}-${cand.id}`}
                    className="bg-white border border-amber-200 rounded px-2.5 py-2 text-xs flex flex-wrap items-center justify-between gap-2"
                  >
                    <div>
                      <span className="font-semibold text-[#142D40]">
                        [{cand.kind === 'lead' ? 'Lead' : 'Paciente'} {cand.code}] {cand.name}
                      </span>{' '}
                      · {cand.phone}
                      <div className="text-[11px] text-amber-800">{cand.reasons.join(' · ')}</div>
                    </div>
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <Button size="sm" variant="ghost" onClick={() => setDuplicateCandidates([])}>
                  Revisar dados
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => handleSaveLead(true)}
                >
                  Confirmar cadastro separado
                </Button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Nome completo *</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex.: Lead Demo 009"
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Data 1º contato *</label>
              <input
                type="date"
                value={firstContactDate}
                onChange={(e) => setFirstContactDate(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Telefone *</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="(82) 90000-0000"
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">E-mail</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="lead.demo@example.com"
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">
                Preferência de contato
              </label>
              <select
                value={contactPreference}
                onChange={(e) => setContactPreference(e.target.value as ContactPreference)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {Object.entries(CONTACT_PREFERENCE_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="border-t border-slate-200 pt-3">
            <div className="text-xs font-semibold text-[#142D40] mb-2">
              Origem de Aquisição × Canal Utilizado no Contato
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#172B3A] mb-1">
                  Origem de aquisição (deixe vazio se desconhecida)
                </label>
                <select
                  value={acquisitionChannelId}
                  onChange={(e) => setAcquisitionChannelId(e.target.value)}
                  disabled={Boolean(editingLead)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
                >
                  <option value="">Não atribuída / Desconhecida</option>
                  {channels
                    .filter((c) => c.active)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#172B3A] mb-1">
                  Canal do contato inicial *
                </label>
                <select
                  value={initialContactChannel}
                  onChange={(e) => setInitialContactChannel(e.target.value as CrmContactChannelType)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {Object.entries(CRM_CONTACT_CHANNEL_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>
                      {lbl}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#172B3A] mb-1">
                  Campanha relacionada
                </label>
                <select
                  value={campaignId}
                  onChange={(e) => setCampaignId(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">Sem campanha vinculada</option>
                  {campaigns.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} · {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">
                Profissional de interesse
              </label>
              <select
                value={interestProfessionalId}
                onChange={(e) => {
                  setInterestProfessionalId(e.target.value);
                  const found = snapshot.professionals.find((p) => p.id === e.target.value);
                  if (found) setInterestSpecialty(found.specialty);
                }}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Indefinido</option>
                {snapshot.professionals.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">
                Serviço de interesse declarado
              </label>
              <input
                type="text"
                value={interestService}
                onChange={(e) => setInterestService(e.target.value)}
                placeholder="Ex.: Avaliação para Implante"
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">
                Responsável comercial
              </label>
              <input
                type="text"
                value={commercialOwnerName}
                onChange={(e) => setCommercialOwnerName(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">UTM Source</label>
              <input
                type="text"
                value={utmSource}
                onChange={(e) => setUtmSource(e.target.value)}
                placeholder="google, instagram..."
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">UTM Medium</label>
              <input
                type="text"
                value={utmMedium}
                onChange={(e) => setUtmMedium(e.target.value)}
                placeholder="cpc, organic..."
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">UTM Campaign</label>
              <input
                type="text"
                value={utmCampaign}
                onChange={(e) => setUtmCampaign(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">ID do anúncio</label>
              <input
                type="text"
                value={adIdentifier}
                onChange={(e) => setAdIdentifier(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">
                Permissão p/ contatos promocionais
              </label>
              <select
                value={promotionalPermission}
                onChange={(e) =>
                  setPromotionalPermission(e.target.value as CrmPromotionalPermission)
                }
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {Object.entries(CRM_PROMOTIONAL_PERMISSION_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">
                Origem declarada pelo paciente
              </label>
              <input
                type="text"
                value={declaredOrigin}
                onChange={(e) => setDeclaredOrigin(e.target.value)}
                placeholder="O que informou no contato"
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex items-end pb-1">
              <label className="flex items-center gap-2 text-xs text-red-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={optedOutPromotional}
                  onChange={(e) => setOptedOutPromotional(e.target.checked)}
                />
                Solicitou interrupção de contatos promocionais
              </label>
            </div>
          </div>

          {!editingLead && (
            <div className="bg-[#F4F7FA] border border-slate-200 rounded-lg p-3 flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-xs font-medium text-[#142D40] cursor-pointer">
                <input
                  type="checkbox"
                  checked={createInitialOpp}
                  onChange={(e) => setCreateInitialOpp(e.target.checked)}
                />
                Criar oportunidade inicial automaticamente no Pipeline Kanban
              </label>
              {createInitialOpp && (
                <div className="flex items-center gap-2">
                  <label className="text-xs text-[#64748B]">Valor estimado (opcional, R$):</label>
                  <input
                    type="text"
                    value={estimatedValueStr}
                    onChange={(e) => setEstimatedValueStr(e.target.value)}
                    placeholder="0,00"
                    className="w-28 px-2.5 py-1 text-xs border border-slate-300 rounded-lg bg-white"
                  />
                </div>
              )}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">
              Observações administrativas (sem dados clínicos)
            </label>
            <textarea
              rows={2}
              value={administrativeNotes}
              onChange={(e) => setAdministrativeNotes(e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <Button size="sm" variant="ghost" onClick={() => setModalOpen(false)}>
              Cancelar
            </Button>
            <Button size="sm" variant="primary" onClick={() => handleSaveLead(false)}>
              Salvar lead
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal Corrigir Atribuição de Origem (com histórico) */}
      <Modal
        open={Boolean(attrLead)}
        onClose={() => setAttrLead(null)}
        title={`Atribuição de Origem — ${attrLead?.internalCode ?? ''}`}
      >
        {attrLead && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#172B3A] mb-1">
                  Primeira origem (padrão)
                </label>
                <select
                  value={attrFirstChId}
                  onChange={(e) => setAttrFirstChId(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">Não atribuída</option>
                  {channels.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#172B3A] mb-1">
                  Origem mais recente
                </label>
                <select
                  value={attrLatestChId}
                  onChange={(e) => setAttrLatestChId(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">Igual à primeira origem</option>
                  {channels.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Campanha</label>
              <select
                value={attrCampaignId}
                onChange={(e) => setAttrCampaignId(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Sem campanha</option>
                {campaigns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">
                Justificativa da correção (obrigatória) *
              </label>
              <input
                type="text"
                value={attrReason}
                onChange={(e) => setAttrReason(e.target.value)}
                placeholder="Ex.: Paciente confirmou que chegou pelo Google Ads antes de chamar no WhatsApp"
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>

            {attrLead.attributionHistory.length > 0 && (
              <div className="border-t border-slate-200 pt-3">
                <div className="text-xs font-semibold text-[#142D40] mb-2">
                  Histórico preservado de alterações
                </div>
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {attrLead.attributionHistory.map((h) => (
                    <div key={h.id} className="text-[11px] bg-[#F4F7FA] rounded p-2 border border-slate-200">
                      <div className="font-medium text-[#172B3A]">
                        {h.changedAt.slice(0, 16).replace('T', ' ')} · {h.changedByName}
                      </div>
                      <div className="text-[#64748B]">
                        {h.previous.firstOriginChannelNameSnapshot ?? 'Não atribuída'} →{' '}
                        {h.next.firstOriginChannelNameSnapshot ?? 'Não atribuída'} · Motivo: {h.reason}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <Button size="sm" variant="ghost" onClick={() => setAttrLead(null)}>
                Cancelar
              </Button>
              <Button size="sm" variant="primary" onClick={handleSaveAttribution}>
                Registrar correção
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal Vincular Lead a Paciente Existente */}
      <Modal
        open={Boolean(linkingLead)}
        onClose={() => setLinkingLead(null)}
        title={`Vincular Lead ${linkingLead?.internalCode ?? ''} a Paciente Existente`}
      >
        <div className="space-y-4">
          <p className="text-xs text-[#64748B]">
            Preserva origem, campanha, histórico de contatos e oportunidades sem criar anamnese automática nem duplicar o paciente.
          </p>
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">
              Selecione o paciente *
            </label>
            <select
              value={selectedExistingPatientId}
              onChange={(e) => setSelectedExistingPatientId(e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="">Escolha um paciente...</option>
              {snapshot.patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.internalCode} · {p.fullName} ({p.phone})
                </option>
              ))}
            </select>
          </div>
          <label className="flex items-center gap-2 text-xs text-[#172B3A] cursor-pointer">
            <input
              type="checkbox"
              checked={markAsRecurring}
              onChange={(e) => setMarkAsRecurring(e.target.checked)}
            />
            Paciente já era cadastrado anteriormente (paciente recorrente — não contabilizar como novo paciente no CAC)
          </label>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <Button size="sm" variant="ghost" onClick={() => setLinkingLead(null)}>
              Cancelar
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={!selectedExistingPatientId}
              onClick={handleLinkExistingPatient}
            >
              Confirmar vínculo
            </Button>
          </div>
        </div>
      </Modal>

      {/* Reutilização do PatientFormModal para criação formal com confirmação explícita */}
      <PatientFormModal
        open={Boolean(convertingLead)}
        onClose={() => setConvertingLead(null)}
        prefill={convertingPrefill}
        onSaved={async (patient) => {
          if (convertingLead) {
            await crmService.linkLeadToPatient(
              {
                leadId: convertingLead.id,
                patientId: patient.id,
                isExistingPatientBeforeLead: false,
              },
              actor
            );
            setConvertingLead(null);
            await onRefresh();
            onFeedback({
              type: 'success',
              text: `Paciente ${patient.internalCode} criado e vinculado ao lead. O cadastro não é contabilizado automaticamente como contratação.`,
            });
          }
        }}
      />

      {/* Reutilização do AppointmentFormModal para agendamento de avaliação */}
      <AppointmentFormModal
        open={Boolean(schedulingLead)}
        onClose={() => setSchedulingLead(null)}
        defaultPatientId={schedulingLead?.linkedPatientId}
        defaultProfessionalId={schedulingLead?.interestProfessionalId}
        defaultType="avaliacao"
        onSaved={async (appt) => {
          if (schedulingLead) {
            const leadOpp = (snapshot.crmOpportunities ?? []).find(
              (o) => o.leadId === schedulingLead.id && o.status === 'aberta'
            );
            if (leadOpp) {
              await crmService.linkAppointmentToOpportunity(
                { opportunityId: leadOpp.id, appointmentId: appt.id },
                actor
              );
            }
            setSchedulingLead(null);
            await onRefresh();
            onFeedback({
              type: 'success',
              text: `Avaliação agendada na Agenda para ${appt.date} às ${appt.startTime} e vinculada ao CRM.`,
            });
          }
        }}
      />
    </div>
  );
}
