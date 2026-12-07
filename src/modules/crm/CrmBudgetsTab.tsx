import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CalendarClock,
  FileSpreadsheet,
  Link2,
  Plus,
} from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { Modal } from '@/src/components/ui/Modal';
import { buildBudgetRecoveryBuckets } from '@/src/domain/crm/crmPipelineAndTaskRules';
import { formatCentsBRL } from '@/src/domain/financialMath';
import { addDaysToIsoDate, getTodayIsoDate } from '@/src/lib/date';
import { BUDGET_STATUS_LABELS } from '@/src/lib/locale';
import { BudgetFormModal } from '@/src/modules/finance/BudgetFormModal';
import type { ClinicDataSnapshot } from '@/src/repositories/contracts';
import { crmService, type CrmActor } from '@/src/services/crmService';
import type { Budget } from '@/src/types/models';

interface CrmBudgetsTabProps {
  snapshot: ClinicDataSnapshot;
  actor: CrmActor;
  onRefresh: () => Promise<void>;
  onFeedback: (fb: { type: 'success' | 'error'; text: string }) => void;
}

type BucketKey =
  | 'apresentados'
  | 'negociacao'
  | 'expirando'
  | 'expirados'
  | 'recusados'
  | 'sem_contato';

export function CrmBudgetsTab({
  snapshot,
  actor,
  onRefresh,
  onFeedback,
}: CrmBudgetsTabProps) {
  const todayIso = getTodayIsoDate(snapshot.clinic.timezone);
  const settings = snapshot.crmSettings;
  const opps = snapshot.crmOpportunities ?? [];

  const [bucketKey, setBucketKey] = useState<BucketKey>('apresentados');
  const [newBudgetOpen, setNewBudgetOpen] = useState(false);
  const [linkBudget, setLinkBudget] = useState<Budget | null>(null);
  const [selectedOppId, setSelectedOppId] = useState('');

  const patientMap = useMemo(
    () => new Map(snapshot.patients.map((p) => [p.id, p])),
    [snapshot.patients]
  );
  const profMap = useMemo(
    () => new Map(snapshot.professionals.map((p) => [p.id, p])),
    [snapshot.professionals]
  );
  const oppByBudget = useMemo(() => {
    const m = new Map<string, (typeof opps)[number]>();
    for (const o of opps) {
      if (o.linkedBudgetId) m.set(o.linkedBudgetId, o);
    }
    return m;
  }, [opps]);

  const buckets = useMemo(
    () =>
      buildBudgetRecoveryBuckets({
        budgets: snapshot.budgets,
        opportunities: opps,
        contactLogs: snapshot.crmContactLogs ?? [],
        todayIso,
        expiringSoonDays: settings?.budgetExpiringSoonDays ?? 7,
        noRecentContactDays: settings?.budgetNoRecentContactDays ?? 7,
      }),
    [snapshot.budgets, opps, snapshot.crmContactLogs, todayIso, settings]
  );

  const bucketItems: Array<{ key: BucketKey; label: string; list: Budget[] }> = [
    { key: 'apresentados', label: 'Apresentados', list: buckets.presented },
    { key: 'negociacao', label: 'Em negociação', list: buckets.inNegotiation },
    { key: 'expirando', label: 'Próx. expiração', list: buckets.expiringSoon },
    { key: 'expirados', label: 'Expirados', list: buckets.expired },
    { key: 'recusados', label: 'Recusados', list: buckets.refused },
    { key: 'sem_contato', label: 'Sem contato recente', list: buckets.withoutRecentContact },
  ];

  const activeList = bucketItems.find((b) => b.key === bucketKey)?.list ?? [];

  async function handleCreateFollowUpTask(budget: Budget) {
    const linkedOpp = oppByBudget.get(budget.id);
    const res = await crmService.saveTask(
      {
        patientId: budget.patientId,
        leadId: linkedOpp?.leadId,
        opportunityId: linkedOpp?.id,
        budgetId: budget.id,
        type: 'acompanhar_orcamento',
        responsibleName: actor.name,
        responsibleProfessionalId: actor.professionalId,
        dueDate: addDaysToIsoDate(todayIso, 1),
        priority: 'media',
        description: `Acompanhar proposta ${budget.code} (${budget.title})`,
      },
      actor
    );
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao criar tarefa.' });
      return;
    }
    await onRefresh();
    onFeedback({
      type: 'success',
      text: `Tarefa de acompanhamento criada para o orçamento ${budget.code}. Preços e condições não foram alterados.`,
    });
  }

  async function handleLinkBudget() {
    if (!linkBudget || !selectedOppId) return;
    const res = await crmService.linkBudgetToOpportunity(
      { opportunityId: selectedOppId, budgetId: linkBudget.id },
      actor
    );
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao vincular orçamento.' });
      return;
    }
    setLinkBudget(null);
    setSelectedOppId('');
    await onRefresh();
    onFeedback({
      type: 'success',
      text: `Orçamento ${linkBudget.code} vinculado e sincronizado com a oportunidade.`,
    });
  }

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[#142D40]">
            Acompanhamento e Recuperação de Orçamentos (Fonte Única Financeira)
          </h2>
          <p className="text-xs text-[#64748B] mt-0.5">
            Reutiliza diretamente os registros do módulo Financeiro/Orçamentos sem criar valores concorrentes nem alterar condições aceitas automaticamente.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="primary"
            icon={<Plus className="w-3.5 h-3.5" />}
            onClick={() => setNewBudgetOpen(true)}
          >
            Novo orçamento
          </Button>
          <Link to="/financeiro/orcamentos">
            <Button size="sm" variant="secondary" icon={<ArrowRight className="w-3.5 h-3.5" />}>
              Abrir módulo Financeiro
            </Button>
          </Link>
        </div>
      </div>

      {/* Buckets de recuperação */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {bucketItems.map((b) => (
          <button
            key={b.key}
            type="button"
            onClick={() => setBucketKey(b.key)}
            className={`text-left rounded-xl border p-3 transition-colors cursor-pointer ${
              bucketKey === b.key
                ? 'bg-[#142D40] text-white border-[#142D40]'
                : 'bg-white text-[#172B3A] border-slate-200 hover:bg-slate-50'
            }`}
          >
            <div className={`text-[11px] ${bucketKey === b.key ? 'text-slate-300' : 'text-[#64748B]'}`}>
              {b.label}
            </div>
            <div className="text-xl font-mono font-semibold tabular-nums mt-0.5">
              {b.list.length}
            </div>
          </button>
        ))}
      </div>

      {/* Tabela */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
        {activeList.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#64748B]">
            <FileSpreadsheet className="w-6 h-6 mx-auto mb-2 text-slate-400" />
            Nenhum orçamento nesta categoria de acompanhamento.
          </div>
        ) : (
          <table className="w-full text-left border-collapse min-w-[820px]">
            <thead>
              <tr className="border-b border-slate-200 bg-[#F4F7FA] text-[11px] font-semibold text-[#64748B] uppercase tracking-wider">
                <th className="py-2.5 px-3">Orçamento / Paciente</th>
                <th className="py-2.5 px-3">Emissão / Validade</th>
                <th className="py-2.5 px-3">Situação / Oportunidade CRM</th>
                <th className="py-2.5 px-3 text-right">Valor Líquido</th>
                <th className="py-2.5 px-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {activeList.map((b) => {
                const pat = patientMap.get(b.patientId);
                const prof = profMap.get(b.professionalId);
                const linkedOpp = oppByBudget.get(b.id);
                return (
                  <tr key={b.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-3">
                      <div className="font-semibold text-[#172B3A]">
                        {b.code} · {b.title}
                      </div>
                      <div className="text-[11px] text-[#64748B]">
                        {pat?.fullName ?? 'Paciente'} · {prof?.name ?? 'Profissional'}
                      </div>
                      {b.suggestedPaymentSummary && (
                        <div className="text-[10px] text-[#64748B] mt-0.5">
                          Condições: {b.suggestedPaymentSummary}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 font-mono text-[11px] text-[#172B3A]">
                      <div>Emissão: {b.issueDate}</div>
                      <div className="text-[#64748B]">Validade: {b.validUntil ?? 'Não informada'}</div>
                    </td>
                    <td className="py-3 px-3">
                      <span className="inline-block text-[11px] font-medium px-2 py-0.5 rounded bg-slate-100 text-[#142D40]">
                        {BUDGET_STATUS_LABELS[b.status] ?? b.status}
                      </span>
                      <div className="text-[11px] text-[#64748B] mt-1">
                        {linkedOpp
                          ? `Vinculado a ${linkedOpp.code}`
                          : 'Sem oportunidade CRM vinculada'}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-semibold text-[#142D40]">
                      {formatCentsBRL(
                        b.partialAcceptance && b.acceptedTotalCents !== undefined
                          ? b.acceptedTotalCents
                          : b.netTotalCents
                      )}
                      {b.partialAcceptance && b.acceptedTotalCents !== undefined && (
                        <div className="text-[10px] font-sans font-medium text-amber-800">
                          Aceite parcial (de {formatCentsBRL(b.netTotalCents)})
                        </div>
                      )}
                      {b.convertedReceivableTitleId && (
                        <div className="text-[10px] font-sans font-normal text-emerald-700">
                          Convertido em Contas a Receber
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {!linkedOpp && (
                          <Button
                            size="sm"
                            variant="ghost"
                            icon={<Link2 className="w-3.5 h-3.5" />}
                            onClick={() => {
                              setLinkBudget(b);
                              setSelectedOppId('');
                            }}
                          >
                            Vincular CRM
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="secondary"
                          icon={<CalendarClock className="w-3.5 h-3.5" />}
                          onClick={() => handleCreateFollowUpTask(b)}
                        >
                          Criar tarefa
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Modal vincular a oportunidade */}
      <Modal
        open={Boolean(linkBudget)}
        onClose={() => setLinkBudget(null)}
        title={`Vincular Orçamento ${linkBudget?.code ?? ''} à Oportunidade CRM`}
      >
        <div className="space-y-3">
          <select
            value={selectedOppId}
            onChange={(e) => setSelectedOppId(e.target.value)}
            className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="">Selecione a oportunidade...</option>
            {opps.map((o) => (
              <option key={o.id} value={o.id}>
                {o.code} · {o.serviceInterest}
              </option>
            ))}
          </select>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <Button size="sm" variant="ghost" onClick={() => setLinkBudget(null)}>
              Cancelar
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={!selectedOppId}
              onClick={handleLinkBudget}
            >
              Vincular
            </Button>
          </div>
        </div>
      </Modal>

      <BudgetFormModal
        open={newBudgetOpen}
        onClose={() => setNewBudgetOpen(false)}
        onSaved={async () => {
          setNewBudgetOpen(false);
          await onRefresh();
          onFeedback({ type: 'success', text: 'Orçamento salvo no módulo Financeiro.' });
        }}
      />
    </div>
  );
}
