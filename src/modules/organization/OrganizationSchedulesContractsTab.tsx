import React, { useState } from 'react';
import { CalendarClock, Coins, FileCheck2, MapPin, Plane } from 'lucide-react';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { InputField, SelectField } from '@/src/components/ui/FormFields';
import { formatCentsBRL } from '@/src/domain/financialMath';
import { REMUNERATION_MODEL_LABELS } from '@/src/domain/organization/remunerationAndTasksRules';
import { getTodayIsoDate } from '@/src/lib/date';
import { resourceService } from '@/src/services/resourceService';
import type {
  AbsenceType,
  ClinicDataSnapshot,
  RemunerationCalculationBase,
  RemunerationModel,
  RentalAgreementModel,
  ScheduleRecurrenceKind,
  WeekdayKey,
} from '@/src/types/models';

interface Props {
  snapshot: ClinicDataSnapshot;
  onRefresh: () => Promise<void>;
}

export function OrganizationSchedulesContractsTab({ snapshot, onRefresh }: Props) {
  const { showToast } = useToast();
  const todayIso = getTodayIsoDate(snapshot.clinic.timezone);
  const locations = snapshot.serviceLocations ?? [];
  const schedules = snapshot.professionalScheduleVersions ?? [];
  const absences = snapshot.absenceRecords ?? [];
  const travelRules = snapshot.travelBufferRules ?? [];
  const conditions = snapshot.remunerationConditions ?? [];
  const rentals = snapshot.locationRentalAgreements ?? [];
  const fees = snapshot.feeCalculationRecords ?? [];

  const profById = new Map(snapshot.professionals.map((p) => [p.id, p]));
  const locById = new Map(locations.map((l) => [l.id, l]));

  // Nova versão de escala
  const [schProfId, setSchProfId] = useState(snapshot.professionals[0]?.id ?? '');
  const [schTitle, setSchTitle] = useState('');
  const [schRecurrence, setSchRecurrence] = useState<ScheduleRecurrenceKind>('semanal');
  const [schEffectiveFrom, setSchEffectiveFrom] = useState(todayIso);
  const [schWeekday, setSchWeekday] = useState<WeekdayKey>('mon');
  const [schStart, setSchStart] = useState('08:00');
  const [schEnd, setSchEnd] = useState('12:00');
  const [schLocId, setSchLocId] = useState(locations[0]?.id ?? '');

  // Nova regra de deslocamento manual
  const [trFromId, setTrFromId] = useState(locations[0]?.id ?? '');
  const [trToId, setTrToId] = useState(locations[1]?.id ?? locations[0]?.id ?? '');
  const [trMinutes, setTrMinutes] = useState(30);

  // Nova ausência administrativa (sem diagnóstico médico)
  const [absProfId, setAbsProfId] = useState(snapshot.professionals[0]?.id ?? '');
  const [absType, setAbsType] = useState<AbsenceType>('ferias');
  const [absStart, setAbsStart] = useState(todayIso);
  const [absEnd, setAbsEnd] = useState(todayIso);
  const [absNotes, setAbsNotes] = useState('');

  // Nova condição de remuneração (versionada)
  const [condProfId, setCondProfId] = useState(snapshot.professionals[0]?.id ?? '');
  const [condLocId, setCondLocId] = useState(locations[0]?.id ?? '');
  const [condModel, setCondModel] = useState<RemunerationModel>('percentual_recebimento');
  const [condBase, setCondBase] = useState<RemunerationCalculationBase>('valor_recebido');
  const [condPct, setCondPct] = useState(40);
  const [condFixedReais, setCondFixedReais] = useState(0);
  const [condEffectiveFrom, setCondEffectiveFrom] = useState(todayIso);

  // Novo contrato de aluguel externo
  const [rentLocId, setRentLocId] = useState(
    locations.find((l) => l.ownership === 'local_externo')?.id ?? locations[0]?.id ?? ''
  );
  const [rentModel, setRentModel] = useState<RentalAgreementModel>('aluguel_hora');
  const [rentAmountReais, setRentAmountReais] = useState(100);

  // Apuração de honorário snapshot
  const [feeCondId, setFeeCondId] = useState(conditions[0]?.id ?? '');
  const [feeProcName, setFeeProcName] = useState('Instalação de Implante Dentário');
  const [feeGrossReais, setFeeGrossReais] = useState(5000);

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await resourceService.createScheduleVersion({
      professionalId: schProfId,
      title: schTitle,
      recurrence: schRecurrence,
      effectiveFrom: schEffectiveFrom,
      slots: [
        {
          weekday: schWeekday,
          startTime: schStart,
          endTime: schEnd,
          serviceLocationId: schLocId || locations[0]?.id || '',
        },
      ],
    });
    if (!res.ok) {
      showToast({ variant: 'error', title: 'Erro ao criar escala', description: res.error });
      return;
    }
    setSchTitle('');
    await onRefresh();
    showToast({
      variant: 'success',
      title: `Escala v${res.data?.versionNumber} criada`,
      description: 'Versões anteriores e atendimentos passados foram preservados.',
    });
  };

  const handleCreateTravelRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await resourceService.createTravelBufferRule({
      fromLocationId: trFromId,
      toLocationId: trToId,
      bufferMinutes: trMinutes,
      bidirectional: true,
    });
    if (!res.ok) {
      showToast({ variant: 'error', title: 'Erro na regra de deslocamento', description: res.error });
      return;
    }
    await onRefresh();
    showToast({ variant: 'success', title: 'Regra manual de deslocamento salva' });
  };

  const handleCreateAbsence = async (e: React.FormEvent) => {
    e.preventDefault();
    const prof = profById.get(absProfId);
    const res = await resourceService.createAbsenceRecord({
      personKind: 'professional',
      personId: absProfId,
      personNameSnapshot: prof?.name ?? 'Profissional',
      type: absType,
      startDate: absStart,
      endDate: absEnd,
      allDay: true,
      administrativeNotes: absNotes,
    });
    if (!res.ok || !res.data) {
      showToast({ variant: 'error', title: 'Erro ao registrar ausência', description: res.error });
      return;
    }
    setAbsNotes('');
    await onRefresh();
    showToast({
      variant: 'info',
      title: 'Ausência administrativa registrada',
      description:
        res.data.impactedAppointmentIds.length > 0
          ? `${res.data.impactedAppointmentIds.length} consulta(s) sinalizada(s) para revisão manual (nenhuma cancelada automaticamente).`
          : 'Nenhuma consulta existente impactada no período.',
    });
  };

  const handleCreateCondition = async (e: React.FormEvent) => {
    e.preventDefault();
    const isPct = condModel.startsWith('percentual_') || condModel === 'misto';
    const cents = Math.round(condFixedReais * 100);
    const res = await resourceService.createRemunerationCondition({
      professionalId: condProfId,
      serviceLocationId: condLocId || undefined,
      model: condModel,
      calculationBase: condBase,
      percentageBp: isPct ? Math.round(condPct * 100) : undefined,
      fixedAmountCents:
        condModel === 'valor_fixo' ||
        condModel === 'valor_por_atendimento' ||
        condModel === 'valor_por_procedimento' ||
        condModel === 'misto'
          ? cents
          : undefined,
      hourlyRateCents: condModel === 'pagamento_hora' ? cents : undefined,
      shiftRateCents: condModel === 'pagamento_turno' ? cents : undefined,
      effectiveFrom: condEffectiveFrom,
    });
    if (!res.ok || !res.data) {
      showToast({ variant: 'error', title: 'Erro ao salvar condição', description: res.error });
      return;
    }
    await onRefresh();
    showToast({
      variant: 'success',
      title: `Condição v${res.data.versionNumber} criada`,
      description: 'Honorários históricos anteriores permanecem inalterados.',
    });
  };

  const handleCreateRental = async (e: React.FormEvent) => {
    e.preventDefault();
    const cents = Math.round(rentAmountReais * 100);
    const res = await resourceService.createLocationRentalAgreement({
      serviceLocationId: rentLocId,
      model: rentModel,
      hourlyRateCents: rentModel === 'aluguel_hora' ? cents : undefined,
      shiftRateCents: rentModel === 'aluguel_turno' ? cents : undefined,
      monthlyFeeCents: rentModel === 'mensalidade_fixa' ? cents : undefined,
      perProcedureFeeCents: rentModel === 'taxa_procedimento' ? cents : undefined,
      equipmentFeeCents: rentModel === 'taxa_equipamento' ? cents : undefined,
      effectiveFrom: todayIso,
    });
    if (!res.ok) {
      showToast({ variant: 'error', title: 'Erro ao cadastrar aluguel', description: res.error });
      return;
    }
    await onRefresh();
    showToast({ variant: 'success', title: 'Condição de aluguel externo salva' });
  };

  const handleCalculateFee = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetCondId = feeCondId || conditions[0]?.id || '';
    const grossCents = Math.round(feeGrossReais * 100);
    const res = await resourceService.calculateAndRecordFee({
      conditionId: targetCondId,
      referenceDate: todayIso,
      procedureNameSnapshot: feeProcName,
      organizationGrossCents: grossCents,
      eligibleBaseCents: grossCents,
    });
    if (!res.ok || !res.data) {
      showToast({ variant: 'error', title: 'Erro ao apurar honorário', description: res.error });
      return;
    }
    await onRefresh();
    showToast({
      variant: 'success',
      title: 'Snapshot histórico de honorário registrado',
      description: `Bruto org: ${formatCentsBRL(res.data.organizationGrossCents)} · Honorário profissional: ${formatCentsBRL(res.data.calculatedFeeCents)}.`,
    });
  };

  return (
    <div className="space-y-6">
      {/* Escalas Versionadas + Deslocamento Manual */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <CalendarClock className="w-4 h-4 text-[#24677D]" />
            <h2 className="text-sm font-semibold text-[#142D40]">
              Escalas Profissionais Versionadas
            </h2>
          </div>

          <form onSubmit={(e) => void handleCreateSchedule(e)} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <SelectField
              label="Profissional"
              value={schProfId}
              onChange={(e) => setSchProfId(e.target.value)}
              options={snapshot.professionals.map((p) => ({ value: p.id, label: p.name }))}
            />
            <InputField
              label="Título da versão"
              required
              placeholder="Ex.: Escala Semestre 2026/2"
              value={schTitle}
              onChange={(e) => setSchTitle(e.target.value)}
            />
            <SelectField
              label="Recorrência"
              value={schRecurrence}
              onChange={(e) => setSchRecurrence(e.target.value as ScheduleRecurrenceKind)}
              options={[
                { value: 'semanal', label: 'Semanal' },
                { value: 'quinzenal', label: 'Quinzenal' },
                { value: 'periodo_especifico', label: 'Período específico' },
                { value: 'temporaria', label: 'Temporária' },
              ]}
            />
            <InputField
              label="Vigência inicial"
              type="date"
              value={schEffectiveFrom}
              onChange={(e) => setSchEffectiveFrom(e.target.value)}
            />
            <SelectField
              label="Local do turno"
              value={schLocId}
              onChange={(e) => setSchLocId(e.target.value)}
              options={locations.map((l) => ({ value: l.id, label: l.name }))}
            />
            <SelectField
              label="Dia da semana"
              value={schWeekday}
              onChange={(e) => setSchWeekday(e.target.value as WeekdayKey)}
              options={[
                { value: 'mon', label: 'Segunda' },
                { value: 'tue', label: 'Terça' },
                { value: 'wed', label: 'Quarta' },
                { value: 'thu', label: 'Quinta' },
                { value: 'fri', label: 'Sexta' },
                { value: 'sat', label: 'Sábado' },
              ]}
            />
            <InputField label="Início" type="time" value={schStart} onChange={(e) => setSchStart(e.target.value)} />
            <div className="flex items-end gap-2">
              <InputField label="Fim" type="time" value={schEnd} onChange={(e) => setSchEnd(e.target.value)} />
              <Button type="submit" variant="primary" size="sm">
                Nova versão
              </Button>
            </div>
          </form>

          <div className="divide-y divide-slate-100 text-xs">
            {schedules.map((s) => (
              <div key={s.id} className="py-2.5 flex items-center justify-between gap-2">
                <div>
                  <div className="font-medium text-[#172B3A]">
                    v{s.versionNumber} · {s.title}
                  </div>
                  <div className="text-[11px] text-[#64748B]">
                    {profById.get(s.professionalId)?.name ?? '-'} · {s.recurrence} · vigência{' '}
                    {s.effectiveFrom} · {s.slots.length} turno(s)
                  </div>
                </div>
                <span className="text-[11px] font-medium text-[#24677D]">{s.status}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <MapPin className="w-4 h-4 text-[#24677D]" />
              <h2 className="text-sm font-semibold text-[#142D40]">
                Regras Manuais de Deslocamento (Sem API Externa)
              </h2>
            </div>
            <form onSubmit={(e) => void handleCreateTravelRule(e)} className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-end">
              <SelectField
                label="Origem"
                value={trFromId}
                onChange={(e) => setTrFromId(e.target.value)}
                options={locations.map((l) => ({ value: l.id, label: l.name }))}
              />
              <SelectField
                label="Destino"
                value={trToId}
                onChange={(e) => setTrToId(e.target.value)}
                options={locations.map((l) => ({ value: l.id, label: l.name }))}
              />
              <div className="flex items-end gap-2">
                <InputField
                  label="Minutos"
                  type="number"
                  min={5}
                  value={String(trMinutes)}
                  onChange={(e) => setTrMinutes(Number(e.target.value))}
                />
                <Button type="submit" variant="secondary" size="sm">
                  Salvar
                </Button>
              </div>
            </form>
            <div className="divide-y divide-slate-100 text-xs">
              {travelRules.map((tr) => (
                <div key={tr.id} className="py-2 flex items-center justify-between text-[#172B3A]">
                  <span>
                    {locById.get(tr.fromLocationId)?.name ?? '-'} ↔{' '}
                    {locById.get(tr.toLocationId)?.name ?? '-'}
                  </span>
                  <span className="font-mono text-[#24677D] font-medium">
                    {tr.bufferMinutes} min
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="flex items-center gap-2">
              <Plane className="w-4 h-4 text-[#24677D]" />
              <h2 className="text-sm font-semibold text-[#142D40]">
                Ausências Administrativas (Sem Diagnóstico Médico)
              </h2>
            </div>
            <form onSubmit={(e) => void handleCreateAbsence(e)} className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <SelectField
                label="Profissional"
                value={absProfId}
                onChange={(e) => setAbsProfId(e.target.value)}
                options={snapshot.professionals.map((p) => ({ value: p.id, label: p.name }))}
              />
              <SelectField
                label="Tipo administrativo"
                value={absType}
                onChange={(e) => setAbsType(e.target.value as AbsenceType)}
                options={[
                  { value: 'ferias', label: 'Férias' },
                  { value: 'congresso', label: 'Congresso / Evento' },
                  { value: 'treinamento', label: 'Treinamento' },
                  { value: 'afastamento', label: 'Afastamento administrativo' },
                  { value: 'licenca', label: 'Licença' },
                  { value: 'compromisso_pessoal', label: 'Compromisso pessoal' },
                ]}
              />
              <InputField label="Início" type="date" value={absStart} onChange={(e) => setAbsStart(e.target.value)} />
              <InputField label="Fim" type="date" value={absEnd} onChange={(e) => setAbsEnd(e.target.value)} />
              <div className="sm:col-span-2 flex items-end gap-2">
                <InputField
                  label="Observação administrativa (não informar diagnóstico médico)"
                  value={absNotes}
                  onChange={(e) => setAbsNotes(e.target.value)}
                />
                <Button type="submit" variant="secondary" size="sm">
                  Registrar
                </Button>
              </div>
            </form>
            <div className="divide-y divide-slate-100 text-xs">
              {absences.map((a) => (
                <div key={a.id} className="py-2 flex items-center justify-between gap-2">
                  <div>
                    <span className="font-medium text-[#172B3A]">{a.personNameSnapshot}</span> ·{' '}
                    <span className="text-[#64748B]">
                      {a.type} ({a.startDate} a {a.endDate})
                    </span>
                  </div>
                  <span className="text-[11px] font-medium text-amber-700">
                    {a.impactedAppointmentIds.length} consulta(s) para revisão
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* Contratos, Condições Versionadas de Remuneração e Aluguel Externo */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <Coins className="w-4 h-4 text-[#24677D]" />
            <h2 className="text-sm font-semibold text-[#142D40]">
              Condições Versionadas de Honorários e Aluguel de Consultório Externo
            </h2>
          </div>
          <span className="text-[11px] text-[#64748B]">
            Referências administrativas demonstrativas — sem geração jurídica, folha de pagamento ou assinatura digital.
          </span>
        </div>

        <form onSubmit={(e) => void handleCreateCondition(e)} className="grid grid-cols-1 md:grid-cols-6 gap-3 items-end">
          <SelectField
            label="Profissional"
            value={condProfId}
            onChange={(e) => setCondProfId(e.target.value)}
            options={snapshot.professionals.map((p) => ({ value: p.id, label: p.name }))}
          />
          <SelectField
            label="Modelo de remuneração"
            value={condModel}
            onChange={(e) => setCondModel(e.target.value as RemunerationModel)}
            options={(Object.keys(REMUNERATION_MODEL_LABELS) as RemunerationModel[]).map((k) => ({
              value: k,
              label: REMUNERATION_MODEL_LABELS[k],
            }))}
          />
          <SelectField
            label="Base de cálculo"
            value={condBase}
            onChange={(e) => setCondBase(e.target.value as RemunerationCalculationBase)}
            options={[
              { value: 'valor_recebido', label: 'Valor recebido' },
              { value: 'valor_contratado', label: 'Valor contratado' },
              { value: 'receita_reconhecida', label: 'Receita reconhecida' },
              { value: 'valor_fixo_unitario', label: 'Valor fixo unitário' },
              { value: 'horas_trabalhadas', label: 'Horas trabalhadas' },
              { value: 'turnos_trabalhados', label: 'Turnos trabalhados' },
            ]}
          />
          <InputField
            label="Percentual (%)"
            type="number"
            step="0.5"
            value={String(condPct)}
            onChange={(e) => setCondPct(Number(e.target.value))}
          />
          <InputField
            label="Valor fixo/hora (R$)"
            type="number"
            step="10"
            value={String(condFixedReais)}
            onChange={(e) => setCondFixedReais(Number(e.target.value))}
          />
          <Button type="submit" variant="primary" size="sm">
            Nova versão
          </Button>
        </form>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
          <div className="border border-slate-200 rounded-lg p-3.5 space-y-2">
            <div className="font-semibold text-[#142D40]">Condições de remuneração registradas</div>
            {conditions.map((c) => (
              <div key={c.id} className="border-t border-slate-100 pt-2 flex justify-between gap-2">
                <div>
                  <div className="font-medium text-[#172B3A]">
                    {profById.get(c.professionalId)?.name ?? '-'} · v{c.versionNumber} (
                    {REMUNERATION_MODEL_LABELS[c.model]})
                  </div>
                  <div className="text-[11px] text-[#64748B]">
                    Base: {c.calculationBase.replace(/_/g, ' ')} · Vigência: {c.effectiveFrom}
                  </div>
                </div>
                <div className="text-right font-mono">
                  <div className="text-[#142D40] font-semibold">
                    {c.percentageBp
                      ? `${(c.percentageBp / 100).toFixed(2)}%`
                      : formatCentsBRL(
                          c.fixedAmountCents ?? c.hourlyRateCents ?? c.shiftRateCents ?? 0
                        )}
                  </div>
                  <div className="text-[10px] text-[#64748B]">{c.status}</div>
                </div>
              </div>
            ))}
          </div>

          <div className="border border-slate-200 rounded-lg p-3.5 space-y-3">
            <div className="font-semibold text-[#142D40]">
              Aluguel / Uso de Consultórios Externos (Separado de Comissão)
            </div>
            <form onSubmit={(e) => void handleCreateRental(e)} className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
              <SelectField
                label="Local"
                value={rentLocId}
                onChange={(e) => setRentLocId(e.target.value)}
                options={locations.map((l) => ({ value: l.id, label: l.name }))}
              />
              <SelectField
                label="Modelo"
                value={rentModel}
                onChange={(e) => setRentModel(e.target.value as RentalAgreementModel)}
                options={[
                  { value: 'aluguel_hora', label: 'Por hora' },
                  { value: 'aluguel_turno', label: 'Por turno' },
                  { value: 'mensalidade_fixa', label: 'Mensalidade fixa' },
                  { value: 'taxa_procedimento', label: 'Taxa por procedimento' },
                ]}
              />
              <InputField
                label="Valor (R$)"
                type="number"
                value={String(rentAmountReais)}
                onChange={(e) => setRentAmountReais(Number(e.target.value))}
              />
              <Button type="submit" variant="secondary" size="sm">
                Salvar
              </Button>
            </form>
            {rentals.map((r) => (
              <div key={r.id} className="border-t border-slate-100 pt-2 flex justify-between gap-2">
                <div>
                  <div className="font-medium text-[#172B3A]">
                    {locById.get(r.serviceLocationId)?.name ?? '-'}
                  </div>
                  <div className="text-[11px] text-[#64748B]">{r.model.replace(/_/g, ' ')}</div>
                </div>
                <span className="font-mono font-semibold text-[#142D40]">
                  {formatCentsBRL(
                    r.hourlyRateCents ??
                      r.shiftRateCents ??
                      r.monthlyFeeCents ??
                      r.perProcedureFeeCents ??
                      0
                  )}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Apuração de Snapshots Históricos de Honorários */}
        <div className="pt-4 border-t border-slate-200 space-y-3">
          <div className="flex items-center gap-2">
            <FileCheck2 className="w-4 h-4 text-[#24677D]" />
            <h3 className="text-xs font-semibold text-[#142D40]">
              Apuração de Honorários (Snapshots Históricos Imutáveis com Proteção Anti-Duplicação)
            </h3>
          </div>
          <form onSubmit={(e) => void handleCalculateFee(e)} className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
            <SelectField
              label="Condição ativa"
              value={feeCondId}
              onChange={(e) => setFeeCondId(e.target.value)}
              options={conditions.map((c) => ({
                value: c.id,
                label: `${profById.get(c.professionalId)?.name ?? '-'} (v${c.versionNumber})`,
              }))}
            />
            <InputField
              label="Procedimento / referência"
              value={feeProcName}
              onChange={(e) => setFeeProcName(e.target.value)}
            />
            <InputField
              label="Receita bruta organização (R$)"
              type="number"
              step="100"
              value={String(feeGrossReais)}
              onChange={(e) => setFeeGrossReais(Number(e.target.value))}
            />
            <Button type="submit" variant="primary" size="sm">
              Apurar snapshot
            </Button>
          </form>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-[#64748B]">
                  <th className="py-2 pr-3 font-medium">Data</th>
                  <th className="py-2 pr-3 font-medium">Profissional</th>
                  <th className="py-2 pr-3 font-medium">Regra congelada</th>
                  <th className="py-2 pr-3 font-medium text-right">Bruto Organização</th>
                  <th className="py-2 pr-3 font-medium text-right">Honorário Profissional</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 text-right font-medium">Repasse</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {fees.map((f) => (
                  <tr key={f.id}>
                    <td className="py-2 pr-3 font-mono text-[#64748B]">{f.referenceDate}</td>
                    <td className="py-2 pr-3 font-medium text-[#172B3A]">
                      {profById.get(f.professionalId)?.name ?? '-'}
                      <div className="text-[11px] font-normal text-[#64748B]">
                        {f.procedureNameSnapshot}
                      </div>
                    </td>
                    <td className="py-2 pr-3 text-[#64748B]">{f.conditionSummarySnapshot}</td>
                    <td className="py-2 pr-3 text-right font-mono text-[#64748B]">
                      {formatCentsBRL(f.organizationGrossCents)}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono font-semibold text-[#142D40]">
                      {formatCentsBRL(f.calculatedFeeCents)}
                    </td>
                    <td className="py-2 pr-3">{f.status}</td>
                    <td className="py-2 text-right">
                      {f.status !== 'pago' ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={async () => {
                            const res = await resourceService.linkFeeRecordToPayout(
                              f.id,
                              `payout-demo-${f.id.slice(0, 8)}`
                            );
                            if (!res.ok) {
                              showToast({
                                variant: 'error',
                                title: 'Bloqueio anti-duplicação',
                                description: res.error,
                              });
                              return;
                            }
                            await onRefresh();
                            showToast({
                              variant: 'success',
                              title: 'Honorário marcado como pago/vinculado',
                            });
                          }}
                        >
                          Vincular repasse
                        </Button>
                      ) : (
                        <span className="text-[11px] text-emerald-700 font-medium">
                          Vinculado
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}
