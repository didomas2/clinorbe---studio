import React, { useMemo, useState } from 'react';
import { ShieldAlert, ShieldCheck, UserCheck, Users } from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { Modal } from '@/src/components/ui/Modal';
import {
  CRM_NON_CONVERSION_REASON_LABELS,
  CRM_PROMOTIONAL_PERMISSION_LABELS,
} from '@/src/domain/crm/crmLabelsAndDefaults';
import {
  buildAdministrativeReactivationList,
  type PatientReactivationCategory,
} from '@/src/domain/crm/crmPipelineAndTaskRules';
import { addDaysToIsoDate, getTodayIsoDate } from '@/src/lib/date';
import { CONTACT_PREFERENCE_LABELS } from '@/src/lib/locale';
import type { ClinicDataSnapshot } from '@/src/repositories/contracts';
import { crmService, type CrmActor } from '@/src/services/crmService';
import type { CrmPromotionalPermission } from '@/src/types/crm';
import type { ContactPreference, Patient } from '@/src/types/models';

interface CrmRelationshipTabProps {
  snapshot: ClinicDataSnapshot;
  actor: CrmActor;
  onRefresh: () => Promise<void>;
  onFeedback: (fb: { type: 'success' | 'error'; text: string }) => void;
}

const CATEGORY_LABELS: Record<PatientReactivationCategory, string> = {
  sem_atendimento_recente: 'Sem atendimento recente',
  retorno_programado: 'Com retorno programado',
  tratamento_em_andamento: 'Atendimento/tratamento ativo',
  inativo: 'Cadastro inativo',
  opt_out_promocional: 'Restrição promocional (Opt-out)',
};

