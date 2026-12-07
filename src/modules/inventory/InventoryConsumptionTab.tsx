import React, { useMemo, useState } from 'react';
import { AlertTriangle, Briefcase, CheckCircle2, ClipboardCheck, Plus, RotateCcw, Scale } from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { Modal } from '@/src/components/ui/Modal';
import { formatCentsBRL as formatCentsToBrl } from '@/src/domain/financialMath';
import { computeProcedureMaterialCostComparison } from '@/src/domain/inventory/inventoryCountAndReportingRules';
import { suggestLotsFEFO } from '@/src/domain/inventory/lotAndTraceabilityRules';
import { buildEstimatedMaterialsFromTechnicalSheet } from '@/src/domain/inventory/procedureExecutionAndExternalRules';
import { computeSeparatedAcquisitionVsConsumptionSummary } from '@/src/domain/inventory/procurementRules';
import { formatQtyPtBr, roundQty4 } from '@/src/domain/inventory/quantityAndCostRules';
import { formatIsoDateBR, getTodayIsoDate } from '@/src/lib/date';
import type { ClinicDataSnapshot } from '@/src/repositories/contracts';
import { inventoryService, type InventoryActor } from '@/src/services/inventoryService';
import type { ExternalMaterialWithdrawal, MaterialOwnershipType } from '@/src/types/inventory';

interface Props {
  snapshot: ClinicDataSnapshot;
  actor: InventoryActor;
  onRefresh: () => Promise<void>;
  onFeedback: (msg: { type: 'success' | 'error'; text: string }) => void;
}

