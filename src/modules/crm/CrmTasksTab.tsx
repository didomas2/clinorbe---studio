import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Copy,
  MessageSquare,
  PhoneCall,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { Modal } from '@/src/components/ui/Modal';
import {
  CRM_CONTACT_CHANNEL_LABELS,
  CRM_CONTACT_OUTCOME_LABELS,
  CRM_TASK_PRIORITY_LABELS,
  CRM_TASK_TYPE_LABELS,
  CRM_TEMPLATE_CATEGORY_LABELS,
  renderCrmMessageTemplate,
} from '@/src/domain/crm/crmLabelsAndDefaults';
import {
  buildTaskCentralSummary,
  filterAndSanitizeTasksForPermissions,
  isCrmTaskOverdue,
} from '@/src/domain/crm/crmPipelineAndTaskRules';
import { useSession } from '@/src/app/SessionContext';
import { addDaysToIsoDate, getTodayIsoDate } from '@/src/lib/date';
import type { ClinicDataSnapshot } from '@/src/repositories/contracts';
import { crmService, type CrmActor } from '@/src/services/crmService';
import type {
  CrmContactChannelType,
  CrmContactOutcome,
  CrmMessageTemplateCategory,
  CrmTask,
  CrmTaskPriority,
  CrmTaskType,
} from '@/src/types/crm';

interface CrmTasksTabProps {
  snapshot: ClinicDataSnapshot;
  actor: CrmActor;
  onRefresh: () => Promise<void>;
  onFeedback: (fb: { type: 'success' | 'error'; text: string }) => void;
}