export function CrmRelationshipTab({
  snapshot,
  actor,
  onRefresh,
  onFeedback,
}: CrmRelationshipTabProps) {
  const todayIso = getTodayIsoDate(snapshot.clinic.timezone);
  const [inactivityDays, setInactivityDays] = useState(
    snapshot.crmSettings?.patientInactivityDefaultDays ?? 180
  );
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  // Preference edit modal
  const [prefPatient, setPrefPatient] = useState<Patient | null>(null);
  const [prefChannel, setPrefChannel] = useState<ContactPreference>('whatsapp');
  const [prefPerm, setPrefPerm] = useState<CrmPromotionalPermission>('nao_informado');
  const [prefOptOut, setPrefOptOut] = useState(false);
  const [prefSource, setPrefSource] = useState('Solicitação registrada no atendimento (Demo)');
  const [prefNotes, setPrefNotes] = useState('');

  const prefMap = useMemo(
    () => new Map((snapshot.crmPatientContactPreferences ?? []).map((p) => [p.patientId, p])),
    [snapshot.crmPatientContactPreferences]
  );

  const reactivationRows = useMemo(
    () =>
      buildAdministrativeReactivationList({
        patients: snapshot.patients,
        appointments: snapshot.appointments,
        treatmentPlans: snapshot.treatmentPlans,
        contactPreferences: snapshot.crmPatientContactPreferences ?? [],
        todayIso,
        inactivityDays,
      }),
    [
      snapshot.patients,
      snapshot.appointments,
      snapshot.treatmentPlans,
      snapshot.crmPatientContactPreferences,
      todayIso,
      inactivityDays,
    ]
  );

  const visibleRows = useMemo(
    () =>
      categoryFilter === 'all'
        ? reactivationRows
        : reactivationRows.filter((r) => r.category === categoryFilter),
    [reactivationRows, categoryFilter]
  );

  const lostOpps = useMemo(
    () => (snapshot.crmOpportunities ?? []).filter((o) => o.status === 'nao_convertida'),
    [snapshot.crmOpportunities]
  );

  function openPrefModal(patient: Patient) {
    const existing = prefMap.get(patient.id);
    setPrefPatient(patient);
    setPrefChannel(existing?.preferredChannel ?? patient.contactPreference ?? 'nao_informado');
    setPrefPerm(existing?.promotionalPermission ?? 'nao_informado');
    setPrefOptOut(Boolean(existing?.optOutPromotional));
    setPrefSource(existing?.source ?? 'Registro administrativo CRM (Demo)');
    setPrefNotes(existing?.notes ?? '');
  }

  async function handleSavePreference() {
    if (!prefPatient) return;
    const res = await crmService.savePatientContactPreference(
      {
        patientId: prefPatient.id,
        preferredChannel: prefChannel,
        promotionalPermission: prefPerm,
        optOutPromotional: prefOptOut,
        source: prefSource,
        notes: prefNotes,
      },
      actor
    );
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao salvar preferência.' });
      return;
    }
    setPrefPatient(null);
    await onRefresh();
    onFeedback({
      type: 'success',
      text: prefOptOut
        ? 'Interrupção de contatos promocionais registrada (comunicações assistenciais seguem preservadas).'
        : 'Preferências administrativas de contato atualizadas.',
    });
  }

  async function handleCreatePromoTask(patient: Patient) {
    const res = await crmService.createPromotionalFollowUpTask(
      {
        patientId: patient.id,
        dueDate: addDaysToIsoDate(todayIso, 2),
        description: `Contato administrativo de relacionamento com ${patient.fullName}`,
      },
      actor
    );
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Bloqueado pelas preferências de contato.' });
      return;
    }
    await onRefresh();
    onFeedback({
      type: 'success',
      text: `Tarefa administrativa de relacionamento criada para ${patient.fullName}.`,
    });
  }

  return (
    <div className="space-y-5">
      {/* Aviso explícito de separação assistencial vs promocional e não-homologação LGPD */}
      <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 text-xs text-amber-950 space-y-1">
        <div className="font-semibold flex items-center gap-1.5">
          <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0" />
          Governança Administrativa de Relacionamento e Preferências de Contato (Demo)
        </div>
        <p className="text-[11px] leading-relaxed">
          Ausência de consulta não significa necessidade clínica de novo tratamento. Comunicações assistenciais (agenda/prontuário) são distintas de comunicações promocionais. Possuir telefone ou e-mail não presume autorização para marketing. Este mecanismo demonstrativo não constitui comprovação suficiente de conformidade com a LGPD.
        </p>
      </div>

      {/* Filtros de reativação administrativa */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-xs">
            <label className="text-[#64748B] font-medium">Janela sem atendimento (dias):</label>
            <input
              type="number"
              min={15}
              max={1095}
              value={inactivityDays}
              onChange={(e) => setInactivityDays(Math.max(15, Number(e.target.value) || 180))}
              className="w-20 px-2.5 py-1 border border-slate-300 rounded-lg font-mono text-xs"
            />
          </div>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="all">Todas as categorias ({reactivationRows.length})</option>
            {Object.entries(CATEGORY_LABELS).map(([k, lbl]) => (
              <option key={k} value={k}>
                {lbl} ({reactivationRows.filter((r) => r.category === k).length})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Tabela de pacientes + preferências */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
        <table className="w-full text-left border-collapse min-w-[880px]">
          <thead>
            <tr className="border-b border-slate-200 bg-[#F4F7FA] text-[11px] font-semibold text-[#64748B] uppercase tracking-wider">
              <th className="py-2.5 px-3">Paciente</th>
              <th className="py-2.5 px-3">Segmentação Administrativa</th>
              <th className="py-2.5 px-3">Último / Próximo Atendimento</th>
              <th className="py-2.5 px-3">Permissão Promocional</th>
              <th className="py-2.5 px-3 text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-xs">
            {visibleRows.map((row) => {
              const pref = prefMap.get(row.patient.id);
              return (
                <tr key={row.patient.id} className="hover:bg-slate-50/70">
                  <td className="py-3 px-3">
                    <div className="font-semibold text-[#172B3A]">
                      {row.patient.fullName}{' '}
                      <span className="font-mono text-[11px] font-normal text-[#64748B]">
                        ({row.patient.internalCode})
                      </span>
                    </div>
                    <div className="text-[11px] text-[#64748B]">{row.patient.phone}</div>
                  </td>
                  <td className="py-3 px-3">
                    <span
                      className={`inline-block text-[11px] font-medium px-2 py-0.5 rounded ${
                        row.category === 'opt_out_promocional'
                          ? 'bg-red-50 text-red-700'
                          : row.category === 'sem_atendimento_recente'
                            ? 'bg-amber-50 text-amber-800'
                            : 'bg-slate-100 text-[#142D40]'
                      }`}
                    >
                      {CATEGORY_LABELS[row.category]}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-[11px] text-[#172B3A]">
                    <div>Último: {row.lastCompletedAppointmentDate ?? 'Sem registro'}</div>
                    <div className="text-[#64748B]">
                      Próximo: {row.nextScheduledAppointmentDate ?? 'Nenhum agendado'}
                    </div>
                  </td>
                  <td className="py-3 px-3">
                    {row.promotionalAllowed ? (
                      <div className="text-[11px] text-emerald-700 flex items-center gap-1">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>Autorizado (declarado)</span>
                      </div>
                    ) : (
                      <div className="text-[11px] text-red-700">
                        {pref?.optOutPromotional
                          ? 'Opt-out registrado (bloqueado)'
                          : CRM_PROMOTIONAL_PERMISSION_LABELS[
                              pref?.promotionalPermission ?? 'nao_informado'
                            ]}
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-3 text-right">
                    <div className="flex items-center justify-end gap-1.5">
                      <Button size="sm" variant="ghost" onClick={() => openPrefModal(row.patient)}>
                        Preferências
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={!row.promotionalAllowed}
                        title={row.promotionalReason}
                        onClick={() => handleCreatePromoTask(row.patient)}
                      >
                        Contato promocional
                      </Button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Resumo de Oportunidades Não Convertidas */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
        <div className="flex items-center gap-2">
          <Users className="w-4 h-4 text-[#24677D]" />
          <h3 className="text-xs font-semibold text-[#142D40]">
            Oportunidades Não Convertidas ({lostOpps.length}) — Motivos Administrativos
          </h3>
        </div>
        {lostOpps.length === 0 ? (
          <p className="text-xs text-[#64748B]">Nenhuma oportunidade marcada como não convertida.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {lostOpps.map((opp) => (
              <div
                key={opp.id}
                className="rounded-lg border border-slate-200 p-3 bg-[#F4F7FA] text-xs"
              >
                <div className="font-semibold text-[#172B3A]">
                  {opp.code} · {opp.serviceInterest}
                </div>
                <div className="text-[11px] text-red-700 mt-0.5">
                  Motivo:{' '}
                  {CRM_NON_CONVERSION_REASON_LABELS[opp.nonConversionReason ?? 'nao_informado']}
                </div>
                {opp.nonConversionNotes && (
                  <p className="text-[11px] text-[#64748B] mt-0.5">{opp.nonConversionNotes}</p>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Modal Preferências de Contato */}
      <Modal
        open={Boolean(prefPatient)}
        onClose={() => setPrefPatient(null)}
        title={`Preferências de Contato — ${prefPatient?.fullName ?? ''}`}
      >
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">
                Canal preferencial
              </label>
              <select
                value={prefChannel}
                onChange={(e) => setPrefChannel(e.target.value as ContactPreference)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {Object.entries(CONTACT_PREFERENCE_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">
                Permissão p/ contatos promocionais
              </label>
              <select
                value={prefPerm}
                disabled={prefOptOut}
                onChange={(e) => setPrefPerm(e.target.value as CrmPromotionalPermission)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
              >
                {Object.entries(CRM_PROMOTIONAL_PERMISSION_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-red-700 font-medium cursor-pointer bg-red-50 border border-red-200 rounded-lg p-2.5">
            <input
              type="checkbox"
              checked={prefOptOut}
              onChange={(e) => setPrefOptOut(e.target.checked)}
            />
            Paciente solicitou interrupção de comunicações promocionais (bloqueia inclusão em fluxos promocionais demonstrativos)
          </label>

          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">
              Origem da informação
            </label>
            <input
              type="text"
              value={prefSource}
              onChange={(e) => setPrefSource(e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">Observações</label>
            <textarea
              rows={2}
              value={prefNotes}
              onChange={(e) => setPrefNotes(e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <Button size="sm" variant="ghost" onClick={() => setPrefPatient(null)}>
              Cancelar
            </Button>
            <Button
              size="sm"
              variant="primary"
              icon={<UserCheck className="w-3.5 h-3.5" />}
              onClick={handleSavePreference}
            >
              Salvar preferências
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
