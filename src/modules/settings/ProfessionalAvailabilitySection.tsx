import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  Check,
  Copy,
  Plus,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import {
  WEEKDAY_ORDER,
  createDefaultStandardAvailabilityDays,
  createEmptyAvailabilityDays,
  findAffectedFutureAppointmentsForAvailability,
  validateAvailabilityDays,
} from '@/src/domain/availabilityRules';
import { formatIsoDatePtBr, getTodayIsoDate } from '@/src/lib/date';
import { WEEKDAY_LABELS, WEEKDAY_SHORT_LABELS } from '@/src/lib/locale';
import { generateUuid } from '@/src/lib/uuid';
import { clinicService } from '@/src/services/clinicService';
import { ClinicDataSnapshot } from '@/src/repositories/contracts';
import { Appointment, DayAvailabilityConfig, WeekdayKey } from '@/src/types/models';

interface ProfessionalAvailabilitySectionProps {
  snapshot: ClinicDataSnapshot;
  defaultProfessionalId: string;
  onSaved: () => Promise<void>;
}

export function ProfessionalAvailabilitySection({
  snapshot,
  defaultProfessionalId,
  onSaved,
}: ProfessionalAvailabilitySectionProps) {
  const { showToast } = useToast();

  const [selectedProfId, setSelectedProfId] = useState(defaultProfessionalId);
  const [days, setDays] = useState<Record<WeekdayKey, DayAvailabilityConfig>>(() =>
    createEmptyAvailabilityDays()
  );
  const [copySourceDay, setCopySourceDay] = useState<WeekdayKey | null>(null);
  const [copyTargets, setCopyTargets] = useState<WeekdayKey[]>([]);
  const [saving, setSaving] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [affectedFutureModalOpen, setAffectedFutureModalOpen] = useState(false);
  const [affectedFutureAppts, setAffectedFutureAppts] = useState<Appointment[]>([]);

  useEffect(() => {
    if (!selectedProfId && defaultProfessionalId) {
      setSelectedProfId(defaultProfessionalId);
    }
  }, [defaultProfessionalId, selectedProfId]);

  const currentAvailability = useMemo(
    () =>
      snapshot.professionalAvailabilities.find((a) => a.professionalId === selectedProfId) ?? null,
    [snapshot.professionalAvailabilities, selectedProfId]
  );

  useEffect(() => {
    setCopySourceDay(null);
    setCopyTargets([]);
    if (currentAvailability) {
      const cloned = Object.fromEntries(
        WEEKDAY_ORDER.map((k) => {
          const cfg = currentAvailability.days[k];
          return [
            k,
            {
              day: k,
              enabled: cfg?.enabled ?? false,
              periods: (cfg?.periods ?? []).map((p) => ({ ...p })),
            },
          ];
        })
      ) as Record<WeekdayKey, DayAvailabilityConfig>;
      setDays(cloned);
    } else {
      setDays(createDefaultStandardAvailabilityDays());
    }
  }, [currentAvailability, selectedProfId]);

  const validation = useMemo(() => validateAvailabilityDays(days), [days]);

  const toggleDayEnabled = (dayKey: WeekdayKey) => {
    setDays((prev) => {
      const curr = prev[dayKey];
      const nextEnabled = !curr.enabled;
      const nextPeriods =
        nextEnabled && curr.periods.length === 0
          ? [{ id: generateUuid(), startTime: '08:00', endTime: '12:00', label: 'Manhã' }]
          : curr.periods;
      return {
        ...prev,
        [dayKey]: { ...curr, enabled: nextEnabled, periods: nextPeriods },
      };
    });
  };

  const addPeriod = (dayKey: WeekdayKey) => {
    setDays((prev) => {
      const curr = prev[dayKey];
      const last = [...curr.periods].sort((a, b) => a.startTime.localeCompare(b.startTime)).pop();
      const newPeriod = last && last.endTime <= '12:00'
        ? { id: generateUuid(), startTime: '14:00', endTime: '18:00', label: 'Tarde' }
        : { id: generateUuid(), startTime: '08:00', endTime: '12:00', label: '' };
      return {
        ...prev,
        [dayKey]: {
          ...curr,
          enabled: true,
          periods: [...curr.periods, newPeriod],
        },
      };
    });
  };

  const applyLunchSplitPreset = (dayKey: WeekdayKey) => {
    setDays((prev) => ({
      ...prev,
      [dayKey]: {
        day: dayKey,
        enabled: true,
        periods: [
          { id: generateUuid(), startTime: '08:00', endTime: '12:00', label: 'Manhã' },
          { id: generateUuid(), startTime: '14:00', endTime: '18:00', label: 'Tarde' },
        ],
      },
    }));
  };

  const updatePeriod = (
    dayKey: WeekdayKey,
    periodId: string,
    field: 'startTime' | 'endTime' | 'label',
    value: string
  ) => {
    setDays((prev) => ({
      ...prev,
      [dayKey]: {
        ...prev[dayKey],
        periods: prev[dayKey].periods.map((p) =>
          p.id === periodId ? { ...p, [field]: value } : p
        ),
      },
    }));
  };

  const removePeriod = (dayKey: WeekdayKey, periodId: string) => {
    setDays((prev) => {
      const nextPeriods = prev[dayKey].periods.filter((p) => p.id !== periodId);
      return {
        ...prev,
        [dayKey]: {
          ...prev[dayKey],
          enabled: nextPeriods.length > 0 ? prev[dayKey].enabled : false,
          periods: nextPeriods,
        },
      };
    });
  };

  const openCopyPanel = (dayKey: WeekdayKey) => {
    if (copySourceDay === dayKey) {
      setCopySourceDay(null);
      return;
    }
    setCopySourceDay(dayKey);
    setCopyTargets(
      WEEKDAY_ORDER.filter((d) => d !== dayKey && d !== 'sun')
    );
  };

  const applyCopy = () => {
    if (!copySourceDay || copyTargets.length === 0) return;
    const sourceCfg = days[copySourceDay];
    setDays((prev) => {
      const next = { ...prev };
      for (const target of copyTargets) {
        next[target] = {
          day: target,
          enabled: sourceCfg.enabled,
          periods: sourceCfg.periods.map((p) => ({
            ...p,
            id: generateUuid(),
          })),
        };
      }
      return next;
    });
    showToast({
      variant: 'info',
      title: 'Configuração copiada',
      description: `Horários de ${WEEKDAY_LABELS[copySourceDay]} replicados para ${copyTargets.length} dia(s). Clique em Salvar para persistir.`,
    });
    setCopySourceDay(null);
  };

  const persistAvailability = async () => {
    if (!selectedProfId) return;
    setSaving(true);
    const res = await clinicService.saveProfessionalAvailability(selectedProfId, days);
    setSaving(false);
    setAffectedFutureModalOpen(false);

    if (!res.ok) {
      showToast({
        variant: 'error',
        title: 'Erro ao salvar disponibilidade',
        description: res.error,
      });
      return;
    }

    await onSaved();
    showToast({
      variant: 'success',
      title: 'Disponibilidade salva',
      description:
        affectedFutureAppts.length > 0
          ? `Horários atualizados. ${affectedFutureAppts.length} atendimento(s) futuro(s) foram preservados.`
          : 'Os horários de atendimento do profissional já estão ativos na agenda.',
    });
  };

  const handleSaveClick = async () => {
    if (!validation.valid) {
      showToast({
        variant: 'error',
        title: 'Revise os horários informados',
        description: validation.firstError,
      });
      return;
    }

    const todayIso = getTodayIsoDate(snapshot.clinic.timezone);
    const affected = findAffectedFutureAppointmentsForAvailability({
      professionalId: selectedProfId,
      organizationId: snapshot.selectedOrganizationId,
      days,
      appointments: snapshot.appointments,
      todayIso,
      timezone: snapshot.clinic.timezone,
    });

    if (affected.length > 0) {
      setAffectedFutureAppts(affected);
      setAffectedFutureModalOpen(true);
      return;
    }

    await persistAvailability();
  };

  const handleConfirmClear = async () => {
    if (!selectedProfId) return;
    setClearing(true);
    const res = await clinicService.clearProfessionalAvailability(selectedProfId);
    setClearing(false);
    setConfirmClearOpen(false);

    if (!res.ok) {
      showToast({
        variant: 'error',
        title: 'Erro ao remover configuração',
        description: res.error,
      });
      return;
    }

    await onSaved();
    showToast({
      variant: 'info',
      title: 'Disponibilidade removida',
      description: 'O profissional voltou ao modo "Horários não configurados".',
    });
  };

  const patientMap = new Map(snapshot.patients.map((p) => [p.id, p]));
  const selectedProf = snapshot.professionals.find((p) => p.id === selectedProfId);

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
        <div className="flex items-start gap-2.5">
          <CalendarClock className="w-4 h-4 text-[#24677D] mt-0.5 shrink-0" />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-[#172B3A]">
                Disponibilidade e Horários de Atendimento
              </h2>
              <span
                className={`text-[11px] font-medium px-2 py-0.5 rounded border ${
                  currentAvailability
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-slate-100 border-slate-200 text-[#64748B]'
                }`}
              >
                {currentAvailability ? 'Expediente configurado' : 'Horários não configurados'}
              </span>
            </div>
            <p className="text-xs text-[#64748B] mt-0.5">
              Fuso horário da clínica:{' '}
              <span className="font-mono text-[#172B3A]">{snapshot.clinic.timezone}</span>.
              Profissionais sem configuração mantêm a agenda livre (sem restrição de expediente).
            </p>
          </div>
        </div>

        <select
          aria-label="Selecionar profissional para configurar disponibilidade"
          value={selectedProfId}
          onChange={(e) => setSelectedProfId(e.target.value)}
          className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#24677D]/25 focus:border-[#24677D]"
        >
          {snapshot.professionals.map((prof) => (
            <option key={prof.id} value={prof.id}>
              {prof.name} ({prof.category})
            </option>
          ))}
        </select>
      </div>

      {!currentAvailability && (
        <div className="p-3 rounded-lg bg-[#F4F7FA] border border-slate-200 text-xs text-[#172B3A]">
          <span className="font-semibold">{selectedProf?.name}</span> está atualmente como{' '}
          <strong>Horários não configurados</strong>. Ajuste os períodos abaixo e clique em{' '}
          <strong>Salvar disponibilidade</strong> caso deseje definir o expediente semanal deste
          profissional.
        </div>
      )}

      {/* 7-Day Editor */}
      <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
        {WEEKDAY_ORDER.map((dayKey) => {
          const cfg = days[dayKey];
          const dayError = validation.errorsByDay[dayKey];
          const isCopySource = copySourceDay === dayKey;

          return (
            <div
              key={dayKey}
              className={`p-3.5 sm:p-4 space-y-3 ${
                cfg.enabled ? 'bg-white' : 'bg-[#F4F7FA]/70'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={cfg.enabled}
                      onChange={() => toggleDayEnabled(dayKey)}
                      className="w-4 h-4 accent-[#142D40] rounded cursor-pointer"
                    />
                    <span className="text-sm font-semibold text-[#142D40]">
                      {WEEKDAY_LABELS[dayKey]}
                    </span>
                  </label>

                  <span className="text-xs text-[#64748B]">
                    {cfg.enabled ? 'Com expediente' : 'Sem expediente'}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {cfg.enabled && (
                    <>
                      <button
                        type="button"
                        onClick={() => applyLunchSplitPreset(dayKey)}
                        className="px-2 py-1 rounded border border-slate-200 bg-[#F4F7FA] hover:bg-slate-200/70 text-[11px] font-medium text-[#142D40] cursor-pointer"
                        title="Aplicar manhã (08:00–12:00) e tarde (14:00–18:00) com intervalo de almoço"
                      >
                        Padrão c/ almoço (08–12 / 14–18)
                      </button>
                      <button
                        type="button"
                        onClick={() => addPeriod(dayKey)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#24677D]/40 bg-[#24677D]/5 hover:bg-[#24677D]/10 text-[11px] font-medium text-[#24677D] cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Período</span>
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => openCopyPanel(dayKey)}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium cursor-pointer ${
                      isCopySource
                        ? 'border-[#142D40] bg-[#142D40] text-white'
                        : 'border-slate-200 bg-white hover:bg-slate-50 text-[#64748B] hover:text-[#172B3A]'
                    }`}
                  >
                    <Copy className="w-3 h-3" />
                    <span>Copiar</span>
                  </button>
                </div>
              </div>

              {/* Copy inline picker */}
              {isCopySource && (
                <div className="p-3 rounded-lg bg-[#F4F7FA] border border-slate-200 space-y-2.5">
                  <p className="text-xs font-medium text-[#142D40]">
                    Copiar configuração de {WEEKDAY_LABELS[dayKey]} para:
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    {WEEKDAY_ORDER.filter((d) => d !== dayKey).map((target) => {
                      const checked = copyTargets.includes(target);
                      return (
                        <label
                          key={target}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-xs cursor-pointer ${
                            checked
                              ? 'border-[#24677D] bg-white text-[#142D40] font-medium'
                              : 'border-slate-200 bg-white/70 text-[#64748B]'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setCopyTargets((prev) =>
                                prev.includes(target)
                                  ? prev.filter((item) => item !== target)
                                  : [...prev, target]
                              )
                            }
                            className="accent-[#142D40]"
                          />
                          <span>{WEEKDAY_SHORT_LABELS[target]}</span>
                        </label>
                      );
                    })}
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={applyCopy}
                      disabled={copyTargets.length === 0}
                      icon={<Check className="w-3.5 h-3.5" />}
                    >
                      Aplicar cópia
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setCopySourceDay(null)}>
                      Cancelar
                    </Button>
                  </div>
                </div>
              )}

              {/* Periods */}
              {cfg.enabled && (
                <div className="space-y-2 pl-0 sm:pl-6">
                  {cfg.periods.map((period, idx) => (
                    <div
                      key={period.id}
                      className="flex flex-wrap items-center gap-2 text-xs"
                    >
                      <span className="font-mono text-[11px] text-[#64748B] w-16 shrink-0">
                        Período {idx + 1}
                      </span>
                      <input
                        type="time"
                        aria-label={`${WEEKDAY_LABELS[dayKey]} início período ${idx + 1}`}
                        value={period.startTime}
                        onChange={(e) =>
                          updatePeriod(dayKey, period.id, 'startTime', e.target.value)
                        }
                        className="h-8 rounded border border-slate-300 bg-white px-2 font-mono tabular-nums text-xs text-[#172B3A]"
                      />
                      <span className="text-[#64748B]">às</span>
                      <input
                        type="time"
                        aria-label={`${WEEKDAY_LABELS[dayKey]} término período ${idx + 1}`}
                        value={period.endTime}
                        onChange={(e) =>
                          updatePeriod(dayKey, period.id, 'endTime', e.target.value)
                        }
                        className="h-8 rounded border border-slate-300 bg-white px-2 font-mono tabular-nums text-xs text-[#172B3A]"
                      />
                      <input
                        type="text"
                        placeholder="Rótulo opcional (ex.: Manhã)"
                        aria-label={`${WEEKDAY_LABELS[dayKey]} rótulo período ${idx + 1}`}
                        value={period.label ?? ''}
                        onChange={(e) =>
                          updatePeriod(dayKey, period.id, 'label', e.target.value)
                        }
                        className="h-8 rounded border border-slate-300 bg-white px-2 text-xs text-[#172B3A] w-40"
                      />
                      <button
                        type="button"
                        onClick={() => removePeriod(dayKey, period.id)}
                        title="Remover período"
                        aria-label={`Remover período ${idx + 1} de ${WEEKDAY_LABELS[dayKey]}`}
                        className="p-1.5 rounded text-red-700 hover:bg-red-50 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {dayError && (
                <p role="alert" className="text-xs text-red-700 font-medium">
                  {dayError}
                </p>
              )}
            </div>
          );
        })}
      </div>

      {/* Footer Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        {currentAvailability ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setConfirmClearOpen(true)}
            icon={<RotateCcw className="w-3.5 h-3.5" />}
          >
            Remover configuração (Horários não configurados)
          </Button>
        ) : (
          <span className="text-xs text-[#64748B]">
            Ao salvar, os períodos indisponíveis serão destacados na agenda diária e individual.
          </span>
        )}

        <Button
          type="button"
          variant="primary"
          size="sm"
          disabled={saving}
          onClick={() => void handleSaveClick()}
          icon={<Save className="w-3.5 h-3.5" />}
        >
          {saving ? 'Salvando...' : 'Salvar disponibilidade'}
        </Button>
      </div>

      <ConfirmDialog
        open={confirmClearOpen}
        onClose={() => setConfirmClearOpen(false)}
        onConfirm={() => void handleConfirmClear()}
        title="Remover configuração de disponibilidade?"
        description={`O profissional ${selectedProf?.name ?? ''} voltará para "Horários não configurados", sem bloqueio visual de expediente na agenda.`}
        confirmLabel="Confirmar remoção"
        variant="danger"
        loading={clearing}
      />

      <ConfirmDialog
        open={affectedFutureModalOpen}
        onClose={() => setAffectedFutureModalOpen(false)}
        onConfirm={() => void persistAvailability()}
        title="Existem atendimentos futuros fora do novo expediente"
        description={
          affectedFutureAppts.length > 0
            ? `Foram identificados ${affectedFutureAppts.length} atendimento(s) futuro(s) que ficarão fora dos novos horários (${affectedFutureAppts
                .slice(0, 4)
                .map(
                  (a) =>
                    `${formatIsoDatePtBr(a.date)} ${a.startTime}–${a.endTime} (${
                      patientMap.get(a.patientId)?.fullName ?? 'Paciente'
                    })`
                )
                .join('; ')}${
                affectedFutureAppts.length > 4 ? '...' : ''
              }). Nenhum agendamento será cancelado ou alterado automaticamente.`
            : ''
        }
        confirmLabel="Salvar disponibilidade mesmo assim"
        variant="primary"
        loading={saving}
      />
      {affectedFutureModalOpen && affectedFutureAppts.length > 0 && (
        <div className="sr-only" aria-live="polite">
          <AlertTriangle />
          {affectedFutureAppts.length} agendamentos futuros afetados.
        </div>
      )}
    </section>
  );
}
