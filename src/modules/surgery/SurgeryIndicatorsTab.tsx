import React, { useMemo, useState } from 'react';
import { BarChart3, Info } from 'lucide-react';
import {
  formatBasisPointsPercent,
  formatCentsBRL,
} from '@/src/domain/financialMath';
import { formatDurationMinutesLabel } from '@/src/domain/surgery/operativeRecordRules';
import { computeComplicationIndicators } from '@/src/domain/surgery/postOpRules';
import { SURGICAL_LOCATION_TYPE_LABELS } from '@/src/domain/surgery/surgicalCaseRules';
import { computeManagerialSurgicalIndicators } from '@/src/domain/surgery/surgicalCostAndIndicatorsRules';
import type { ClinicDataSnapshot, SurgicalLocationType } from '@/src/types/models';

export function SurgeryIndicatorsTab({ snapshot }: { snapshot: ClinicDataSnapshot }) {
  const [professionalId, setProfessionalId] = useState<string>('all');
  const [locationType, setLocationType] = useState<SurgicalLocationType | 'all'>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const managerial = useMemo(
    () =>
      computeManagerialSurgicalIndicators({
        cases: snapshot.surgicalCases ?? [],
        operativeRecords: snapshot.surgicalOperativeRecords ?? [],
        materials: snapshot.surgicalMaterialItems ?? [],
        professionalId,
        locationType,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
      }),
    [snapshot, professionalId, locationType, dateFrom, dateTo]
  );

  const complicationsReport = useMemo(
    () =>
      computeComplicationIndicators({
        cases: snapshot.surgicalCases ?? [],
        complications: snapshot.postOpComplications ?? [],
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
      }),
    [snapshot, dateFrom, dateTo]
  );

  return (
    <div className="space-y-4">
      {/* Filtros */}
      <div className="rounded-lg border border-slate-200 bg-white p-4 grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div>
          <label className="block text-[11px] font-medium text-[#64748B] mb-1">Profissional</label>
          <select
            value={professionalId}
            onChange={(e) => setProfessionalId(e.target.value)}
            className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="all">Todos os profissionais</option>
            {snapshot.professionals.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-medium text-[#64748B] mb-1">Local</label>
          <select
            value={locationType}
            onChange={(e) => setLocationType(e.target.value as SurgicalLocationType | 'all')}
            className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="all">Todos os locais</option>
            {(Object.keys(SURGICAL_LOCATION_TYPE_LABELS) as SurgicalLocationType[]).map((lt) => (
              <option key={lt} value={lt}>
                {SURGICAL_LOCATION_TYPE_LABELS[lt]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-medium text-[#64748B] mb-1">Período inicial</label>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-[#64748B] mb-1">Período final</label>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
          />
        </div>
      </div>

      {/* KPIs gerenciais */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-lg border border-slate-200 bg-white p-3.5">
          <p className="text-xs text-[#64748B]">Casos no filtro / Realizados</p>
          <p className="text-xl font-bold text-[#142D40] mt-1">
            {managerial.totalCasesInFilter} / {managerial.realizedCasesCount}
          </p>
          <p className="text-[11px] text-[#64748B]">
            Com registro transoperatório: {managerial.realizedCasesWithOperativeRecordCount}
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-3.5">
          <p className="text-xs text-[#64748B]">Adiamentos e cancelamentos</p>
          <p className="text-xl font-bold text-[#142D40] mt-1">
            {managerial.postponedOrCancelledCount}
            {managerial.postponementOrCancellationRateBp !== null
              ? ` (${formatBasisPointsPercent(managerial.postponementOrCancellationRateBp)})`
              : ''}
          </p>
          <p className="text-[11px] text-[#64748B]">Sobre {managerial.totalCasesInFilter} casos</p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-3.5">
          <p className="text-xs text-[#64748B]">Duração média (Planejada vs Real)</p>
          <p className="text-base font-bold text-[#142D40] mt-1">
            {formatDurationMinutesLabel(managerial.averagePlannedDurationMinutes)} /{' '}
            {formatDurationMinutesLabel(managerial.averageActualDurationMinutes)}
          </p>
          <p className="text-[11px] text-[#64748B]">Baseado nos registros preenchidos</p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-3.5">
          <p className="text-xs text-[#64748B]">Materiais utilizados (custos próprios)</p>
          <p className="text-xl font-bold text-[#142D40] mt-1">
            {formatCentsBRL(managerial.totalUsedMaterialsOwnCostCents)}
          </p>
          <p className="text-[11px] text-[#64748B]">Exclui OPME paga a terceiros</p>
        </div>
      </div>

      {/* Distribuição por local e procedimento */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-2.5">
          <h3 className="text-sm font-semibold text-[#142D40] flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-[#24677D]" />
            Cirurgias por local de atendimento
          </h3>
          {managerial.byLocation.length === 0 ? (
            <p className="text-xs text-[#64748B]">Sem dados no filtro atual.</p>
          ) : (
            <div className="space-y-2">
              {managerial.byLocation.map((loc) => (
                <div key={loc.locationType} className="flex items-center justify-between text-xs">
                  <span className="text-[#172B3A]">{loc.locationLabel}</span>
                  <span className="font-semibold text-[#142D40]">
                    {loc.totalCases} total · {loc.realizedCases} realizada(s)
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-2.5">
          <h3 className="text-sm font-semibold text-[#142D40]">
            Cirurgias por procedimento principal
          </h3>
          {managerial.byProcedure.length === 0 ? (
            <p className="text-xs text-[#64748B]">Sem dados no filtro atual.</p>
          ) : (
            <div className="space-y-2">
              {managerial.byProcedure.map((proc) => (
                <div
                  key={proc.procedureName}
                  className="flex items-center justify-between gap-2 text-xs"
                >
                  <span className="text-[#172B3A] truncate">{proc.procedureName}</span>
                  <span className="font-semibold text-[#142D40] whitespace-nowrap">
                    {proc.totalCases} ({proc.realizedCases} real.) ·{' '}
                    {formatCentsBRL(proc.usedMaterialsOwnCostCents)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Indicadores descritivos de intercorrências (transparência metodológica obrigatória, SEM rankings) */}
      <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
        <div>
          <h3 className="text-sm font-semibold text-[#142D40]">
            Indicadores descritivos de intercorrências pós-operatórias
          </h3>
          <p className="text-xs text-[#64748B] mt-0.5">
            Período: <strong>{complicationsReport.periodLabel}</strong>
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-[#F4F7FA] p-3 text-xs space-y-1">
          <p className="text-[#172B3A]">
            <strong>Numerador (registros de intercorrências):</strong>{' '}
            {complicationsReport.numeratorComplicationsCount} em{' '}
            {complicationsReport.numeratorCasesWithComplicationCount} caso(s) distinto(s) ·{' '}
            <strong>Denominador (cirurgias realizadas/acompanhamento/encerradas):</strong>{' '}
            {complicationsReport.denominatorRealizedCasesCount} ·{' '}
            <strong>Proporção descritiva:</strong>{' '}
            {complicationsReport.casesWithComplicationRateBp !== null
              ? formatBasisPointsPercent(complicationsReport.casesWithComplicationRateBp)
              : 'Denominador igual a zero'}
          </p>
          <p className="text-[11px] text-[#64748B]">
            <strong>Critério de inclusão:</strong> {complicationsReport.inclusionCriteria}
          </p>
          <p className="text-[11px] text-[#64748B] flex items-start gap-1.5">
            <Info className="w-3.5 h-3.5 text-[#24677D] shrink-0 mt-0.5" />
            <span>{complicationsReport.completenessDisclaimer}</span>
          </p>
        </div>

        {complicationsReport.byCategory.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-[#64748B]">
                <tr>
                  <th className="px-3 py-2 font-semibold">Categoria registrada manualmente</th>
                  <th className="px-3 py-2 font-semibold">Ocorrências</th>
                  <th className="px-3 py-2 font-semibold">Casos distintos</th>
                  <th className="px-3 py-2 font-semibold">Proporção no denominador</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {complicationsReport.byCategory.map((row) => (
                  <tr key={row.category}>
                    <td className="px-3 py-2 font-medium text-[#172B3A]">{row.category}</td>
                    <td className="px-3 py-2">{row.count}</td>
                    <td className="px-3 py-2">{row.distinctCasesCount}</td>
                    <td className="px-3 py-2">
                      {row.rateBp !== null ? formatBasisPointsPercent(row.rateBp) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
