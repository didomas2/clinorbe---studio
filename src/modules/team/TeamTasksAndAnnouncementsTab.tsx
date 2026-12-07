import React, { useMemo, useState } from 'react';
import { Bell, CheckCircle2, ClipboardCheck, Megaphone, Repeat } from 'lucide-react';
import { useSession } from '@/src/app/SessionContext';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { InputField, SelectField } from '@/src/components/ui/FormFields';
import { canUserAccessInternalTaskCategory } from '@/src/domain/organization/organizationAndTeamRules';
import { addDaysToIsoDate, getTodayIsoDate } from '@/src/lib/date';
import { teamService } from '@/src/services/teamService';
import type {
  AnnouncementTargetScope,
  ClinicDataSnapshot,
  InternalTaskCategory,
  InternalTaskPriority,
  InternalTaskStatus,
  RecurringTaskFrequency,
} from '@/src/types/models';

const CATEGORY_LABELS: Record<InternalTaskCategory, string> = {
  comercial: 'Comercial / CRM',
  administrativa: 'Administrativa',
  operacional: 'Operacional',
  financeira: 'Financeira',
  estoque: 'Estoque',
  pendencia_assistencial: 'Pendência assistencial',
};

interface Props {
  snapshot: ClinicDataSnapshot;
  onRefresh: () => Promise<void>;
}

