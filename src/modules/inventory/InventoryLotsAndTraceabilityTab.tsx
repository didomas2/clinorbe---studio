import React, { useMemo, useState } from 'react';
import { QrCode, Search, ShieldAlert, ShieldCheck } from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { Modal } from '@/src/components/ui/Modal';
import { formatCentsBRL as formatCentsToBrl } from '@/src/domain/financialMath';
import {
  INVENTORY_LOT_STATUS_LABELS,
  INVENTORY_SERIAL_STATUS_LABELS,
} from '@/src/domain/inventory/labelsAndCatalog';
import {
  classifyLotExpiration,
  traceLotToPatientsAndSurgeries,
  tracePatientToInventoryMaterials,
} from '@/src/domain/inventory/lotAndTraceabilityRules';
import { formatQtyPtBr } from '@/src/domain/inventory/quantityAndCostRules';
import { derivePhysicalBalanceQty } from '@/src/domain/inventory/stockLedgerRules';
import { formatIsoDateBR, getTodayIsoDate } from '@/src/lib/date';
import type { ClinicDataSnapshot } from '@/src/repositories/contracts';
import { inventoryService, type InventoryActor } from '@/src/services/inventoryService';
import type { InventoryLot, InventoryLotStatus } from '@/src/types/inventory';

interface Props {
  snapshot: ClinicDataSnapshot;
  actor: InventoryActor;
  onRefresh: () => Promise<void>;
  onFeedback: (msg: { type: 'success' | 'error'; text: string }) => void;
}