export function InventoryConsumptionTab({ snapshot, actor, onRefresh, onFeedback }: Props) {
  const todayIso = getTodayIsoDate(snapshot.clinic.timezone);
  const products = snapshot.inventoryProducts ?? [];
  const locations = snapshot.inventoryLocations ?? [];
  const lots = snapshot.inventoryLots ?? [];
  const movements = snapshot.inventoryMovements ?? [];
  const reservations = snapshot.inventoryReservations ?? [];
  const pendings = snapshot.inventoryConsumptionPendings ?? [];
  const surgicalCases = snapshot.surgicalCases ?? [];
  const surgicalMaterials = snapshot.surgicalMaterialItems ?? [];
  const technicalSheets = snapshot.procedureTechnicalSheets ?? [];
  const procedureExecutions = snapshot.procedureExecutions ?? [];
  const externalWithdrawals = snapshot.externalMaterialWithdrawals ?? [];

  const [consumeModalOpen, setConsumeModalOpen] = useState(false);
  const [returnModalOpen, setReturnModalOpen] = useState(false);
  const [sheetModalOpen, setSheetModalOpen] = useState(false);
  const [withdrawalModalOpen, setWithdrawalModalOpen] = useState(false);
  const [reconcileTarget, setReconcileTarget] = useState<ExternalMaterialWithdrawal | null>(null);

  // Consume form
  const [productId, setProductId] = useState(products[0]?.id ?? '');
  const [locationId, setLocationId] = useState(locations[0]?.id ?? '');
  const [lotId, setLotId] = useState('');
  const [ownership, setOwnership] = useState<MaterialOwnershipType>('clinica');
  const [qtyStr, setQtyStr] = useState('1');
  const [surgicalCaseId, setSurgicalCaseId] = useState(surgicalCases[0]?.id ?? '');
  const [justification, setJustification] = useState('');
  const [explicitConfirm, setExplicitConfirm] = useState(false);
  const [allowClinicalPending, setAllowClinicalPending] = useState(false);

  // Return unused sealed material form
  const [retConfirmIntegrity, setRetConfirmIntegrity] = useState(false);

  // Procedure execution (technical sheet) modal state
  const [execPatientId, setExecPatientId] = useState(snapshot.patients[0]?.id ?? '');
  const [execProcedureId, setExecProcedureId] = useState(snapshot.procedures[0]?.id ?? '');
  const [execProfessionalId, setExecProfessionalId] = useState(
    actor.professionalId ?? snapshot.professionals[0]?.id ?? ''
  );
  const [execLocationId, setExecLocationId] = useState(locations[0]?.id ?? '');
  const [execExplicitConfirm, setExecExplicitConfirm] = useState(false);
  const [execRows, setExecRows] = useState<
    Array<{
      key: string;
      productId: string;
      lotId: string;
      ownership: MaterialOwnershipType;
      description: string;
      estimatedQty: number;
      actualQtyStr: string;
      isUnused: boolean;
      isAdditional: boolean;
      partnerLabel: string;
    }>
  >([]);

  // External withdrawal form state
  const [wSourceLocId, setWSourceLocId] = useState(locations[0]?.id ?? '');
  const [wExtLocId, setWExtLocId] = useState(locations[1]?.id ?? locations[0]?.id ?? '');
  const [wProductId, setWProductId] = useState(products[0]?.id ?? '');
  const [wLotId, setWLotId] = useState('');
  const [wQtyStr, setWQtyStr] = useState('2');
  const [wJustification, setWJustification] = useState('');

  // Reconcile withdrawal state
  const [recInputs, setRecInputs] = useState<
    Record<string, { consumedStr: string; returnedStr: string }>
  >({});

  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const lotMap = useMemo(() => new Map(lots.map((l) => [l.id, l])), [lots]);
  const locationMap = useMemo(() => new Map(locations.map((l) => [l.id, l])), [locations]);
  const patientMap = useMemo(() => new Map(snapshot.patients.map((p) => [p.id, p])), [snapshot.patients]);

  const fefoSuggestions = useMemo(
    () =>
      productId && locationId
        ? suggestLotsFEFO({
            lots,
            movements,
            reservations,
            organizationId: snapshot.selectedOrganizationId,
            productId,
            locationId,
            referenceIsoDate: todayIso,
            thresholds: snapshot.inventorySettings?.expiryAlertDays,
          })
        : [],
    [lots, movements, reservations, snapshot.selectedOrganizationId, productId, locationId, todayIso, snapshot.inventorySettings]
  );

  // Comparação previsto vs realizado por caso cirúrgico
  const caseComparisons = useMemo(() => {
    return surgicalCases.map((sc) => {
      const sheet = technicalSheets.find(
        (s) => s.procedureId === sc.primaryProcedureId && s.isCurrentVersion
      );
      const scMaterials = surgicalMaterials.filter((m) => m.surgicalCaseId === sc.id);
      const scMovements = movements.filter((m) => m.surgicalCaseId === sc.id);
      const variance = computeProcedureMaterialCostComparison({
        technicalSheet: sheet,
        surgicalMaterials: scMaterials,
        consumptionMovements: scMovements,
        products,
      });
      return { sc, variance };
    });
  }, [surgicalCases, technicalSheets, surgicalMaterials, movements, products]);

  // Separação metodológica Aquisição vs Consumo (evita dupla contagem econômica)
  const doubleCountGuard = useMemo(() => {
    const acquisitionPayables = snapshot.payableTitles
      .filter((p) => p.isInventoryAcquisition && p.status !== 'cancelada')
      .reduce((acc, p) => acc + p.amountCents, 0);
    const consumedCost = movements
      .filter((m) => m.movementType === 'saida_consumo' && !m.isReversed)
      .reduce((acc, m) => acc + m.totalCostCentsSnapshot, 0);
    return computeSeparatedAcquisitionVsConsumptionSummary({
      inventoryAcquisitionPayablesCents: acquisitionPayables,
      consumedMaterialsCostCents: consumedCost,
    });
  }, [snapshot.payableTitles, movements]);

  async function handleRecordConsumption(e: React.FormEvent) {
    e.preventDefault();
    const sc = surgicalCases.find((c) => c.id === surgicalCaseId);
    const res = await inventoryService.recordClinicalConsumption(
      {
        productId,
        lotId: lotId || undefined,
        locationId,
        ownership,
        quantity: Number(qtyStr.replace(',', '.')),
        movementDate: todayIso,
        originType: sc ? 'cirurgia' : 'procedimento',
        patientId: sc?.patientId,
        surgicalCaseId: sc?.id,
        procedureId: sc?.primaryProcedureId,
        explicitConfirmation: explicitConfirm,
        allowClinicalPendingOnIssue: allowClinicalPending,
        justification: justification || 'Consumo registrado em procedimento/cirurgia',
      },
      actor
    );
    if (!res.ok || !res.data) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao registrar consumo.' });
      return;
    }
    setConsumeModalOpen(false);
    setExplicitConfirm(false);
    setAllowClinicalPending(false);
    await onRefresh();
    onFeedback({
      type: 'success',
      text:
        res.data.mode === 'pending_reconciliation'
          ? 'Registro clínico preservado com pendência administrativa de conciliação (sem estoque negativo).'
          : 'Consumo confirmado e custo histórico registrado no momento da baixa.',
    });
  }

  async function handleReturnUnused(e: React.FormEvent) {
    e.preventDefault();
    const res = await inventoryService.returnUnusedMaterialToStock(
      {
        productId,
        lotId: lotId || undefined,
        locationId,
        ownership,
        quantity: Number(qtyStr.replace(',', '.')),
        movementDate: todayIso,
        administrativeIntegrityConfirmed: retConfirmIntegrity,
        justification: justification || 'Material fechado não utilizado retornado ao estoque',
      },
      actor
    );
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao registrar devolução.' });
      return;
    }
    setReturnModalOpen(false);
    setRetConfirmIntegrity(false);
    await onRefresh();
    onFeedback({ type: 'success', text: 'Material íntegro não utilizado retornado ao estoque.' });
  }

  async function handleResolvePending(pendingId: string) {
    const res = await inventoryService.resolvePendingConsumption(
      pendingId,
      'Conciliação administrativa revisada',
      actor
    );
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao conciliar pendência.' });
      return;
    }
    await onRefresh();
    onFeedback({ type: 'success', text: 'Pendência de conciliação marcada como resolvida.' });
  }

  function populateSheetRowsForProcedure(procId: string, locId: string) {
    const activeSheet = technicalSheets.find(
      (s) => s.procedureId === procId && s.isCurrentVersion && s.active
    );
    const drafts = buildEstimatedMaterialsFromTechnicalSheet({
      technicalSheet: activeSheet,
      products,
      pricingMaterials: snapshot.pricingMaterials ?? [],
    });
    setExecRows(
      drafts.map((d, idx) => {
        const firstFefo =
          d.productId && locId
            ? suggestLotsFEFO({
                lots,
                movements,
                reservations,
                organizationId: snapshot.selectedOrganizationId,
                productId: d.productId,
                locationId: locId,
                referenceIsoDate: todayIso,
                thresholds: snapshot.inventorySettings?.expiryAlertDays,
              })[0]?.lot.id ?? ''
            : '';
        return {
          key: `${d.sourceLineItemId}-${idx}`,
          productId: d.productId ?? '',
          lotId: firstFefo,
          ownership: d.defaultOwnership,
          description: d.description,
          estimatedQty: d.estimatedQty,
          actualQtyStr: String(d.estimatedQty),
          isUnused: false,
          isAdditional: false,
          partnerLabel: d.defaultOwnership === 'clinica' ? '' : 'Clínica parceira',
        };
      })
    );
  }

  async function handleConfirmSheetExecution(e: React.FormEvent) {
    e.preventDefault();
    const res = await inventoryService.confirmProcedureMaterialConsumption(
      {
        patientId: execPatientId,
        professionalId: execProfessionalId,
        procedureId: execProcedureId,
        executedAt: todayIso,
        explicitConfirmation: execExplicitConfirm,
        items: execRows.map((row) => ({
          productId: row.productId || undefined,
          lotId: row.lotId || undefined,
          locationId: execLocationId || undefined,
          ownership: row.ownership,
          descriptionSnapshot: row.description,
          estimatedQty: row.estimatedQty,
          actualQty: row.isUnused ? 0 : Number(row.actualQtyStr.replace(',', '.')),
          isUnused: row.isUnused,
          isAdditional: row.isAdditional,
          providedByPartnerLabel: row.partnerLabel || undefined,
        })),
      },
      actor
    );
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao confirmar consumo por ficha técnica.' });
      return;
    }
    setSheetModalOpen(false);
    setExecExplicitConfirm(false);
    await onRefresh();
    onFeedback({
      type: 'success',
      text: 'Execução e consumo real por ficha técnica confirmados com rastreabilidade.',
    });
  }

  async function handleCreateWithdrawal(e: React.FormEvent) {
    e.preventDefault();
    const res = await inventoryService.createExternalMaterialWithdrawal(
      {
        sourceLocationId: wSourceLocId,
        externalLocationId: wExtLocId,
        professionalId: actor.professionalId ?? snapshot.professionals[0]?.id ?? '',
        withdrawalDate: todayIso,
        justification: wJustification || 'Retirada para atendimento externo / maleta',
        items: [
          {
            productId: wProductId,
            lotId: wLotId || undefined,
            ownership: 'clinica',
            quantity: Number(wQtyStr.replace(',', '.')),
          },
        ],
      },
      actor
    );
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao registrar retirada externa.' });
      return;
    }
    setWithdrawalModalOpen(false);
    setWJustification('');
    await onRefresh();
    onFeedback({
      type: 'success',
      text: `Retirada externa ${res.data?.code ?? ''} registrada (transferência para maleta sem baixa dupla).`,
    });
  }

  async function handleReconcileWithdrawal(e: React.FormEvent) {
    e.preventDefault();
    if (!reconcileTarget) return;
    const payloadItems = reconcileTarget.items
      .map((item) => {
        const entry = recInputs[item.id] ?? { consumedStr: '0', returnedStr: '0' };
        return {
          withdrawalItemId: item.id,
          consumedQty: Number(entry.consumedStr.replace(',', '.')) || 0,
          returnedQty: Number(entry.returnedStr.replace(',', '.')) || 0,
        };
      })
      .filter((i) => i.consumedQty > 0 || i.returnedQty > 0);

    const res = await inventoryService.reconcileExternalMaterialWithdrawal(
      reconcileTarget.id,
      { reconciledDate: todayIso, items: payloadItems },
      actor
    );
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao conciliar retirada externa.' });
      return;
    }
    setReconcileTarget(null);
    await onRefresh();
    onFeedback({
      type: 'success',
      text: 'Retirada externa conciliada (consumo real deduzido da maleta e sobras devolvidas à origem).',
    });
  }

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-[#172B3A]">
            Consumo clínico/cirúrgico, fichas técnicas e retiradas externas
          </h3>
          <p className="text-xs text-[#64748B]">
            Baixas exigem confirmação explícita. Agendamentos e aceite de orçamento jamais deduzem
            estoque automaticamente.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              const firstProc = snapshot.procedures[0]?.id ?? '';
              setExecProcedureId(firstProc);
              populateSheetRowsForProcedure(firstProc, execLocationId || locations[0]?.id || '');
              setExecExplicitConfirm(false);
              setSheetModalOpen(true);
            }}
          >
            <ClipboardCheck className="w-3.5 h-3.5" />
            Consumo por ficha técnica
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setWJustification('');
              setWithdrawalModalOpen(true);
            }}
          >
            <Briefcase className="w-3.5 h-3.5" />
            Retirada externa (maleta)
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setJustification('');
              setRetConfirmIntegrity(false);
              setReturnModalOpen(true);
            }}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Devolver não utilizado
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setJustification('');
              setExplicitConfirm(false);
              setConsumeModalOpen(true);
            }}
          >
            <Plus className="w-3.5 h-3.5" />
            Registrar consumo
          </Button>
        </div>
      </div>

      {/* Salvaguarda contra dupla contagem Aquisição vs Consumo */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
        <div className="flex items-center gap-2 text-sm font-semibold text-[#172B3A] mb-2">
          <Scale className="w-4 h-4 text-[#24677D]" />
          Separação metodológica: Aquisição de Estoque vs. Custo Econômico de Consumo
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <div className="text-[#64748B]">Obrigações de aquisição (Contas a Pagar)</div>
            <div className="text-base font-semibold text-[#172B3A] mt-0.5">
              {formatCentsToBrl(doubleCountGuard.acquisitionCashOutflowCents)}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <div className="text-[#64748B]">Materiais efetivamente consumidos</div>
            <div className="text-base font-semibold text-[#24677D] mt-0.5">
              {formatCentsToBrl(doubleCountGuard.consumedMaterialsEconomicCostCents)}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200">
            <div className="text-emerald-800 font-medium">
              Custo econômico apropriado aos procedimentos
            </div>
            <div className="text-base font-semibold text-emerald-900 mt-0.5">
              {formatCentsToBrl(doubleCountGuard.economicCostOfProceduresCents)}
            </div>
          </div>
        </div>
        <p className="text-[11px] text-[#64748B] mt-2">{doubleCountGuard.methodologyNote}</p>
      </div>

      {/* Pendências administrativas de conciliação clínica */}
      {pendings.length > 0 && (
        <div className="bg-white rounded-xl border border-amber-200 shadow-xs overflow-hidden">
          <div className="px-4 py-3 bg-amber-50 border-b border-amber-200 flex items-center gap-2 text-xs font-semibold text-amber-900">
            <AlertTriangle className="w-4 h-4" />
            Pendências administrativas de consumo clínico ({pendings.length})
          </div>
          <div className="divide-y divide-slate-100">
            {pendings.map((item) => (
              <div key={item.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <div className="font-medium text-[#172B3A]">
                    {productMap.get(item.productId)?.name} — {formatQtyPtBr(item.quantity)} {item.unit}
                  </div>
                  <div className="text-[#64748B]">
                    {formatIsoDateBR(item.recordedDate)} · Motivo: {item.reason} · {item.notes}
                  </div>
                </div>
                {item.status === 'pendente_conciliacao' ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void handleResolvePending(item.id)}
                  >
                    Marcar conciliado
                  </Button>
                ) : (
                  <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Conciliado
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Comparativo Previsto vs Realizado por Caso Cirúrgico */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200">
          <h4 className="text-sm font-semibold text-[#172B3A]">
            Comparativo de custos de materiais: Previsto vs. Realizado
          </h4>
          <p className="text-xs text-[#64748B]">
            Integrado às fichas técnicas e casos cirúrgicos. Não altera automaticamente o preço
            contratado com o paciente.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-[#64748B] border-b border-slate-200">
              <tr>
                <th className="text-left px-4 py-2.5 font-medium">Caso cirúrgico / Procedimento</th>
                <th className="text-right px-4 py-2.5 font-medium">Previsto</th>
                <th className="text-right px-4 py-2.5 font-medium">Realizado</th>
                <th className="text-right px-4 py-2.5 font-medium">Diferença (R$ / %)</th>
                <th className="text-left px-4 py-2.5 font-medium">Desvios identificados</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {caseComparisons.map(({ sc, variance }) => (
                <tr key={sc.id}>
                  <td className="px-4 py-2.5">
                    <div className="font-semibold text-[#172B3A]">{sc.code}</div>
                    <div className="text-[#64748B]">{sc.primaryProcedureNameSnapshot}</div>
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    {formatCentsToBrl(variance.plannedMaterialsCostCents)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-semibold text-[#172B3A]">
                    {formatCentsToBrl(variance.actualMaterialsCostCents)}
                  </td>
                  <td
                    className={`px-4 py-2.5 text-right font-semibold ${
                      variance.differenceCents > 0 ? 'text-red-700' : 'text-emerald-700'
                    }`}
                  >
                    {variance.differenceCents >= 0 ? '+' : ''}
                    {formatCentsToBrl(variance.differenceCents)}
                    {variance.differencePercent !== null ? ` (${variance.differencePercent}%)` : ''}
                  </td>
                  <td className="px-4 py-2.5 text-[#64748B]">
                    {variance.unplannedMaterialsUsed.length > 0 && (
                      <div>
                        Não previstos: {variance.unplannedMaterialsUsed.map((u) => u.productName).join(', ')}
                      </div>
                    )}
                    {variance.plannedMaterialsUnused.length > 0 && (
                      <div>
                        Não utilizados: {variance.plannedMaterialsUnused.map((u) => u.description).join(', ')}
                      </div>
                    )}
                    {variance.unplannedMaterialsUsed.length === 0 &&
                      variance.plannedMaterialsUnused.length === 0 && <span>Conforme previsto</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Retiradas Externas (Maleta / Atendimento em Parceiro) */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-semibold text-[#172B3A]">
              Retiradas externas / maleta ({externalWithdrawals.length})
            </h4>
            <p className="text-xs text-[#64748B]">
              Transferência rastreada da origem para maleta/local externo; consumo e devolução de
              sobras são conciliados sem baixa dupla.
            </p>
          </div>
        </div>
        {externalWithdrawals.length === 0 ? (
          <div className="p-4 text-xs text-[#64748B]">
            Nenhuma retirada externa registrada até o momento.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-[#64748B] border-b border-slate-200">
                <tr>
                  <th className="text-left px-4 py-2 font-medium">Código / Data</th>
                  <th className="text-left px-4 py-2 font-medium">Origem → Maleta</th>
                  <th className="text-left px-4 py-2 font-medium">Itens (Ret / Cons / Dev)</th>
                  <th className="text-left px-4 py-2 font-medium">Situação</th>
                  <th className="text-right px-4 py-2 font-medium">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {externalWithdrawals.map((w) => (
                  <tr key={w.id}>
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-[#172B3A]">{w.code}</div>
                      <div className="text-[#64748B]">{formatIsoDateBR(w.withdrawalDate)}</div>
                    </td>
                    <td className="px-4 py-2.5 text-[#172B3A]">
                      {locationMap.get(w.sourceLocationId)?.name ?? 'Origem'} →{' '}
                      {locationMap.get(w.externalLocationId)?.name ?? 'Externo'}
                    </td>
                    <td className="px-4 py-2.5 text-[#64748B]">
                      {w.items.map((it) => (
                        <div key={it.id}>
                          {productMap.get(it.productId)?.name ?? 'Produto'}:{' '}
                          <strong>{formatQtyPtBr(it.withdrawnQty)}</strong> /{' '}
                          {formatQtyPtBr(it.consumedQty)} / {formatQtyPtBr(it.returnedQty)} {it.unit}
                        </div>
                      ))}
                    </td>
                    <td className="px-4 py-2.5 capitalize font-medium text-[#172B3A]">
                      {w.status.replace('_', ' ')}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {w.status !== 'conciliado' && w.status !== 'cancelado' ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            const init: Record<string, { consumedStr: string; returnedStr: string }> = {};
                            for (const it of w.items) {
                              const rem = Math.max(0, roundQty4(it.withdrawnQty - it.consumedQty - it.returnedQty));
                              init[it.id] = { consumedStr: String(rem), returnedStr: '0' };
                            }
                            setRecInputs(init);
                            setReconcileTarget(w);
                          }}
                        >
                          Conciliar
                        </Button>
                      ) : (
                        <span className="text-emerald-700 font-medium">Conciliado</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Execuções de procedimentos com ficha técnica confirmada */}
      {procedureExecutions.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200">
            <h4 className="text-sm font-semibold text-[#172B3A]">
              Execuções de procedimentos confirmadas ({procedureExecutions.length})
            </h4>
            <p className="text-xs text-[#64748B]">
              Rastreamento de materiais próprios confirmados separadamente de materiais fornecidos
              por parceiros/hospitais.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-[#64748B] border-b border-slate-200">
                <tr>
                  <th className="text-left px-4 py-2 font-medium">Data / Procedimento</th>
                  <th className="text-left px-4 py-2 font-medium">Paciente</th>
                  <th className="text-right px-4 py-2 font-medium">Estimado (ficha)</th>
                  <th className="text-right px-4 py-2 font-medium">Confirmado (próprio)</th>
                  <th className="text-left px-4 py-2 font-medium">Parceiro / Não utilizados</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {procedureExecutions.map((ex) => (
                  <tr key={ex.id}>
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-[#172B3A]">{ex.procedureNameSnapshot}</div>
                      <div className="text-[#64748B]">{formatIsoDateBR(ex.executedAt)}</div>
                    </td>
                    <td className="px-4 py-2.5 text-[#172B3A]">
                      {patientMap.get(ex.patientId)?.fullName ?? 'Paciente'}
                    </td>
                    <td className="px-4 py-2.5 text-right text-[#64748B]">
                      {formatCentsToBrl(ex.estimatedMaterialsCostCents ?? 0)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold text-[#172B3A]">
                      {formatCentsToBrl(ex.confirmedOwnMaterialsCostCents ?? 0)}
                    </td>
                    <td className="px-4 py-2.5 text-[#64748B]">
                      {ex.partnerProvidedMaterials.length > 0 && (
                        <div>
                          Parceiro: {ex.partnerProvidedMaterials.map((m) => `${m.productNameSnapshot} (${m.quantity})`).join(', ')}
                        </div>
                      )}
                      {ex.unusedEstimatedItems.length > 0 && (
                        <div>
                          Não usados: {ex.unusedEstimatedItems.map((u) => u.description).join(', ')}
                        </div>
                      )}
                      {ex.partnerProvidedMaterials.length === 0 && ex.unusedEstimatedItems.length === 0 && (
                        <span>Somente estoque próprio</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal Registrar Consumo com Sugestão FEFO */}
      <Modal
        open={consumeModalOpen}
        onClose={() => setConsumeModalOpen(false)}
        title="Registrar consumo clínico / cirúrgico"
        subtitle="Sugestão FEFO para organização física (distinta da metodologia econômica de custeio)"
        size="md"
      >
        <form onSubmit={(e) => void handleRecordConsumption(e)} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Produto *</label>
              <select
                value={productId}
                onChange={(e) => {
                  setProductId(e.target.value);
                  setLotId('');
                }}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {products.filter((p) => p.active).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.internalCode} — {p.name} ({p.consumptionUnit})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Local de origem *</label>
              <select
                value={locationId}
                onChange={(e) => setLocationId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">
                Lote (FEFO sugerido primeiro)
              </label>
              <select
                value={lotId}
                onChange={(e) => setLotId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="">Sem lote específico</option>
                {fefoSuggestions.map((s) => (
                  <option key={s.lot.id} value={s.lot.id}>
                    {s.isRecommendedFirst ? '[Sugestão FEFO] ' : ''}
                    {s.lot.lotNumber} — Disp: {formatQtyPtBr(s.availableQty)} ({s.expirationEvaluation.label})
                  </option>
                ))}
                {lots
                  .filter(
                    (l) =>
                      l.productId === productId &&
                      !fefoSuggestions.some((s) => s.lot.id === l.id)
                  )
                  .map((l) => (
                    <option key={l.id} value={l.id}>
                      [Bloqueado/Sem saldo] {l.lotNumber} ({l.status})
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Quantidade *</label>
              <input
                required
                value={qtyStr}
                onChange={(e) => setQtyStr(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Caso cirúrgico (opc.)</label>
              <select
                value={surgicalCaseId}
                onChange={(e) => setSurgicalCaseId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="">Atendimento ambulatorial</option>
                {surgicalCases.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.primaryProcedureNameSnapshot}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">Justificativa *</label>
            <input
              required
              value={justification}
              onChange={(e) => setJustification(e.target.value)}
              placeholder="Ex.: Consumo confirmado durante procedimento cirúrgico"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>

          <label className="flex items-start gap-2 text-xs text-[#172B3A]">
            <input
              type="checkbox"
              checked={explicitConfirm}
              onChange={(e) => setExplicitConfirm(e.target.checked)}
              className="mt-0.5"
            />
            <span>Confirmo que o material foi efetivamente utilizado e autorizo a baixa.</span>
          </label>

          <label className="flex items-start gap-2 text-xs text-[#64748B]">
            <input
              type="checkbox"
              checked={allowClinicalPending}
              onChange={(e) => setAllowClinicalPending(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              Se houver divergência administrativa de saldo ou lote bloqueado em registro histórico
              já realizado, preservar documentação clínica como pendência de conciliação (sem
              estoque negativo).
            </span>
          </label>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button type="button" variant="secondary" onClick={() => setConsumeModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={!explicitConfirm}>
              Confirmar consumo
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal Retorno Administrativo de Material Não Utilizado */}
      <Modal
        open={returnModalOpen}
        onClose={() => setReturnModalOpen(false)}
        title="Retornar material não utilizado ao estoque"
        subtitle="Materiais abertos ou utilizados nunca retornam automaticamente ao estoque"
        size="sm"
      >
        <form onSubmit={(e) => void handleReturnUnused(e)} className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">Produto *</label>
            <select
              value={productId}
              onChange={(e) => setProductId(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Local destino</label>
              <select
                value={locationId}
                onChange={(e) => setLocationId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Quantidade</label>
              <input
                value={qtyStr}
                onChange={(e) => setQtyStr(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">Justificativa *</label>
            <input
              required
              value={justification}
              onChange={(e) => setJustification(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>
          <label className="flex items-start gap-2 text-xs text-[#172B3A] bg-amber-50 p-2.5 rounded-lg border border-amber-200">
            <input
              type="checkbox"
              checked={retConfirmIntegrity}
              onChange={(e) => setRetConfirmIntegrity(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              Confirmo administrativamente que o material permaneceu lacrado/não utilizado.
            </span>
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setReturnModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={!retConfirmIntegrity}>
              Confirmar devolução
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal Consumo por Ficha Técnica */}
      <Modal
        open={sheetModalOpen}
        onClose={() => setSheetModalOpen(false)}
        title="Confirmar consumo por ficha técnica"
        subtitle="Ajuste quantidades reais, marque não utilizados, adicione extras ou informe itens de clínica parceira"
        size="lg"
      >
        <form onSubmit={(e) => void handleConfirmSheetExecution(e)} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Paciente *</label>
              <select
                value={execPatientId}
                onChange={(e) => setExecPatientId(e.target.value)}
                className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-lg bg-white"
              >
                {snapshot.patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Procedimento *</label>
              <select
                value={execProcedureId}
                onChange={(e) => {
                  setExecProcedureId(e.target.value);
                  populateSheetRowsForProcedure(e.target.value, execLocationId);
                }}
                className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-lg bg-white"
              >
                {snapshot.procedures.map((pr) => (
                  <option key={pr.id} value={pr.id}>
                    {pr.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Local do estoque próprio *</label>
              <select
                value={execLocationId}
                onChange={(e) => {
                  setExecLocationId(e.target.value);
                  populateSheetRowsForProcedure(execProcedureId, e.target.value);
                }}
                className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-lg bg-white"
              >
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs font-semibold text-[#172B3A]">
                Materiais previstos e adicionais ({execRows.length})
              </span>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() =>
                  setExecRows((prev) => [
                    ...prev,
                    {
                      key: `extra-${Date.now()}`,
                      productId: products[0]?.id ?? '',
                      lotId: '',
                      ownership: 'clinica',
                      description: products[0]?.name ?? 'Material adicional',
                      estimatedQty: 0,
                      actualQtyStr: '1',
                      isUnused: false,
                      isAdditional: true,
                      partnerLabel: '',
                    },
                  ])
                }
              >
                <Plus className="w-3 h-3" />
                Adicionar extra
              </Button>
            </div>
            <div className="divide-y divide-slate-100 max-h-60 overflow-y-auto">
              {execRows.length === 0 ? (
                <p className="p-3 text-xs text-[#64748B]">
                  Ficha técnica sem materiais vinculados. Use "Adicionar extra" para registrar itens
                  utilizados.
                </p>
              ) : (
                execRows.map((row, idx) => (
                  <div key={row.key} className="p-2.5 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center text-xs">
                    <div className="sm:col-span-4">
                      <select
                        value={row.productId}
                        onChange={(e) => {
                          const prod = productMap.get(e.target.value);
                          setExecRows((prev) =>
                            prev.map((r, i) =>
                              i === idx
                                ? {
                                    ...r,
                                    productId: e.target.value,
                                    description: prod?.name ?? r.description,
                                    lotId: '',
                                  }
                                : r
                            )
                          );
                        }}
                        className="w-full px-2 py-1.5 border border-slate-200 rounded bg-white"
                      >
                        <option value="">Sem vínculo ({row.description})</option>
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <select
                        value={row.ownership}
                        onChange={(e) =>
                          setExecRows((prev) =>
                            prev.map((r, i) =>
                              i === idx ? { ...r, ownership: e.target.value as MaterialOwnershipType } : r
                            )
                          )
                        }
                        className="w-full px-2 py-1.5 border border-slate-200 rounded bg-white"
                      >
                        <option value="clinica">Próprio</option>
                        <option value="terceiros">Parceiro/3º</option>
                        <option value="hospital">Hospital</option>
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <input
                        disabled={row.isUnused}
                        value={row.actualQtyStr}
                        onChange={(e) =>
                          setExecRows((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, actualQtyStr: e.target.value } : r))
                          )
                        }
                        className="w-full px-2 py-1.5 border border-slate-200 rounded"
                        placeholder="Qtd real"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <select
                        disabled={row.isUnused || row.ownership !== 'clinica'}
                        value={row.lotId}
                        onChange={(e) =>
                          setExecRows((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, lotId: e.target.value } : r))
                          )
                        }
                        className="w-full px-2 py-1.5 border border-slate-200 rounded bg-white"
                      >
                        <option value="">Lote...</option>
                        {lots
                          .filter((l) => l.productId === row.productId)
                          .map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.lotNumber} ({l.status})
                            </option>
                          ))}
                      </select>
                    </div>
                    <label className="sm:col-span-2 flex items-center gap-1.5 text-[#64748B]">
                      <input
                        type="checkbox"
                        checked={row.isUnused}
                        onChange={(e) =>
                          setExecRows((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, isUnused: e.target.checked } : r))
                          )
                        }
                      />
                      <span>Não usado</span>
                    </label>
                  </div>
                ))
              )}
            </div>
          </div>

          <label className="flex items-start gap-2 text-xs text-[#172B3A]">
            <input
              type="checkbox"
              checked={execExplicitConfirm}
              onChange={(e) => setExecExplicitConfirm(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              Confirmo as quantidades reais consumidas e autorizo a baixa exclusivamente dos
              materiais próprios selecionados.
            </span>
          </label>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button type="button" variant="secondary" onClick={() => setSheetModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={!execExplicitConfirm}>
              Confirmar execução e consumo
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal Retirada Externa / Maleta */}
      <Modal
        open={withdrawalModalOpen}
        onClose={() => setWithdrawalModalOpen(false)}
        title="Registrar retirada externa (maleta / parceiro)"
        subtitle="Transfere da origem para a maleta; o consumo real será baixado apenas na conciliação"
        size="md"
      >
        <form onSubmit={(e) => void handleCreateWithdrawal(e)} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Estoque de origem *</label>
              <select
                value={wSourceLocId}
                onChange={(e) => setWSourceLocId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Destino externo / maleta *</label>
              <select
                value={wExtLocId}
                onChange={(e) => setWExtLocId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Produto *</label>
              <select
                value={wProductId}
                onChange={(e) => {
                  setWProductId(e.target.value);
                  setWLotId('');
                }}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {products.filter((p) => p.active).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Lote</label>
              <select
                value={wLotId}
                onChange={(e) => setWLotId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="">Sem lote específico</option>
                {lots
                  .filter((l) => l.productId === wProductId && l.status === 'disponivel')
                  .map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.lotNumber}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Quantidade retirada *</label>
              <input
                required
                value={wQtyStr}
                onChange={(e) => setWQtyStr(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Justificativa *</label>
              <input
                required
                value={wJustification}
                onChange={(e) => setWJustification(e.target.value)}
                placeholder="Ex.: Atendimento cirúrgico em clínica parceira"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button type="button" variant="secondary" onClick={() => setWithdrawalModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit">Registrar retirada</Button>
          </div>
        </form>
      </Modal>

      {/* Modal Conciliar Retirada Externa */}
      <Modal
        open={Boolean(reconcileTarget)}
        onClose={() => setReconcileTarget(null)}
        title={`Conciliar retirada externa ${reconcileTarget?.code ?? ''}`}
        subtitle="Informe o consumo efetivo (baixado da maleta) e as sobras devolvidas à origem"
        size="md"
      >
        {reconcileTarget && (
          <form onSubmit={(e) => void handleReconcileWithdrawal(e)} className="space-y-3">
            {reconcileTarget.items.map((it) => {
              const remaining = Math.max(
                0,
                roundQty4(it.withdrawnQty - it.consumedQty - it.returnedQty)
              );
              const val = recInputs[it.id] ?? { consumedStr: '0', returnedStr: '0' };
              return (
                <div key={it.id} className="p-3 rounded-lg border border-slate-200 space-y-2 text-xs">
                  <div className="font-semibold text-[#172B3A]">
                    {productMap.get(it.productId)?.name ?? 'Produto'} — Restante na maleta:{' '}
                    {formatQtyPtBr(remaining)} {it.unit}
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[#64748B] mb-1">Consumido</label>
                      <input
                        value={val.consumedStr}
                        onChange={(e) =>
                          setRecInputs((prev) => ({
                            ...prev,
                            [it.id]: { ...val, consumedStr: e.target.value },
                          }))
                        }
                        className="w-full px-2.5 py-1.5 border border-slate-200 rounded"
                      />
                    </div>
                    <div>
                      <label className="block text-[#64748B] mb-1">Devolvido à origem</label>
                      <input
                        value={val.returnedStr}
                        onChange={(e) =>
                          setRecInputs((prev) => ({
                            ...prev,
                            [it.id]: { ...val, returnedStr: e.target.value },
                          }))
                        }
                        className="w-full px-2.5 py-1.5 border border-slate-200 rounded"
                      />
                    </div>
                  </div>
                </div>
              );
            })}
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <Button type="button" variant="secondary" onClick={() => setReconcileTarget(null)}>
                Cancelar
              </Button>
              <Button type="submit">Confirmar conciliação</Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