export function TeamTasksAndAnnouncementsTab({ snapshot, onRefresh }: Props) {
  const { session, effectivePermissions, activeProfessional } = useSession();
  const { showToast } = useToast();
  const todayIso = getTodayIsoDate(snapshot.clinic.timezone);
  const currentUserId = session?.userId ?? 'demo-user';

  const allTasks = snapshot.internalTasks ?? [];
  const templates = snapshot.recurringTaskTemplates ?? [];
  const announcements = snapshot.internalAnnouncements ?? [];

  // Filtra tarefas conforme permissões reais do usuário ativo
  const visibleTasks = useMemo(
    () =>
      allTasks.filter((t) => canUserAccessInternalTaskCategory(t.category, effectivePermissions)),
    [allTasks, effectivePermissions]
  );

  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const filteredTasks = useMemo(
    () =>
      categoryFilter === 'all'
        ? visibleTasks
        : visibleTasks.filter((t) => t.category === categoryFilter),
    [visibleTasks, categoryFilter]
  );

  // Nova tarefa
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<InternalTaskCategory>('operacional');
  const [responsibleName, setResponsibleName] = useState(
    activeProfessional?.name ?? 'Colaboradora Demo 001 (Recepção)'
  );
  const [dueDate, setDueDate] = useState(todayIso);
  const [priority, setPriority] = useState<InternalTaskPriority>('media');
  const [description, setDescription] = useState('');

  // Nova recorrência
  const [recTitle, setRecTitle] = useState('');
  const [recFreq, setRecFreq] = useState<RecurringTaskFrequency>('semanal');
  const [recCategory, setRecCategory] = useState<InternalTaskCategory>('operacional');

  // Novo aviso administrativo interno
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annScope, setAnnScope] = useState<AnnouncementTargetScope>('organizacao');
  const [annValidUntil, setAnnValidUntil] = useState(addDaysToIsoDate(todayIso, 15));

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await teamService.createInternalTask({
      category,
      title,
      description,
      responsibleKind: 'user',
      responsibleId: currentUserId,
      responsibleName,
      dueDate,
      priority,
    });
    if (!res.ok) {
      showToast({ variant: 'error', title: 'Erro ao criar tarefa', description: res.error });
      return;
    }
    setTitle('');
    setDescription('');
    await onRefresh();
    showToast({ variant: 'success', title: 'Tarefa registrada na Central Unificada' });
  };

  const handleCreateRecurring = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await teamService.createRecurringTaskTemplate({
      category: recCategory,
      title: recTitle,
      description: 'Rotina operacional recorrente demonstrativa.',
      responsibleName: activeProfessional?.name ?? 'Equipe operacional',
      frequency: recFreq,
      priority: 'media',
    });
    if (!res.ok) {
      showToast({ variant: 'error', title: 'Erro na recorrência', description: res.error });
      return;
    }
    setRecTitle('');
    await onRefresh();
    showToast({ variant: 'success', title: 'Modelo de tarefa recorrente criado' });
  };

  const handleCreateAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await teamService.createInternalAnnouncement({
      title: annTitle,
      body: annBody,
      targetScope: annScope,
      validUntil: annValidUntil,
      authorUserId: currentUserId,
      authorName: activeProfessional?.name ?? 'Administrador Demo',
    });
    if (!res.ok) {
      showToast({ variant: 'error', title: 'Erro ao publicar aviso', description: res.error });
      return;
    }
    setAnnTitle('');
    setAnnBody('');
    await onRefresh();
    showToast({ variant: 'success', title: 'Aviso administrativo interno publicado' });
  };

  return (
    <div className="space-y-6">
      {/* Central Unificada de Tarefas */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <ClipboardCheck className="w-4 h-4 text-[#24677D]" />
            <h2 className="text-sm font-semibold text-[#142D40]">
              Central Unificada de Tarefas Internas ({visibleTasks.length} visíveis para seu papel)
            </h2>
          </div>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 text-[#172B3A]"
            aria-label="Filtrar categoria de tarefa"
          >
            <option value="all">Todas as categorias autorizadas</option>
            {(Object.keys(CATEGORY_LABELS) as InternalTaskCategory[]).map((k) => (
              <option key={k} value={k}>
                {CATEGORY_LABELS[k]}
              </option>
            ))}
          </select>
        </div>

        <form onSubmit={(e) => void handleCreateTask(e)} className="grid grid-cols-1 md:grid-cols-6 gap-3 items-end">
          <div className="md:col-span-2">
            <InputField
              label="Título da tarefa"
              required
              placeholder="Ex.: Conferir agenda cirúrgica da semana"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <SelectField
            label="Categoria"
            value={category}
            onChange={(e) => setCategory(e.target.value as InternalTaskCategory)}
            options={(Object.keys(CATEGORY_LABELS) as InternalTaskCategory[]).map((k) => ({
              value: k,
              label: CATEGORY_LABELS[k],
            }))}
          />
          <InputField
            label="Responsável"
            value={responsibleName}
            onChange={(e) => setResponsibleName(e.target.value)}
          />
          <InputField label="Prazo" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          <Button type="submit" variant="primary" size="sm">
            Nova tarefa
          </Button>
        </form>

        <div className="divide-y divide-slate-100 text-xs">
          {filteredTasks.map((t) => (
            <div key={t.id} className="py-2.5 flex items-center justify-between gap-3 flex-wrap">
              <div>
                <div className="font-medium text-[#172B3A]">
                  {t.title}{' '}
                  <span className="text-[11px] font-normal text-[#24677D]">
                    [{CATEGORY_LABELS[t.category]}]
                  </span>
                </div>
                <div className="text-[11px] text-[#64748B]">
                  Responsável: {t.responsibleName} · Prazo: {t.dueDate} · Prioridade: {t.priority}
                  {t.occurrenceKey ? ` · Recorrência (${t.occurrenceKey.split(':')[1]})` : ''}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={t.status}
                  onChange={async (e) => {
                    const res = await teamService.updateInternalTaskStatus(
                      t.id,
                      e.target.value as InternalTaskStatus
                    );
                    if (res.ok) await onRefresh();
                  }}
                  className="text-xs border border-slate-300 rounded px-2 py-1 text-[#172B3A]"
                  aria-label={`Status da tarefa ${t.title}`}
                >
                  <option value="pendente">Pendente</option>
                  <option value="em_andamento">Em andamento</option>
                  <option value="aguardando_informacao">Aguardando informação</option>
                  <option value="concluida">Concluída</option>
                  <option value="cancelada">Cancelada</option>
                </select>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Tarefas Recorrentes (Idempotentes) + Avisos Internos */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Repeat className="w-4 h-4 text-[#24677D]" />
            <h2 className="text-sm font-semibold text-[#142D40]">
              Rotinas Recorrentes (Geração Idempotente)
            </h2>
          </div>

          <form onSubmit={(e) => void handleCreateRecurring(e)} className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-end">
            <InputField
              label="Título da rotina"
              required
              placeholder="Ex.: Conferir esterilização"
              value={recTitle}
              onChange={(e) => setRecTitle(e.target.value)}
            />
            <SelectField
              label="Frequência"
              value={recFreq}
              onChange={(e) => setRecFreq(e.target.value as RecurringTaskFrequency)}
              options={[
                { value: 'diaria', label: 'Diária' },
                { value: 'semanal', label: 'Semanal' },
                { value: 'quinzenal', label: 'Quinzenal' },
                { value: 'mensal', label: 'Mensal' },
              ]}
            />
            <Button type="submit" variant="secondary" size="sm">
              Salvar modelo
            </Button>
          </form>

          <div className="divide-y divide-slate-100 text-xs">
            {templates.map((tpl) => (
              <div key={tpl.id} className="py-2.5 flex items-center justify-between gap-2">
                <div>
                  <div className="font-medium text-[#172B3A]">{tpl.title}</div>
                  <div className="text-[11px] text-[#64748B]">
                    {tpl.frequency} · {tpl.responsibleName}
                  </div>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={async () => {
                    const res = await teamService.materializeRecurringTask(tpl.id, todayIso);
                    if (res.ok && res.data) {
                      await onRefresh();
                      showToast({
                        variant: 'info',
                        title: res.data.alreadyExisted
                          ? 'Ocorrência já existe para este período (sem duplicação)'
                          : 'Ocorrência gerada na Central de Tarefas',
                      });
                    }
                  }}
                >
                  Gerar período atual
                </Button>
              </div>
            ))}
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-[#24677D]" />
              <h2 className="text-sm font-semibold text-[#142D40]">
                Avisos Administrativos Internos
              </h2>
            </div>
            <span className="text-[11px] text-[#64748B]">
              Não inserir dados clínicos sensíveis
            </span>
          </div>

          <form onSubmit={(e) => void handleCreateAnnouncement(e)} className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="sm:col-span-2">
                <InputField
                  label="Título do aviso"
                  required
                  value={annTitle}
                  onChange={(e) => setAnnTitle(e.target.value)}
                />
              </div>
              <SelectField
                label="Destinatários"
                value={annScope}
                onChange={(e) => setAnnScope(e.target.value as AnnouncementTargetScope)}
                options={[
                  { value: 'organizacao', label: 'Toda organização' },
                  { value: 'unidade', label: 'Unidade' },
                  { value: 'equipe', label: 'Equipe' },
                ]}
              />
            </div>
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <InputField
                  label="Conteúdo administrativo"
                  required
                  value={annBody}
                  onChange={(e) => setAnnBody(e.target.value)}
                />
              </div>
              <Button type="submit" variant="primary" size="sm">
                Publicar
              </Button>
            </div>
          </form>

          <div className="divide-y divide-slate-100 text-xs">
            {announcements.map((a) => {
              const isRead = a.readByUserIds.includes(currentUserId);
              return (
                <div key={a.id} className="py-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#142D40] flex items-center gap-1.5">
                      <Bell className="w-3.5 h-3.5 text-[#24677D]" />
                      {a.title}
                    </span>
                    {isRead ? (
                      <span className="text-[11px] text-emerald-700 flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" /> Lido ({a.readByUserIds.length})
                      </span>
                    ) : (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={async () => {
                          const res = await teamService.markAnnouncementRead(a.id, currentUserId);
                          if (res.ok) await onRefresh();
                        }}
                      >
                        Marcar como lido
                      </Button>
                    )}
                  </div>
                  <p className="text-[#64748B] leading-relaxed">{a.body}</p>
                  <div className="text-[11px] text-slate-400">
                    Por {a.authorName} · Escopo: {a.targetScope} · Válido até {a.validUntil}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