export function CrmTasksTab({ snapshot, actor, onRefresh, onFeedback }: CrmTasksTabProps) {
  const { effectivePermissions } = useSession();
  const todayIso = getTodayIsoDate(snapshot.clinic.timezone);
  const leads = snapshot.crmLeads ?? [];
  const opps = snapshot.crmOpportunities ?? [];
  const rawTasks = snapshot.crmTasks ?? [];
  const tasks = useMemo(
    () => filterAndSanitizeTasksForPermissions(rawTasks, effectivePermissions),
    [rawTasks, effectivePermissions]
  );
  const contactLogs = snapshot.crmContactLogs ?? [];
  const templates = snapshot.crmMessageTemplates ?? [];

  const [subView, setSubView] = useState<'central' | 'contatos' | 'modelos'>('central');
  const [generatingFollowUps, setGeneratingFollowUps] = useState(false);

  // New task modal
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [taskType, setTaskType] = useState<CrmTaskType>('primeiro_contato');
  const [taskLeadId, setTaskLeadId] = useState('');
  const [taskOppId, setTaskOppId] = useState('');
  const [taskDueDate, setTaskDueDate] = useState(todayIso);
  const [taskPriority, setTaskPriority] = useState<CrmTaskPriority>('media');
  const [taskDesc, setTaskDesc] = useState('');

  // New manual contact log modal
  const [contactModalOpen, setContactModalOpen] = useState(false);
  const [contactLeadId, setContactLeadId] = useState('');
  const [contactOppId, setContactOppId] = useState('');
  const [contactType, setContactType] = useState<CrmContactChannelType>('whatsapp');
  const [contactOutcome, setContactOutcome] = useState<CrmContactOutcome>('contato_realizado');
  const [contactSummary, setContactSummary] = useState('');
  const [contactNextAction, setContactNextAction] = useState('');

  // Template preview & creation
  const [tplLeadId, setTplLeadId] = useState(leads[0]?.id ?? '');
  const [tplModalOpen, setTplModalOpen] = useState(false);
  const [tplName, setTplName] = useState('');
  const [tplCategory, setTplCategory] = useState<CrmMessageTemplateCategory>('primeiro_contato');
  const [tplBody, setTplBody] = useState('');

  const leadMap = useMemo(() => new Map(leads.map((l) => [l.id, l])), [leads]);
  const profMap = useMemo(
    () => new Map(snapshot.professionals.map((p) => [p.id, p])),
    [snapshot.professionals]
  );

  const central = useMemo(
    () =>
      buildTaskCentralSummary({
        tasks,
        leads,
        opportunities: opps,
        contactLogs,
        budgets: snapshot.budgets,
        todayIso,
      }),
    [tasks, leads, opps, contactLogs, snapshot.budgets, todayIso]
  );

  async function handleGenerateFollowUps() {
    setGeneratingFollowUps(true);
    const res = await crmService.generateFollowUpTasksFromEvents(
      { todayIso },
      actor,
      { effectivePermissions }
    );
    setGeneratingFollowUps(false);
    if (!res.ok || !res.data) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao gerar tarefas de follow-up.' });
      return;
    }
    await onRefresh();
    const { createdTasks, skippedExistingCount } = res.data;
    onFeedback({
      type: 'success',
      text:
        createdTasks.length > 0
          ? `${createdTasks.length} tarefa(s) de follow-up gerada(s) (${skippedExistingCount} já existente(s) preservada(s) sem duplicação).`
          : `Nenhuma nova tarefa pendente (${skippedExistingCount} evento(s) já coberto(s) por tarefas ativas).`,
    });
  }

  async function handleSaveTask() {
    const res = await crmService.saveTask(
      {
        leadId: taskLeadId || undefined,
        opportunityId: taskOppId || undefined,
        type: taskType,
        responsibleName: actor.name,
        responsibleProfessionalId: actor.professionalId,
        dueDate: taskDueDate,
        priority: taskPriority,
        description: taskDesc,
      },
      actor,
      { effectivePermissions }
    );
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao salvar tarefa.' });
      return;
    }
    setTaskModalOpen(false);
    setTaskDesc('');
    await onRefresh();
    onFeedback({ type: 'success', text: 'Tarefa comercial registrada.' });
  }

  async function handleCompleteTask(task: CrmTask) {
    const res = await crmService.saveTask(
      {
        id: task.id,
        type: task.type,
        responsibleName: task.responsibleName,
        dueDate: task.dueDate,
        priority: task.priority,
        description: task.description,
        status: 'concluida',
      },
      actor
    );
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao concluir tarefa.' });
      return;
    }
    await onRefresh();
    onFeedback({ type: 'success', text: 'Tarefa marcada como concluída.' });
  }

  async function handleRescheduleTask(task: CrmTask, daysOffset: number) {
    const nextDate = addDaysToIsoDate(todayIso, daysOffset);
    const res = await crmService.saveTask(
      {
        id: task.id,
        type: task.type,
        responsibleName: task.responsibleName,
        dueDate: nextDate,
        priority: task.priority,
        description: task.description,
        status: task.status,
      },
      actor
    );
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao reagendar tarefa.' });
      return;
    }
    await onRefresh();
    onFeedback({ type: 'success', text: `Prazo da tarefa atualizado para ${nextDate}.` });
  }

  async function handleSaveContact() {
    const lead = contactLeadId ? leadMap.get(contactLeadId) : undefined;
    const res = await crmService.recordContactLog(
      {
        leadId: contactLeadId || undefined,
        patientId: lead?.linkedPatientId,
        opportunityId: contactOppId || undefined,
        contactType,
        contactedAt: new Date().toISOString().slice(0, 16),
        outcome: contactOutcome,
        administrativeSummary: contactSummary,
        nextAction: contactNextAction,
      },
      actor
    );
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao registrar contato.' });
      return;
    }
    setContactModalOpen(false);
    setContactSummary('');
    setContactNextAction('');
    await onRefresh();
    onFeedback({
      type: 'success',
      text:
        contactOutcome === 'solicitou_interrupcao'
          ? 'Contato registrado e restrição de contatos promocionais aplicada imediatamente.'
          : 'Contato manual registrado no histórico comercial.',
    });
  }

  async function handleSaveTemplate() {
    const res = await crmService.saveMessageTemplate({
      name: tplName,
      category: tplCategory,
      body: tplBody,
    });
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao salvar modelo.' });
      return;
    }
    setTplModalOpen(false);
    setTplName('');
    setTplBody('');
    await onRefresh();
    onFeedback({ type: 'success', text: 'Modelo administrativo salvo.' });
  }

  async function handleCopyText(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      onFeedback({
        type: 'success',
        text: 'Texto copiado manualmente. Nenhum disparo automático é realizado.',
      });
    } catch {
      onFeedback({
        type: 'error',
        text: 'Não foi possível copiar automaticamente; selecione e copie o texto manualmente.',
      });
    }
  }

  const renderTaskCard = (task: CrmTask) => {
    const overdue = isCrmTaskOverdue(task, todayIso);
    const lead = task.leadId ? leadMap.get(task.leadId) : undefined;
    return (
      <div
        key={task.id}
        className={`rounded-lg border p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
          overdue ? 'border-red-200 bg-red-50/40' : 'border-slate-200 bg-white'
        }`}
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-semibold text-[#172B3A]">{task.description}</span>
            {overdue && (
              <span className="text-[10px] font-semibold text-red-700 bg-red-100 px-1.5 py-0.5 rounded">
                Atrasada
              </span>
            )}
            {task.professionalReviewStatus === 'pending_review' && (
              <span className="text-[10px] font-semibold text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded">
                Aguardando revisão profissional
              </span>
            )}
            {task.professionalReviewStatus === 'reviewed' && (
              <span className="text-[10px] font-semibold text-emerald-800 bg-emerald-100 px-1.5 py-0.5 rounded">
                Revisado por {task.reviewedByName ?? 'profissional'}
              </span>
            )}
          </div>
          <div className="text-[11px] text-[#64748B] mt-0.5">
            {CRM_TASK_TYPE_LABELS[task.type]} · Prazo: {task.dueDate} ·{' '}
            {CRM_TASK_PRIORITY_LABELS[task.priority]}
            {lead ? ` · Lead: ${lead.name}` : ''}
            {(task.contactAttemptsCount ?? 0) > 0
              ? ` · Tentativas: ${task.contactAttemptsCount}`
              : ''}
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => handleRescheduleTask(task, 2)}
            icon={<CalendarClock className="w-3.5 h-3.5" />}
          >
            +2d
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => handleCompleteTask(task)}
            icon={<CheckCircle2 className="w-3.5 h-3.5" />}
          >
            Concluir
          </Button>
        </div>
      </div>
    );
  };

  const selectedTplLead = leads.find((l) => l.id === tplLeadId);
  const selectedTplProf = selectedTplLead?.interestProfessionalId
    ? profMap.get(selectedTplLead.interestProfessionalId)
    : snapshot.professionals[0];

  return (
    <div className="space-y-4">
      {/* Sub-navegação */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'central', label: 'Central de Tarefas' },
            { id: 'contatos', label: `Histórico de Contatos (${contactLogs.length})` },
            { id: 'modelos', label: `Modelos de Mensagens (${templates.length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubView(tab.id as typeof subView)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                subView === tab.id
                  ? 'bg-[#142D40] text-white'
                  : 'text-[#64748B] hover:bg-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            disabled={generatingFollowUps}
            icon={<RefreshCw className="w-3.5 h-3.5" />}
            onClick={handleGenerateFollowUps}
          >
            Gerar follow-ups
          </Button>
          <Button
            size="sm"
            variant="secondary"
            icon={<PhoneCall className="w-3.5 h-3.5" />}
            onClick={() => setContactModalOpen(true)}
          >
            Registrar contato
          </Button>
          <Button
            size="sm"
            variant="primary"
            icon={<Plus className="w-3.5 h-3.5" />}
            onClick={() => setTaskModalOpen(true)}
          >
            Nova tarefa
          </Button>
        </div>
      </div>

      {subView === 'central' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 space-y-4">
            {/* Atrasadas */}
            <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-red-700 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4" /> Tarefas atrasadas ({central.overdueTasks.length})
                </h3>
              </div>
              {central.overdueTasks.length === 0 ? (
                <p className="text-xs text-[#64748B]">Nenhuma tarefa comercial em atraso.</p>
              ) : (
                central.overdueTasks.map(renderTaskCard)
              )}
            </section>

            {/* Hoje */}
            <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
              <h3 className="text-xs font-semibold text-[#142D40]">
                Tarefas de hoje ({central.todayTasks.length})
              </h3>
              {central.todayTasks.length === 0 ? (
                <p className="text-xs text-[#64748B]">Sem tarefas programadas para hoje.</p>
              ) : (
                central.todayTasks.map(renderTaskCard)
              )}
            </section>

            {/* Próximas */}
            <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
              <h3 className="text-xs font-semibold text-[#142D40]">
                Próximas tarefas ({central.upcomingTasks.length})
              </h3>
              {central.upcomingTasks.length === 0 ? (
                <p className="text-xs text-[#64748B]">Sem próximas tarefas pendentes.</p>
              ) : (
                central.upcomingTasks.map(renderTaskCard)
              )}
            </section>
          </div>

          <div className="lg:col-span-5 space-y-4">
            {/* Leads sem contato registrado */}
            <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
              <h3 className="text-xs font-semibold text-[#142D40]">
                Leads sem contato registrado ({central.leadsWithoutContact.length})
              </h3>
              {central.leadsWithoutContact.length === 0 ? (
                <p className="text-xs text-[#64748B]">Todos os leads ativos possuem contato registrado.</p>
              ) : (
                central.leadsWithoutContact.map((l) => (
                  <div
                    key={l.id}
                    className="flex items-center justify-between gap-2 text-xs bg-[#F4F7FA] rounded-lg p-2.5 border border-slate-200"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-[#172B3A] truncate">{l.name}</div>
                      <div className="text-[11px] text-[#64748B]">
                        {l.phone} · 1º contato: {l.firstContactDate}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setContactLeadId(l.id);
                        setContactModalOpen(true);
                      }}
                    >
                      Registrar
                    </Button>
                  </div>
                ))
              )}
            </section>

            {/* Oportunidades sem próxima ação */}
            <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
              <h3 className="text-xs font-semibold text-[#142D40]">
                Oportunidades sem próxima ação ({central.opportunitiesWithoutNextAction.length})
              </h3>
              {central.opportunitiesWithoutNextAction.length === 0 ? (
                <p className="text-xs text-[#64748B]">Todas as oportunidades abertas possuem acompanhamento.</p>
              ) : (
                central.opportunitiesWithoutNextAction.map((o) => (
                  <div
                    key={o.id}
                    className="flex items-center justify-between gap-2 text-xs bg-[#F4F7FA] rounded-lg p-2.5 border border-slate-200"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-[#172B3A] truncate">
                        {o.code} · {o.serviceInterest}
                      </div>
                      <div className="text-[11px] text-[#64748B]">Resp.: {o.commercialOwnerName}</div>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setTaskOppId(o.id);
                        setTaskLeadId(o.leadId ?? '');
                        setTaskModalOpen(true);
                      }}
                    >
                      Criar tarefa
                    </Button>
                  </div>
                ))
              )}
            </section>

            {/* Orçamentos aguardando acompanhamento */}
            <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
              <h3 className="text-xs font-semibold text-[#142D40]">
                Orçamentos aguardando acompanhamento ({central.budgetsAwaitingFollowUp.length})
              </h3>
              {central.budgetsAwaitingFollowUp.length === 0 ? (
                <p className="text-xs text-[#64748B]">Sem propostas aguardando acompanhamento.</p>
              ) : (
                central.budgetsAwaitingFollowUp.map((b) => (
                  <div
                    key={b.id}
                    className="text-xs bg-[#F4F7FA] rounded-lg p-2.5 border border-slate-200 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-[#172B3A] truncate">
                        {b.code} · {b.title}
                      </div>
                      <div className="text-[11px] text-[#64748B]">
                        Situação: {b.status} · Validade: {b.validUntil ?? '—'}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </section>
          </div>
        </div>
      )}

      {subView === 'contatos' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 text-xs text-[#64748B]">
            Registro manual de contatos administrativos. Nenhuma integração externa com WhatsApp, telefonia ou redes sociais está ativa.
          </div>
          <div className="divide-y divide-slate-100">
            {contactLogs.map((log) => {
              const lead = log.leadId ? leadMap.get(log.leadId) : undefined;
              return (
                <div key={log.id} className="p-4 text-xs flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold text-[#172B3A]">
                      {CRM_CONTACT_CHANNEL_LABELS[log.contactType]} ·{' '}
                      {CRM_CONTACT_OUTCOME_LABELS[log.outcome]}
                      {lead ? ` — ${lead.name}` : ''}
                    </div>
                    <p className="text-[#172B3A] mt-1">{log.administrativeSummary}</p>
                    {log.nextAction && (
                      <p className="text-[11px] text-[#24677D] mt-0.5">
                        Próxima ação: {log.nextAction}
                      </p>
                    )}
                  </div>
                  <div className="text-[11px] text-[#64748B] shrink-0 text-right">
                    <div>{log.contactedAt.replace('T', ' ')}</div>
                    <div>{log.responsibleName}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {subView === 'modelos' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <label className="text-xs font-medium text-[#172B3A]">
                Pré-visualizar variáveis com lead:
              </label>
              <select
                value={tplLeadId}
                onChange={(e) => setTplLeadId(e.target.value)}
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Sem lead (placeholders)</option>
                {leads.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
            <Button
              size="sm"
              variant="primary"
              icon={<MessageSquare className="w-3.5 h-3.5" />}
              onClick={() => setTplModalOpen(true)}
            >
              Novo modelo
            </Button>
          </div>

          <div className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3.5 py-2">
            Modelos administrativos demonstrativos para cópia manual — sem envio automático, sem dados clínicos sensíveis e sem certificação jurídica ou de conformidade com normas de publicidade profissional.
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {templates.map((tpl) => {
              const rendered = renderCrmMessageTemplate(tpl.body, {
                nome: selectedTplLead?.name,
                profissional: selectedTplProf?.name,
                clinica: snapshot.clinic.tradeName || snapshot.clinic.name,
                data_avaliacao: todayIso,
                hora_avaliacao: '09:00',
              });
              return (
                <div key={tpl.id} className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-xs font-semibold text-[#142D40]">{tpl.name}</h4>
                      <span className="text-[10px] bg-slate-100 text-[#64748B] px-2 py-0.5 rounded">
                        {CRM_TEMPLATE_CATEGORY_LABELS[tpl.category]}
                      </span>
                    </div>
                    <p className="text-xs text-[#172B3A] bg-[#F4F7FA] border border-slate-200 rounded-lg p-2.5 mt-2 whitespace-pre-wrap">
                      {rendered}
                    </p>
                  </div>
                  <div className="flex justify-end">
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={<Copy className="w-3.5 h-3.5" />}
                      onClick={() => handleCopyText(rendered)}
                    >
                      Copiar texto manualmente
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Modal Nova Tarefa */}
      <Modal open={taskModalOpen} onClose={() => setTaskModalOpen(false)} title="Nova Tarefa Comercial">
        <div className="space-y-3">
          <p className="text-[11px] text-[#64748B]">
            Prioridade estritamente administrativa — nunca representa classificação clínica de urgência.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Tipo</label>
              <select
                value={taskType}
                onChange={(e) => setTaskType(e.target.value as CrmTaskType)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {Object.entries(CRM_TASK_TYPE_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Prazo *</label>
              <input
                type="date"
                value={taskDueDate}
                onChange={(e) => setTaskDueDate(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Lead</label>
              <select
                value={taskLeadId}
                onChange={(e) => setTaskLeadId(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Opcional</option>
                {leads.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">
                Prioridade administrativa
              </label>
              <select
                value={taskPriority}
                onChange={(e) => setTaskPriority(e.target.value as CrmTaskPriority)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {Object.entries(CRM_TASK_PRIORITY_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">Descrição *</label>
            <textarea
              rows={2}
              value={taskDesc}
              onChange={(e) => setTaskDesc(e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <Button size="sm" variant="ghost" onClick={() => setTaskModalOpen(false)}>
              Cancelar
            </Button>
            <Button size="sm" variant="primary" onClick={handleSaveTask}>
              Salvar tarefa
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal Registrar Contato Manual */}
      <Modal
        open={contactModalOpen}
        onClose={() => setContactModalOpen(false)}
        title="Registrar Contato Manual"
      >
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Lead</label>
              <select
                value={contactLeadId}
                onChange={(e) => setContactLeadId(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Selecionar lead...</option>
                {leads.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Oportunidade</label>
              <select
                value={contactOppId}
                onChange={(e) => setContactOppId(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Opcional</option>
                {opps.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.code} · {o.serviceInterest}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Tipo de contato</label>
              <select
                value={contactType}
                onChange={(e) => setContactType(e.target.value as CrmContactChannelType)}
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
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Resultado</label>
              <select
                value={contactOutcome}
                onChange={(e) => setContactOutcome(e.target.value as CrmContactOutcome)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {Object.entries(CRM_CONTACT_OUTCOME_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">
              Resumo administrativo *
            </label>
            <textarea
              rows={2}
              value={contactSummary}
              onChange={(e) => setContactSummary(e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">Próxima ação</label>
            <input
              type="text"
              value={contactNextAction}
              onChange={(e) => setContactNextAction(e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <Button size="sm" variant="ghost" onClick={() => setContactModalOpen(false)}>
              Cancelar
            </Button>
            <Button size="sm" variant="primary" onClick={handleSaveContact}>
              Registrar contato
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal Novo Modelo de Mensagem */}
      <Modal
        open={tplModalOpen}
        onClose={() => setTplModalOpen(false)}
        title="Novo Modelo Administrativo de Mensagem"
      >
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Nome *</label>
              <input
                type="text"
                value={tplName}
                onChange={(e) => setTplName(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Categoria</label>
              <select
                value={tplCategory}
                onChange={(e) => setTplCategory(e.target.value as CrmMessageTemplateCategory)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {Object.entries(CRM_TEMPLATE_CATEGORY_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">
              Texto (variáveis: {'{{nome}}'}, {'{{profissional}}'}, {'{{clinica}}'},{' '}
              {'{{data_avaliacao}}'}, {'{{hora_avaliacao}}'}) *
            </label>
            <textarea
              rows={4}
              value={tplBody}
              onChange={(e) => setTplBody(e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <Button size="sm" variant="ghost" onClick={() => setTplModalOpen(false)}>
              Cancelar
            </Button>
            <Button size="sm" variant="primary" onClick={handleSaveTemplate}>
              Salvar modelo
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
