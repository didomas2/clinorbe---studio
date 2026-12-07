import React, { useMemo, useState } from 'react';
import { Archive, CheckCircle2, Edit3, Plus, Target } from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { Modal } from '@/src/components/ui/Modal';
import {
  evaluateManagerialGoal,
  formatKpiValue,
  GOAL_METRIC_METADATA,
  resolveGoalCurrentValue,
} from '@/src/domain/analytics/goalsAlertsAndDiagnosticsRules';
import { parseCurrencyInputToCents } from '@/src/domain/financialMath';
import { formatIsoDatePtBr } from '@/src/lib/date';
import type { ClinicDataSnapshot } from '@/src/repositories/contracts';
import { analyticsService, ManagerialGoalInput } from '@/src/services/analyticsService';
import type {
  ManagerialGoal,
  ManagerialGoalDirection,
  ManagerialGoalMetricKey,
} from '@/src/types/analytics';

interface Props {
  snapshot: ClinicDataSnapshot;
  todayIso: string;
  onRefresh: () => Promise<void>;
}

export function AnalyticsGoalsTab({ snapshot, todayIso, onRefresh }: Props) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<ManagerialGoal | null>(null);
  const [archivingGoal, setArchivingGoal] = useState<ManagerialGoal | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Form state
  const [title, setTitle] = useState('');
  const [metricKey, setMetricKey] = useState<ManagerialGoalMetricKey>('recognized_billing_cents');
  const [direction, setDirection] = useState<ManagerialGoalDirection>('increase');
  const [targetInput, setTargetInput] = useState('');
  const [periodStart, setPeriodStart] = useState(`${todayIso.slice(0, 7)}-01`);
  const [periodEnd, setPeriodEnd] = useState(todayIso);
  const [professionalId, setProfessionalId] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const evaluatedGoals = useMemo(() => {
    return (snapshot.managerialGoals ?? [])
      .filter((g) => g.active)
      .map((goal) => {
        const currentVal = resolveGoalCurrentValue(goal, snapshot, todayIso);
        return evaluateManagerialGoal(goal, currentVal, todayIso);
      });
  }, [snapshot, todayIso]);

  const profMap = useMemo(
    () => new Map(snapshot.professionals.map((p) => [p.id, p.name])),
    [snapshot.professionals]
  );

  const openCreateModal = () => {
    setEditingGoal(null);
    setTitle('');
    setMetricKey('recognized_billing_cents');
    setDirection('increase');
    setTargetInput('');
    setPeriodStart(`${todayIso.slice(0, 7)}-01`);
    setPeriodEnd(todayIso);
    setProfessionalId('');
    setNotes('');
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (goal: ManagerialGoal) => {
    setEditingGoal(goal);
    setTitle(goal.title);
    setMetricKey(goal.metricKey);
    setDirection(goal.direction);
    if (goal.unit === 'currency_cents') {
      setTargetInput((goal.targetValue / 100).toFixed(2).replace('.', ','));
    } else {
      setTargetInput(String(goal.targetValue).replace('.', ','));
    }
    setPeriodStart(goal.periodStart);
    setPeriodEnd(goal.periodEnd);
    setProfessionalId(goal.professionalId ?? '');
    setNotes(goal.notes ?? '');
    setFormError(null);
    setModalOpen(true);
  };

  const handleMetricChange = (nextKey: ManagerialGoalMetricKey) => {
    setMetricKey(nextKey);
    setDirection(GOAL_METRIC_METADATA[nextKey].defaultDirection);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const meta = GOAL_METRIC_METADATA[metricKey];
    let parsedTarget: number | null = null;

    if (meta.unit === 'currency_cents') {
      parsedTarget = parseCurrencyInputToCents(targetInput);
      if (parsedTarget === null) {
        setFormError('Informe um valor monetário pt-BR válido (ex.: 35.000,00).');
        return;
      }
    } else {
      const normalized = targetInput.trim().replace(',', '.');
      const num = Number(normalized);
      if (!normalized || !Number.isFinite(num) || num < 0) {
        setFormError('Informe um valor numérico válido para a meta.');
        return;
      }
      parsedTarget = num;
    }

    const payload: ManagerialGoalInput = {
      title,
      metricKey,
      direction,
      targetValue: parsedTarget,
      periodStart,
      periodEnd,
      professionalId: professionalId || undefined,
      notes: notes || undefined,
      active: true,
    };

    const res = editingGoal
      ? await analyticsService.updateManagerialGoal(editingGoal.id, payload)
      : await analyticsService.createManagerialGoal(payload);

    if (!res.ok) {
      setFormError(res.error ?? 'Erro ao salvar meta gerencial.');
      return;
    }

    setModalOpen(false);
    setFeedback({
      kind: 'ok',
      text: editingGoal ? 'Meta gerencial atualizada.' : 'Nova meta gerencial cadastrada.',
    });
    await onRefresh();
  };

  const handleArchive = async () => {
    if (!archivingGoal) return;
    const res = await analyticsService.archiveManagerialGoal(archivingGoal.id);
    setArchivingGoal(null);
    if (!res.ok) {
      setFeedback({ kind: 'err', text: res.error ?? 'Falha ao arquivar meta.' });
      return;
    }
    setFeedback({ kind: 'ok', text: 'Meta arquivada.' });
    await onRefresh();
  };

  const achievedCount = evaluatedGoals.filter((e) => e.achieved).length;

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[#172B3A]">
            Metas Gerenciais Ativas ({evaluatedGoals.length}) · {achievedCount} atingida(s)
          </h2>
          <p className="text-xs text-[#64748B] mt-0.5">
            Suporta metas de crescimento (≥ alvo) e redução (≤ alvo) com projeção linear simples
            sem inteligência artificial.
          </p>
        </div>
        <Button
          variant="primary"
          size="sm"
          icon={<Plus className="w-4 h-4" />}
          onClick={openCreateModal}
        >
          Nova meta
        </Button>
      </div>

      {feedback && (
        <div
          className={`px-4 py-2.5 rounded-lg text-xs border ${
            feedback.kind === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Goals Grid */}
      {evaluatedGoals.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8">
          <EmptyState
            icon={<Target className="w-5 h-5" />}
            title="Nenhuma meta gerencial ativa"
            description="Cadastre metas financeiras, operacionais ou comerciais para acompanhar atingimento e ritmo linear."
            action={
              <Button variant="primary" size="sm" onClick={openCreateModal}>
                Criar primeira meta
              </Button>
            }
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {evaluatedGoals.map((ev) => {
            const { goal } = ev;
            const barPct = Math.min(100, Math.max(0, ev.progressPercent ?? 0));
            return (
              <div
                key={goal.id}
                className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`text-[10px] font-medium px-2 py-0.5 rounded border ${
                            ev.achieved
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : ev.dataBasis === 'indisponivel'
                                ? 'bg-slate-100 text-slate-600 border-slate-200'
                                : 'bg-sky-50 text-[#142D40] border-sky-200'
                          }`}
                        >
                          {ev.achieved
                            ? 'Meta atingida'
                            : ev.dataBasis === 'indisponivel'
                              ? 'Indisponível'
                              : goal.direction === 'increase'
                                ? 'Meta de crescimento (≥)'
                                : 'Meta de redução (≤)'}
                        </span>
                        {goal.professionalId && (
                          <span className="text-[10px] text-[#64748B] bg-slate-50 border border-slate-200 rounded px-2 py-0.5">
                            {profMap.get(goal.professionalId) ?? 'Profissional'}
                          </span>
                        )}
                      </div>
                      <h3 className="text-sm font-semibold text-[#172B3A] mt-2">{goal.title}</h3>
                      <p className="text-[11px] text-[#64748B]">
                        {GOAL_METRIC_METADATA[goal.metricKey]?.label} ·{' '}
                        {formatIsoDatePtBr(goal.periodStart)} a {formatIsoDatePtBr(goal.periodEnd)}
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditModal(goal)}
                        title="Editar meta"
                        className="p-1.5 rounded-md text-[#64748B] hover:text-[#142D40] hover:bg-slate-100 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setArchivingGoal(goal)}
                        title="Arquivar meta"
                        className="p-1.5 rounded-md text-[#64748B] hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                      >
                        <Archive className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Numbers */}
                  <div className="grid grid-cols-3 gap-2 mt-4 bg-[#F4F7FA] rounded-lg p-3 text-xs">
                    <div>
                      <div className="text-[10px] text-[#64748B]">Apurado atual</div>
                      <div className="font-mono font-semibold text-[#142D40] mt-0.5">
                        {formatKpiValue(ev.currentValue, goal.unit)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[#64748B]">
                        Alvo ({goal.direction === 'increase' ? '≥' : '≤'})
                      </div>
                      <div className="font-mono font-semibold text-[#24677D] mt-0.5">
                        {formatKpiValue(goal.targetValue, goal.unit)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[#64748B]">Projeção linear</div>
                      <div className="font-mono font-semibold text-[#172B3A] mt-0.5">
                        {formatKpiValue(ev.projectedEndValue, goal.unit)}
                      </div>
                    </div>
                  </div>

                  {/* Progress Bar */}
                  <div className="mt-3">
                    <div className="flex items-center justify-between text-[11px] mb-1">
                      <span className="text-[#64748B]">Progresso de atingimento</span>
                      <span className="font-mono font-semibold text-[#142D40] flex items-center gap-1">
                        {ev.achieved && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />}
                        {ev.progressPercent !== null
                          ? `${ev.progressPercent.toFixed(1).replace('.', ',')}%`
                          : 'Indisponível'}
                      </span>
                    </div>
                    <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all ${
                          ev.achieved ? 'bg-emerald-600' : 'bg-[#24677D]'
                        }`}
                        style={{ width: `${barPct}%` }}
                      />
                    </div>
                  </div>
                </div>

                <div className="pt-2.5 border-t border-slate-100 text-[11px] text-[#64748B]">
                  <p>{ev.projectionHypothesis}</p>
                  {goal.notes && <p className="mt-1 italic">{goal.notes}</p>}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Goal Create / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingGoal ? 'Editar meta gerencial' : 'Nova meta gerencial'}
        subtitle="Indicadores calculados diretamente a partir dos registros do período definido."
        size="md"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {formError && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
              {formError}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">
              Título da meta *
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex.: Meta mensal de faturamento reconhecido"
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Indicador *</label>
              <select
                value={metricKey}
                onChange={(e) => handleMetricChange(e.target.value as ManagerialGoalMetricKey)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {Object.entries(GOAL_METRIC_METADATA).map(([k, m]) => (
                  <option key={k} value={k}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Direção *</label>
              <select
                value={direction}
                onChange={(e) => setDirection(e.target.value as ManagerialGoalDirection)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="increase">Crescimento (atingir ≥ alvo)</option>
                <option value="decrease">Redução (manter ≤ alvo)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">
                Valor-alvo * ({GOAL_METRIC_METADATA[metricKey].unit === 'currency_cents' ? 'R$' : GOAL_METRIC_METADATA[metricKey].unit === 'percent' ? '%' : 'qtd/h'})
              </label>
              <input
                type="text"
                required
                value={targetInput}
                onChange={(e) => setTargetInput(e.target.value)}
                placeholder={
                  GOAL_METRIC_METADATA[metricKey].unit === 'currency_cents'
                    ? '35.000,00'
                    : GOAL_METRIC_METADATA[metricKey].unit === 'percent'
                      ? '75'
                      : '15'
                }
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">
                Data inicial *
              </label>
              <input
                type="date"
                required
                value={periodStart}
                onChange={(e) => setPeriodStart(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Data final *</label>
              <input
                type="date"
                required
                value={periodEnd}
                onChange={(e) => setPeriodEnd(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">
              Profissional (opcional — deixe em branco para toda a clínica)
            </label>
            <select
              value={professionalId}
              onChange={(e) => setProfessionalId(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="">Toda a clínica</option>
              {snapshot.professionals
                .filter((p) => p.active)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.specialty})
                  </option>
                ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">
              Observações / Hipóteses
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => setModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" size="sm">
              {editingGoal ? 'Salvar alterações' : 'Cadastrar meta'}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(archivingGoal)}
        onClose={() => setArchivingGoal(null)}
        onConfirm={handleArchive}
        title="Arquivar meta gerencial"
        description={`Deseja arquivar a meta "${archivingGoal?.title ?? ''}"? Ela deixará de aparecer na listagem ativa.`}
        confirmLabel="Arquivar"
        variant="danger"
      />
    </div>
  );
}
