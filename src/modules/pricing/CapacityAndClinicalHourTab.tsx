import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Calendar, Clock, Gauge, Save } from 'lucide-react';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { InputField, SelectField, TextareaField } from '@/src/components/ui/FormFields';
import { formatBasisPointsPercent, formatCentsBRL } from '@/src/domain/financialMath';
import {
  compareOccupancyScenarios,
  computeScheduleHoursReference,
  evaluateCapacityConfig,
  OCCUPANCY_SCENARIO_LABELS,
} from '@/src/domain/pricing/capacityRules';
import { computeProfileAllocatedFixedCosts } from '@/src/domain/pricing/costManagementRules';
import { buildDeductionRulesFromDefaults, calculateProcedurePricing } from '@/src/domain/pricing/pricingEngine';
import { summarizeTechnicalSheetCosts } from '@/src/domain/pricing/technicalSheetRules';
import { useClinicData } from '@/src/hooks/useClinicData';
import { addDaysToIsoDate, getTodayIsoDate } from '@/src/lib/date';
import { pricingService } from '@/src/services/pricingService';
import { OccupancyScenarioKind } from '@/src/types/models';

export function CapacityAndClinicalHourTab({
  mode,
}: {
  mode: 'capacidade' | 'hora-clinica';
}) {
  const { snapshot, refresh } = useClinicData();
  const { showToast } = useToast();

  const profiles = useMemo(
    () => (snapshot?.careStructureProfiles ?? []).filter((p) => p.active),
    [snapshot]
  );
  const capacityConfigs = snapshot?.productiveCapacityConfigs ?? [];
  const costItems = snapshot?.pricingCostItems ?? [];
  const technicalSheets = snapshot?.procedureTechnicalSheets ?? [];
  const procedures = snapshot?.procedures ?? [];

  const [selectedProfileId, setSelectedProfileId] = useState<string>(profiles[0]?.id ?? '');
  const [saving, setSaving] = useState(false);

  // Editable capacity state
  const [workingDays, setWorkingDays] = useState('20');
  const [dailyHours, setDailyHours] = useState('8');
  const [alreadyNet, setAlreadyNet] = useState(true);
  const [nonProdHours, setNonProdHours] = useState('0');
  const [adminHours, setAdminHours] = useState('0');
  const [consPct, setConsPct] = useState('55');
  const [expPct, setExpPct] = useState('75');
  const [optPct, setOptPct] = useState('88');
  const [customPct, setCustomPct] = useState('70');
  const [activeScenario, setActiveScenario] = useState<OccupancyScenarioKind>('esperado');
  const [useScheduleRef, setUseScheduleRef] = useState(true);
  const [notes, setNotes] = useState('');

  // Reference procedure for clinical-hour impact on coverage price
  const [refSheetId, setRefSheetId] = useState<string>('');

  const activeProfile = useMemo(
    () => profiles.find((p) => p.id === selectedProfileId) ?? profiles[0],
    [profiles, selectedProfileId]
  );

  const currentConfig = useMemo(
    () => capacityConfigs.find((c) => c.profileId === activeProfile?.id),
    [capacityConfigs, activeProfile]
  );

  useEffect(() => {
    if (!activeProfile) return;
    if (!selectedProfileId) setSelectedProfileId(activeProfile.id);
    if (currentConfig) {
      setWorkingDays(String(currentConfig.monthlyWorkingDays));
      setDailyHours(String(currentConfig.dailyAvailableHours));
      setAlreadyNet(currentConfig.hoursAlreadyNetOfBreaks);
      setNonProdHours(String(currentConfig.monthlyNonProductiveHours));
      setAdminHours(String(currentConfig.monthlyAdminHours));
      setConsPct(String(currentConfig.conservativeOccupancyBp / 100));
      setExpPct(String(currentConfig.expectedOccupancyBp / 100));
      setOptPct(String(currentConfig.optimisticOccupancyBp / 100));
      setCustomPct(String(currentConfig.customOccupancyBp / 100));
      setActiveScenario(currentConfig.activeScenario);
      setUseScheduleRef(currentConfig.useScheduleReference);
      setNotes(currentConfig.notes ?? '');
    } else {
      setWorkingDays('20');
      setDailyHours('8');
      setAlreadyNet(true);
      setNonProdHours('0');
      setAdminHours('0');
      setConsPct('55');
      setExpPct('75');
      setOptPct('88');
      setCustomPct('70');
      setActiveScenario('esperado');
      setUseScheduleRef(false);
      setNotes('');
    }
  }, [activeProfile, currentConfig, selectedProfileId]);

  const fixedBreakdown = useMemo(
    () => (activeProfile ? computeProfileAllocatedFixedCosts(activeProfile, costItems) : null),
    [activeProfile, costItems]
  );

  const draftConfig = useMemo(
    () => ({
      id: currentConfig?.id ?? 'draft',
      organizationId: snapshot?.selectedOrganizationId ?? '',
      profileId: activeProfile?.id ?? '',
      monthlyWorkingDays: Number(workingDays.replace(',', '.')) || 0,
      dailyAvailableHours: Number(dailyHours.replace(',', '.')) || 0,
      hoursAlreadyNetOfBreaks: alreadyNet,
      monthlyNonProductiveHours: Number(nonProdHours.replace(',', '.')) || 0,
      monthlyAdminHours: Number(adminHours.replace(',', '.')) || 0,
      conservativeOccupancyBp: Math.round((Number(consPct.replace(',', '.')) || 0) * 100),
      expectedOccupancyBp: Math.round((Number(expPct.replace(',', '.')) || 0) * 100),
      optimisticOccupancyBp: Math.round((Number(optPct.replace(',', '.')) || 0) * 100),
      customOccupancyBp: Math.round((Number(customPct.replace(',', '.')) || 0) * 100),
      activeScenario,
      useScheduleReference: useScheduleRef,
      createdAt: '',
      updatedAt: '',
    }),
    [
      currentConfig,
      snapshot,
      activeProfile,
      workingDays,
      dailyHours,
      alreadyNet,
      nonProdHours,
      adminHours,
      consPct,
      expPct,
      optPct,
      customPct,
      activeScenario,
      useScheduleRef,
    ]
  );

  const liveEval = useMemo(
    () =>
      evaluateCapacityConfig(
        draftConfig,
        fixedBreakdown?.totalAllocatedFixedMonthlyCents ?? 0,
        activeScenario
      ),
    [draftConfig, fixedBreakdown, activeScenario]
  );

  const scenarioComparisons = useMemo(
    () =>
      compareOccupancyScenarios(
        draftConfig,
        fixedBreakdown?.totalAllocatedFixedMonthlyCents ?? 0
      ),
    [draftConfig, fixedBreakdown]
  );

  const timezone = snapshot?.clinic.timezone ?? 'America/Maceio';
  const todayIso = getTodayIsoDate(timezone);
  const scheduleRef = useMemo(() => {
    if (!snapshot) return null;
    return computeScheduleHoursReference({
      appointments: snapshot.appointments,
      periodStart: addDaysToIsoDate(todayIso, -30),
      periodEnd: todayIso,
      professionalId: activeProfile?.professionalId,
    });
  }, [snapshot, todayIso, activeProfile]);

  const profileSheets = useMemo(
    () =>
      technicalSheets.filter(
        (s) => s.active && s.isCurrentVersion && s.profileId === activeProfile?.id
      ),
    [technicalSheets, activeProfile]
  );

  const selectedRefSheet =
    profileSheets.find((s) => s.id === refSheetId) ?? profileSheets[0];

  const handleSaveCapacity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProfile) return;
    setSaving(true);
    const res = await pricingService.saveCapacityConfig({
      profileId: activeProfile.id,
      monthlyWorkingDays: draftConfig.monthlyWorkingDays,
      dailyAvailableHours: draftConfig.dailyAvailableHours,
      hoursAlreadyNetOfBreaks: draftConfig.hoursAlreadyNetOfBreaks,
      monthlyNonProductiveHours: draftConfig.monthlyNonProductiveHours,
      monthlyAdminHours: draftConfig.monthlyAdminHours,
      conservativeOccupancyBp: draftConfig.conservativeOccupancyBp,
      expectedOccupancyBp: draftConfig.expectedOccupancyBp,
      optimisticOccupancyBp: draftConfig.optimisticOccupancyBp,
      customOccupancyBp: draftConfig.customOccupancyBp,
      activeScenario: draftConfig.activeScenario,
      useScheduleReference: draftConfig.useScheduleReference,
      notes,
    });
    setSaving(false);
    if (!res.ok) {
      showToast('error', res.error ?? 'Erro ao salvar capacidade produtiva.');
      return;
    }
    await refresh();
    showToast('success', 'Configuração de capacidade produtiva salva.');
  };

  if (!activeProfile) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-6 text-xs text-[#64748B]">
        Cadastre ao menos uma estrutura de atendimento ativa para configurar capacidade produtiva e
        hora clínica.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Profile Selector */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          <label htmlFor="cap-profile-sel" className="text-xs font-semibold text-[#172B3A]">
            Estrutura de atendimento:
          </label>
          <select
            id="cap-profile-sel"
            value={activeProfile.id}
            onChange={(e) => setSelectedProfileId(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs text-[#172B3A]"
          >
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div className="text-xs text-[#64748B]">
          Custos fixos mensais alocados:{' '}
          <strong className="text-[#142D40] tabular-nums">
            {formatCentsBRL(fixedBreakdown?.totalAllocatedFixedMonthlyCents ?? 0)}
          </strong>
        </div>
      </div>

      {/* Live Result Summary Cards */}
      {!liveEval.valid ? (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-2.5 text-xs text-amber-900">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <strong>Configuração incompleta ou inválida:</strong> {liveEval.incompleteReason}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-[11px] text-[#64748B]">Horas disponíveis líquidas</div>
            <div className="text-xl font-semibold text-[#142D40] mt-1 tabular-nums">
              {liveEval.netAvailableHours.toFixed(1)}h
            </div>
            <div className="text-[11px] text-[#64748B] mt-0.5">
              Brutas: {liveEval.grossAvailableHours.toFixed(1)}h
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-[11px] text-[#64748B]">
              Ocupação ({OCCUPANCY_SCENARIO_LABELS[activeScenario]})
            </div>
            <div className="text-xl font-semibold text-[#142D40] mt-1 tabular-nums">
              {formatBasisPointsPercent(liveEval.occupancyBp)}
            </div>
            <div className="text-[11px] text-[#64748B] mt-0.5">Cenário ativo (estimativa)</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-[11px] text-[#64748B]">Horas produtivas estimadas</div>
            <div className="text-xl font-semibold text-[#24677D] mt-1 tabular-nums">
              {liveEval.productiveHours.toFixed(1)}h /mês
            </div>
            <div className="text-[11px] text-[#64748B] mt-0.5">
              Líquidas × taxa de ocupação
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-[11px] text-[#64748B]">Custo fixo da hora clínica</div>
            <div className="text-xl font-semibold text-[#142D40] mt-1 tabular-nums">
              {formatCentsBRL(liveEval.hourlyFixedCostCents)}
            </div>
            <div className="text-[11px] text-[#64748B] mt-0.5">
              Custos fixos ÷ horas produtivas
            </div>
          </div>
        </div>
      )}

      {/* Mode 1: Capacidade Produtiva Form + Agenda Reference */}
      {mode === 'capacidade' && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
          <form
            onSubmit={handleSaveCapacity}
            className="xl:col-span-2 bg-white border border-slate-200 rounded-xl p-5 space-y-4"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-[#142D40]">
              <Gauge className="w-4 h-4 text-[#24677D]" />
              <span>Parâmetros de capacidade de atendimento</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <InputField
                id="cap-days"
                label="Dias mensais de atendimento"
                type="number"
                step="0.5"
                value={workingDays}
                onChange={(e) => setWorkingDays(e.target.value)}
              />
              <InputField
                id="cap-hours"
                label="Horas disponíveis por dia"
                type="number"
                step="0.5"
                value={dailyHours}
                onChange={(e) => setDailyHours(e.target.value)}
              />
            </div>

            <label className="flex items-start gap-2 text-xs text-[#172B3A] bg-[#F4F7FA] p-3 rounded-lg border border-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={alreadyNet}
                onChange={(e) => setAlreadyNet(e.target.checked)}
                className="mt-0.5 rounded border-slate-300"
              />
              <span>
                As horas diárias informadas já excluem intervalos não produtivos e tempo
                administrativo (evita descontar esses períodos duas vezes).
              </span>
            </label>

            {!alreadyNet && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <InputField
                  id="cap-nonprod"
                  label="Intervalos não produtivos (horas/mês)"
                  type="number"
                  step="0.5"
                  value={nonProdHours}
                  onChange={(e) => setNonProdHours(e.target.value)}
                />
                <InputField
                  id="cap-admin"
                  label="Tempo administrativo (horas/mês)"
                  type="number"
                  step="0.5"
                  value={adminHours}
                  onChange={(e) => setAdminHours(e.target.value)}
                />
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
              <InputField
                id="cap-cons"
                label="Conservador (%)"
                type="number"
                step="1"
                value={consPct}
                onChange={(e) => setConsPct(e.target.value)}
              />
              <InputField
                id="cap-exp"
                label="Esperado (%)"
                type="number"
                step="1"
                value={expPct}
                onChange={(e) => setExpPct(e.target.value)}
              />
              <InputField
                id="cap-opt"
                label="Otimista (%)"
                type="number"
                step="1"
                value={optPct}
                onChange={(e) => setOptPct(e.target.value)}
              />
              <InputField
                id="cap-custom"
                label="Personalizado (%)"
                type="number"
                step="1"
                value={customPct}
                onChange={(e) => setCustomPct(e.target.value)}
              />
            </div>

            <SelectField
              id="cap-active-scen"
              label="Cenário padrão utilizado na precificação"
              value={activeScenario}
              onChange={(e) => setActiveScenario(e.target.value as OccupancyScenarioKind)}
            >
              {(Object.keys(OCCUPANCY_SCENARIO_LABELS) as OccupancyScenarioKind[]).map((k) => (
                <option key={k} value={k}>
                  {OCCUPANCY_SCENARIO_LABELS[k]}
                </option>
              ))}
            </SelectField>

            <TextareaField
              id="cap-notes"
              label="Observações de capacidade"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
            />

            <div className="flex justify-end">
              <Button type="submit" disabled={saving}>
                <Save className="w-4 h-4" />
                {saving ? 'Salvando...' : 'Salvar capacidade produtiva'}
              </Button>
            </div>
          </form>

          {/* Agenda Reference Panel */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#142D40]">
              <Calendar className="w-4 h-4 text-[#24677D]" />
              <span>Referência da agenda (últimos 30 dias)</span>
            </div>
            <p className="text-xs text-[#64748B]">
              Diferencia horas agendadas de horas efetivamente concluídas. Encaixes sobrepostos do
              mesmo profissional são fundidos e nunca somados duas vezes.
            </p>
            {scheduleRef && (
              <div className="space-y-3 text-xs">
                <div className="bg-[#F4F7FA] rounded-lg p-3 flex justify-between">
                  <span className="text-[#64748B]">Horas disponíveis líquidas (plano)</span>
                  <strong className="text-[#142D40] tabular-nums">
                    {liveEval.netAvailableHours.toFixed(1)}h
                  </strong>
                </div>
                <div className="bg-[#F4F7FA] rounded-lg p-3 flex justify-between">
                  <span className="text-[#64748B]">
                    Horas agendadas ({scheduleRef.scheduledAppointmentsCount} atend.)
                  </span>
                  <strong className="text-[#24677D] tabular-nums">
                    {scheduleRef.scheduledNonOverlappingHours.toFixed(1)}h
                  </strong>
                </div>
                <div className="bg-[#F4F7FA] rounded-lg p-3 flex justify-between">
                  <span className="text-[#64748B]">
                    Horas efetivamente concluídas ({scheduleRef.completedAppointmentsCount} atend.)
                  </span>
                  <strong className="text-emerald-700 tabular-nums">
                    {scheduleRef.completedNonOverlappingHours.toFixed(1)}h
                  </strong>
                </div>
                <div className="bg-[#F4F7FA] rounded-lg p-3 flex justify-between">
                  <span className="text-[#64748B]">Horas produtivas estimadas (cenário)</span>
                  <strong className="text-[#142D40] tabular-nums">
                    {liveEval.productiveHours.toFixed(1)}h
                  </strong>
                </div>
                {scheduleRef.mergedOverlapMinutesAvoided > 0 && (
                  <p className="text-[11px] text-[#64748B]">
                    Sobreposições fundidas sem dupla contagem:{' '}
                    {scheduleRef.mergedOverlapMinutesAvoided} min.
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Mode 2: Hora Clínica & Occupancy Scenarios Comparison */}
      {mode === 'hora-clinica' && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-[#142D40]">
                  <Clock className="w-4 h-4 text-[#24677D]" />
                  <span>Sensibilidade da Hora Clínica por cenário de ocupação</span>
                </div>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Cenários são hipóteses gerenciais estimadas (não representam previsões garantidas
                  de demanda).
                </p>
              </div>
              {profileSheets.length > 0 && (
                <div className="flex items-center gap-2">
                  <label htmlFor="hc-ref-sheet" className="text-xs font-semibold text-[#172B3A]">
                    Impacto no procedimento:
                  </label>
                  <select
                    id="hc-ref-sheet"
                    value={selectedRefSheet?.id ?? ''}
                    onChange={(e) => setRefSheetId(e.target.value)}
                    className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-[#172B3A]"
                  >
                    {profileSheets.map((s) => {
                      const p = procedures.find((pr) => pr.id === s.procedureId);
                      return (
                        <option key={s.id} value={s.id}>
                          {p?.name ?? s.techniqueLabel} ({s.estimatedDurationMinutes} min)
                        </option>
                      );
                    })}
                  </select>
                </div>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F4F7FA] border-b border-slate-200 text-[11px] font-semibold text-[#64748B]">
                    <th className="px-4 py-2.5">Cenário de ocupação</th>
                    <th className="px-4 py-2.5 text-right">Ocupação</th>
                    <th className="px-4 py-2.5 text-right">Horas produtivas</th>
                    <th className="px-4 py-2.5 text-right">Custo fixo / hora</th>
                    <th className="px-4 py-2.5 text-right">Custo fixo / min</th>
                    {selectedRefSheet && (
                      <>
                        <th className="px-4 py-2.5 text-right">
                          Custo fixo alocado ({selectedRefSheet.estimatedDurationMinutes}m)
                        </th>
                        <th className="px-4 py-2.5 text-right">Preço de cobertura</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs text-[#172B3A]">
                  {scenarioComparisons.map((row) => {
                    let allocFixed = 0;
                    let coveragePrice = 0;
                    if (selectedRefSheet && row.evaluation.valid) {
                      const sheetSum = summarizeTechnicalSheetCosts(
                        selectedRefSheet,
                        activeProfile
                      );
                      const calc = calculateProcedurePricing({
                        hourlyFixedCostCents: row.evaluation.hourlyFixedCostCents,
                        durationMinutes: selectedRefSheet.estimatedDurationMinutes,
                        directVariableCostCents: sheetSum.profileDirectVariableCostCents,
                        directStructureRentalCents: sheetSum.directStructureRentalCents,
                        additionalProfessionalRemunerationCents:
                          sheetSum.additionalProfessionalRemunerationCents,
                        remunerationAlreadyInFixedPool:
                          (fixedBreakdown?.professionalFixedRemunerationMonthlyCents ?? 0) > 0,
                        deductionRules: buildDeductionRulesFromDefaults(
                          activeProfile.defaultDeductions
                        ),
                        targetMarginBp: activeProfile.defaultDeductions.targetMarginBp,
                        capacityValid: row.evaluation.valid,
                      });
                      if (calc.ok && calc.memory) {
                        allocFixed = calc.memory.allocatedFixedCostCents;
                        coveragePrice = calc.memory.coveragePriceCents;
                      }
                    }

                    const isCurrent = row.scenario === activeScenario;
                    return (
                      <tr
                        key={row.scenario}
                        className={isCurrent ? 'bg-[#24677D]/5 font-medium' : 'hover:bg-slate-50/70'}
                      >
                        <td className="px-4 py-3">
                          <span className="font-semibold text-[#142D40]">{row.label}</span>
                          {isCurrent && (
                            <span className="ml-2 text-[10px] font-semibold text-[#24677D]">
                              (Ativo)
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {formatBasisPointsPercent(row.occupancyBp)}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {row.evaluation.valid
                            ? `${row.evaluation.productiveHours.toFixed(1)}h`
                            : 'Inválido'}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold tabular-nums">
                          {row.evaluation.valid
                            ? formatCentsBRL(row.evaluation.hourlyFixedCostCents)
                            : '—'}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-[#64748B]">
                          {row.evaluation.valid
                            ? formatCentsBRL(Math.round(row.evaluation.minuteFixedCostExactCents))
                            : '—'}
                        </td>
                        {selectedRefSheet && (
                          <>
                            <td className="px-4 py-3 text-right tabular-nums">
                              {row.evaluation.valid ? formatCentsBRL(allocFixed) : '—'}
                            </td>
                            <td className="px-4 py-3 text-right font-semibold text-[#24677D] tabular-nums">
                              {row.evaluation.valid && coveragePrice > 0
                                ? formatCentsBRL(coveragePrice)
                                : '—'}
                            </td>
                          </>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