export function InventoryLotsAndTraceabilityTab({ snapshot, actor, onRefresh, onFeedback }: Props) {
  const todayIso = getTodayIsoDate(snapshot.clinic.timezone);
  const [subView, setSubView] = useState<'lotes' | 'series' | 'rastreabilidade'>('lotes');
  const [expiryFilter, setExpiryFilter] = useState<'todos' | 'alertas' | 'vencidos' | 'bloqueados'>('todos');

  // Lot status modal
  const [statusModalLot, setStatusModalLot] = useState<InventoryLot | null>(null);
  const [newStatus, setNewStatus] = useState<InventoryLotStatus>('quarentena');
  const [statusReason, setStatusReason] = useState('');

  // Traceability queries
  const [traceDirection, setTraceDirection] = useState<'lote_para_paciente' | 'paciente_para_lote'>(
    'lote_para_paciente'
  );
  const [lotQuery, setLotQuery] = useState('');
  const [selectedPatientId, setSelectedPatientId] = useState(snapshot.patients[0]?.id ?? '');

  const products = snapshot.inventoryProducts ?? [];
  const lots = snapshot.inventoryLots ?? [];
  const serials = snapshot.inventorySerialItems ?? [];
  const movements = snapshot.inventoryMovements ?? [];
  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const evaluatedLots = useMemo(() => {
    return lots
      .map((lot) => {
        const balance = derivePhysicalBalanceQty(movements, {
          organizationId: snapshot.selectedOrganizationId,
          lotId: lot.id,
        });
        const exp = classifyLotExpiration(
          lot,
          todayIso,
          snapshot.inventorySettings?.expiryAlertDays
        );
        return { lot, balance, exp };
      })
      .filter(({ lot, exp }) => {
        if (expiryFilter === 'vencidos') return exp.category === 'vencido';
        if (expiryFilter === 'alertas') {
          return (
            exp.category === 'vencido' ||
            exp.category === 'critico' ||
            exp.category === 'alerta' ||
            exp.category === 'aviso' ||
            exp.category === 'nao_informada'
          );
        }
        if (expiryFilter === 'bloqueados') {
          return (
            lot.status === 'quarentena' ||
            lot.status === 'interditado' ||
            lot.status === 'em_recolhimento'
          );
        }
        return true;
      });
  }, [lots, movements, snapshot.selectedOrganizationId, todayIso, snapshot.inventorySettings, expiryFilter]);

  const traceabilityHits = useMemo(() => {
    if (traceDirection === 'lote_para_paciente') {
      if (!lotQuery.trim()) return [];
      return traceLotToPatientsAndSurgeries({
        lotNumberQuery: lotQuery,
        organizationId: snapshot.selectedOrganizationId,
        lots,
        surgicalMaterials: snapshot.surgicalMaterialItems ?? [],
        surgicalCases: snapshot.surgicalCases ?? [],
        movements,
        patients: snapshot.patients,
      });
    }
    if (!selectedPatientId) return [];
    return tracePatientToInventoryMaterials({
      patientId: selectedPatientId,
      organizationId: snapshot.selectedOrganizationId,
      lots,
      surgicalMaterials: snapshot.surgicalMaterialItems ?? [],
      surgicalCases: snapshot.surgicalCases ?? [],
      movements,
      patients: snapshot.patients,
    });
  }, [traceDirection, lotQuery, selectedPatientId, snapshot, lots, movements]);

  async function handleUpdateLotStatus(e: React.FormEvent) {
    e.preventDefault();
    if (!statusModalLot) return;
    const res = await inventoryService.updateLotStatus(
      statusModalLot.id,
      newStatus,
      statusReason,
      actor
    );
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao atualizar situação do lote.' });
      return;
    }
    setStatusModalLot(null);
    setStatusReason('');
    await onRefresh();
    onFeedback({ type: 'success', text: 'Situação do lote atualizada e registrada no histórico.' });
  }

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['lotes', `Lotes e validades (${lots.length})`],
              ['series', `Números de série (${serials.length})`],
              ['rastreabilidade', 'Rastreabilidade bidirecional'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setSubView(k)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                subView === k
                  ? 'bg-[#142D40] text-white'
                  : 'bg-slate-100 text-[#172B3A] hover:bg-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {subView === 'lotes' && (
          <select
            value={expiryFilter}
            onChange={(e) =>
              setExpiryFilter(e.target.value as 'todos' | 'alertas' | 'vencidos' | 'bloqueados')
            }
            className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
          >
            <option value="todos">Todos os lotes</option>
            <option value="alertas">Alertas de validade / não informada</option>
            <option value="vencidos">Somente vencidos</option>
            <option value="bloqueados">Quarentena / Interditado / Recolhimento</option>
          </select>
        )}
      </div>

      {/* LOTES E VALIDADES */}
      {subView === 'lotes' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-[#64748B] border-b border-slate-200">
                <tr>
                  <th className="text-left px-4 py-2.5 font-medium">Produto / Lote</th>
                  <th className="text-left px-4 py-2.5 font-medium">Validade</th>
                  <th className="text-left px-4 py-2.5 font-medium">Situação</th>
                  <th className="text-right px-4 py-2.5 font-medium">Saldo atual</th>
                  <th className="text-right px-4 py-2.5 font-medium">Custo unit. aquisição</th>
                  <th className="text-right px-4 py-2.5 font-medium">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {evaluatedLots.map(({ lot, balance, exp }) => {
                  const p = productMap.get(lot.productId);
                  const expBadge =
                    exp.category === 'vencido'
                      ? 'bg-red-50 text-red-700 border-red-200'
                      : exp.category === 'critico' || exp.category === 'nao_informada'
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : exp.category === 'alerta' || exp.category === 'aviso'
                          ? 'bg-yellow-50 text-yellow-800 border-yellow-200'
                          : 'bg-emerald-50 text-emerald-800 border-emerald-200';
                  return (
                    <tr key={lot.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-[#172B3A]">{p?.name ?? 'Produto'}</div>
                        <div className="text-xs text-[#64748B]">
                          Lote: <strong className="text-[#172B3A]">{lot.lotNumber}</strong>
                          {lot.manufacturer ? ` · ${lot.manufacturer}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-xs">
                        <div className="text-[#172B3A]">
                          {lot.expirationNotApplicable
                            ? 'Não aplicável'
                            : lot.expirationDate
                              ? formatIsoDateBR(lot.expirationDate)
                              : 'Não informada'}
                        </div>
                        <span
                          className={`inline-block mt-0.5 text-[11px] px-1.5 py-0.5 rounded border ${expBadge}`}
                        >
                          {exp.label}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-xs">
                        <span
                          className={`px-2 py-0.5 rounded font-medium ${
                            lot.status === 'disponivel'
                              ? 'bg-emerald-50 text-emerald-800'
                              : lot.status === 'esgotado'
                                ? 'bg-slate-100 text-slate-600'
                                : 'bg-red-50 text-red-800'
                          }`}
                        >
                          {INVENTORY_LOT_STATUS_LABELS[lot.status]}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-medium text-[#172B3A]">
                        {formatQtyPtBr(balance)} {p?.consumptionUnit}
                      </td>
                      <td className="px-4 py-2.5 text-right text-xs text-[#172B3A]">
                        {formatCentsToBrl(lot.unitAcquisitionCostCents)}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="inline-flex gap-1">
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setStatusModalLot(lot);
                              setNewStatus(lot.status === 'disponivel' ? 'quarentena' : 'disponivel');
                              setStatusReason('');
                            }}
                          >
                            Alterar situação
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setTraceDirection('lote_para_paciente');
                              setLotQuery(lot.lotNumber);
                              setSubView('rastreabilidade');
                            }}
                          >
                            Rastrear
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* NÚMEROS DE SÉRIE */}
      {subView === 'series' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-[#64748B] border-b border-slate-200">
                <tr>
                  <th className="text-left px-4 py-2.5 font-medium">Número de série / UDI</th>
                  <th className="text-left px-4 py-2.5 font-medium">Produto</th>
                  <th className="text-left px-4 py-2.5 font-medium">Situação</th>
                  <th className="text-right px-4 py-2.5 font-medium">Custo específico</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {serials.map((sn) => (
                  <tr key={sn.id}>
                    <td className="px-4 py-2.5">
                      <div className="font-mono text-xs font-semibold text-[#172B3A]">
                        {sn.serialNumber}
                      </div>
                      {sn.udiCode && <div className="text-[11px] text-[#64748B]">UDI: {sn.udiCode}</div>}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-[#172B3A]">
                      {productMap.get(sn.productId)?.name ?? 'Produto'}
                    </td>
                    <td className="px-4 py-2.5 text-xs">
                      {INVENTORY_SERIAL_STATUS_LABELS[sn.status]}
                    </td>
                    <td className="px-4 py-2.5 text-right text-xs font-medium">
                      {formatCentsToBrl(sn.unitAcquisitionCostCents)}
                    </td>
                  </tr>
                ))}
                {serials.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-sm text-[#64748B]">
                      Nenhum dispositivo serializado cadastrado.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* RASTREABILIDADE BIDIRECIONAL */}
      {subView === 'rastreabilidade' && (
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#172B3A] flex items-center gap-2">
                <QrCode className="w-4 h-4 text-[#24677D]" />
                Rastreabilidade bidirecional demonstrativa (Lote ↔ Paciente / Cirurgia)
              </h3>
              <p className="text-xs text-[#64748B]">
                Consulta exclusivamente ilustrativa; não constitui garantia regulatória ou sanitária
                de produção.
              </p>
            </div>
            <div className="flex gap-1.5">
              <Button
                size="sm"
                variant={traceDirection === 'lote_para_paciente' ? 'primary' : 'secondary'}
                onClick={() => setTraceDirection('lote_para_paciente')}
              >
                Lote → Pacientes
              </Button>
              <Button
                size="sm"
                variant={traceDirection === 'paciente_para_lote' ? 'primary' : 'secondary'}
                onClick={() => setTraceDirection('paciente_para_lote')}
              >
                Paciente → Materiais
              </Button>
            </div>
          </div>

          {traceDirection === 'lote_para_paciente' ? (
            <div className="relative max-w-md">
              <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={lotQuery}
                onChange={(e) => setLotQuery(e.target.value)}
                placeholder="Digite o número do lote (ex.: LOT-IMP-2026A)..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          ) : (
            <select
              value={selectedPatientId}
              onChange={(e) => setSelectedPatientId(e.target.value)}
              className="max-w-md w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
            >
              {snapshot.patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.internalCode} — {p.fullName}
                </option>
              ))}
            </select>
          )}

          {traceabilityHits.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#64748B] border border-dashed border-slate-200 rounded-lg">
              Nenhum registro vinculado encontrado para esta consulta.
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-[#64748B] border-b border-slate-200">
                  <tr>
                    <th className="text-left px-3 py-2 font-medium">Paciente</th>
                    <th className="text-left px-3 py-2 font-medium">Caso cirúrgico</th>
                    <th className="text-left px-3 py-2 font-medium">Material</th>
                    <th className="text-left px-3 py-2 font-medium">Lote / Série</th>
                    <th className="text-left px-3 py-2 font-medium">Data</th>
                    <th className="text-left px-3 py-2 font-medium">Origem</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {traceabilityHits.map((h, idx) => (
                    <tr key={`${h.patientId}-${h.lotNumber}-${idx}`}>
                      <td className="px-3 py-2 font-medium text-[#172B3A]">{h.patientName}</td>
                      <td className="px-3 py-2 text-[#24677D]">{h.surgicalCaseCode ?? '-'}</td>
                      <td className="px-3 py-2">
                        {h.productName} ({formatQtyPtBr(h.quantity)} {h.unit})
                      </td>
                      <td className="px-3 py-2 font-mono">
                        {h.lotNumber}
                        {h.serialNumber ? ` / SN: ${h.serialNumber}` : ''}
                      </td>
                      <td className="px-3 py-2">{h.usageDate ? formatIsoDateBR(h.usageDate) : '-'}</td>
                      <td className="px-3 py-2">
                        {h.isExternalThirdParty ? (
                          <span className="text-amber-800">Terceiro / Externo</span>
                        ) : (
                          <span className="text-emerald-700">Estoque próprio</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Modal Alterar Situação do Lote */}
      <Modal
        open={Boolean(statusModalLot)}
        onClose={() => setStatusModalLot(null)}
        title={`Situação do lote — ${statusModalLot?.lotNumber ?? ''}`}
        subtitle="Lotes em quarentena, interditados ou em recolhimento são bloqueados para baixa operacional normal"
        size="sm"
      >
        <form onSubmit={(e) => void handleUpdateLotStatus(e)} className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">Nova situação *</label>
            <select
              value={newStatus}
              onChange={(e) => setNewStatus(e.target.value as InventoryLotStatus)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
            >
              {Object.entries(INVENTORY_LOT_STATUS_LABELS).map(([k, lbl]) => (
                <option key={k} value={k}>
                  {lbl}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">Motivo obrigatório *</label>
            <textarea
              required
              rows={2}
              value={statusReason}
              onChange={(e) => setStatusReason(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button type="button" variant="secondary" onClick={() => setStatusModalLot(null)}>
              Cancelar
            </Button>
            <Button type="submit">
              {newStatus === 'disponivel' ? (
                <ShieldCheck className="w-3.5 h-3.5" />
              ) : (
                <ShieldAlert className="w-3.5 h-3.5" />
              )}
              Salvar situação
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
