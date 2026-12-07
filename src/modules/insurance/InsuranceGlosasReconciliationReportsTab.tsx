import React, { useState } from 'react';
import { AlertTriangle, Download, Landmark, Scale, Settings2 } from 'lucide-react';
import { Badge } from '@/src/components/ui/Badge';
import { Button } from '@/src/components/ui/Button';
import { InputField, SelectField } from '@/src/components/ui/FormFields';
import { computeInsuranceFinancialDistinction } from '@/src/domain/insurance/insuranceRules';
import {
  insuranceBillingService,
  type InsuranceReportKind,
} from '@/src/services/insuranceBillingService';
import { insuranceService } from '@/src/services/insuranceService';
import type { ClinicDataSnapshot, ReconciliationDivergenceType } from '@/src/types/models';

const fmtBRL = (cents: number) =>
  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export function InsuranceGlosasAndAppealsTab({
  snapshot,
  onChanged,
  onFeedback,
  actorName,
}: {
  snapshot: ClinicDataSnapshot;
  onChanged: () => Promise<void>;
  onFeedback: (msg: string, isError?: boolean) => void;
  actorName: string;
}) {
  const guides = snapshot.insuranceGuides ?? [];
  const operators = snapshot.insuranceOperators ?? [];
  const glosas = snapshot.glosaRecords ?? [];
  const appeals = snapshot.glosaAppeals ?? [];

  const [guideId, setGuideId] = useState(guides[0]?.id ?? '');
  const selectedGuide = guides.find((g) => g.id === (guideId || guides[0]?.id));
  const [approvedReais, setApprovedReais] = useState('0.00');
  const [reason, setReason] = useState('');

  const handleRecordGlosa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedGuide || !selectedGuide.items[0]) {
      return onFeedback('Selecione uma guia com itens válidos.', true);
    }
    const res = await insuranceBillingService.recordGlosa({
      guideId: selectedGuide.id,
      guideItemId: selectedGuide.items[0].id,
      approvedValueCents: Math.round(Number(approvedReais.replace(',', '.')) * 100),
      reasonDescription: reason,
      responsibleName: actorName,
    });
    if (!res.ok) return onFeedback(res.error ?? 'Erro ao registrar glosa.', true);
    setReason('');
    await onChanged();
    onFeedback('Glosa registrada (não transferida automaticamente ao paciente).');
  };

  const handleCreateAppeal = async (glosaId: string) => {
    const g = glosas.find((x) => x.id === glosaId);
    if (!g) return;
    const res = await insuranceBillingService.createGlosaAppeal({
      glosaId: g.id,
      contestedValueCents: g.glosaValueCents,
      documentationSummary: 'Recurso administrativo com comprovação de execução e autorização.',
      responsibleName: actorName,
    });
    if (!res.ok) return onFeedback(res.error ?? 'Erro ao criar recurso.', true);
    await onChanged();
    onFeedback('Recurso criado preservando valores originais da glosa.');
  };

  const handleResolveAppealPartial = async (appealId: string) => {
    const a = appeals.find((x) => x.id === appealId);
    if (!a) return;
    const halfRecovered = Math.round(a.contestedValueCents * 0.75);
    const res = await insuranceBillingService.updateGlosaAppealOutcome({
      appealId: a.id,
      status: 'aceito_parcialmente',
      recoveredValueCents: halfRecovered,
      operatorDecisionNotes: 'Aceite parcial registrado manualmente (75% recuperado).',
      responsibleName: actorName,
    });
    if (!res.ok) return onFeedback(res.error ?? 'Erro ao registrar resultado.', true);
    await onChanged();
    onFeedback(`Resultado registrado: ${fmtBRL(halfRecovered)} recuperados.`);
  };

  return (
    <div className="space-y-6">
      <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-[#64748B]">
        Glosas nunca são transferidas automaticamente para cobrança do paciente e não devem ser
        usadas como medida automática de qualidade clínica.
      </div>

      <form
        onSubmit={handleRecordGlosa}
        className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 md:grid-cols-3 gap-3"
      >
        <div className="md:col-span-3 flex items-center gap-2 text-sm font-semibold text-[#172B3A]">
          <AlertTriangle className="w-4 h-4 text-amber-600" />
          Registrar Glosa (Parcial ou Integral)
        </div>
        <SelectField
          label="Guia"
          value={guideId || guides[0]?.id || ''}
          onChange={(e) => setGuideId(e.target.value)}
          options={guides.map((g) => ({
            value: g.id,
            label: `${g.guideNumber} — ${fmtBRL(g.totalOperatorShareCents)}`,
          }))}
        />
        <InputField
          label="Valor aprovado pela operadora (R$)"
          value={approvedReais}
          onChange={(e) => setApprovedReais(e.target.value)}
          required
        />
        <InputField
          label="Motivo informado pela operadora"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          required
          placeholder="Ex.: Divergência documental (não oficial)"
        />
        <div className="md:col-span-3">
          <Button type="submit" size="sm">Registrar glosa</Button>
        </div>
      </form>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <h3 className="text-sm font-semibold text-[#172B3A]">Glosas ({glosas.length})</h3>
          {glosas.map((g) => (
            <div key={g.id} className="border border-slate-200 rounded-lg p-3 text-xs space-y-1.5">
              <div className="flex justify-between items-center">
                <span className="font-semibold text-[#172B3A]">
                  {operators.find((o) => o.id === g.operatorId)?.tradeName} · Glosa:{' '}
                  {fmtBRL(g.glosaValueCents)}
                </span>
                <Badge variant={g.status === 'glosa_definitiva' ? 'danger' : 'warning'}>
                  {g.status}
                </Badge>
              </div>
              <div className="text-[#64748B]">
                Apresentado: {fmtBRL(g.presentedValueCents)} · Aprovado:{' '}
                {fmtBRL(g.approvedValueCents)} · Recuperado: {fmtBRL(g.recoveredValueCents)} ·
                Definitiva: {fmtBRL(g.definitiveGlosaCents)}
              </div>
              <div className="text-[#64748B]">
                Motivo: {g.reasonDescription} · Prazo recurso: {g.appealDeadlineDate ?? '—'}
              </div>
              {g.status === 'aberta' && (
                <Button size="sm" variant="secondary" onClick={() => handleCreateAppeal(g.id)}>
                  Abrir recurso de glosa
                </Button>
              )}
            </div>
          ))}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <h3 className="text-sm font-semibold text-[#172B3A]">Recursos ({appeals.length})</h3>
          {appeals.map((a) => (
            <div key={a.id} className="border border-slate-200 rounded-lg p-3 text-xs space-y-1.5">
              <div className="flex justify-between items-center">
                <span className="font-semibold text-[#172B3A]">
                  Contestado: {fmtBRL(a.contestedValueCents)} · Recuperado:{' '}
                  {fmtBRL(a.recoveredValueCents)}
                </span>
                <Badge variant={a.status.startsWith('aceito') ? 'success' : 'info'}>
                  {a.status}
                </Badge>
              </div>
              <div className="text-[#64748B]">{a.documentationSummary}</div>
              {(a.status === 'rascunho' || a.status === 'envio_informado' || a.status === 'aguardando_resposta') && (
                <Button size="sm" variant="secondary" onClick={() => handleResolveAppealPartial(a.id)}>
                  Registrar retorno parcial (75%)
                </Button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function InsuranceReconciliationTab({
  snapshot,
  onChanged,
  onFeedback,
  actorName,
}: {
  snapshot: ClinicDataSnapshot;
  onChanged: () => Promise<void>;
  onFeedback: (msg: string, isError?: boolean) => void;
  actorName: string;
}) {
  const operators = snapshot.insuranceOperators ?? [];
  const batches = snapshot.billingBatches ?? [];
  const guides = snapshot.insuranceGuides ?? [];
  const reconciliations = snapshot.insuranceReconciliations ?? [];
  const accounts = (snapshot.financialAccounts ?? []).filter((a) => a.active);
  const operatorReceivables = (snapshot.receivableTitles ?? []).filter(
    (t) =>
      t.status !== 'cancelada' &&
      !t.canceledAt &&
      (t.origin === 'convenio_guia' || t.origin === 'convenio_lote')
  );

  const [opId, setOpId] = useState(operators[0]?.id ?? '');
  const activeOpId = opId || operators[0]?.id || '';
  const filteredTitles = operatorReceivables.filter(
    (t) => !activeOpId || t.insuranceOperatorId === activeOpId
  );
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? '');
  const [receivableTitleId, setReceivableTitleId] = useState('');
  const [approvedReais, setApprovedReais] = useState('1000.00');
  const [depositedReais, setDepositedReais] = useState('900.00');
  const [retentionReais, setRetentionReais] = useState('100.00');
  const [reversalReais, setReversalReais] = useState('0.00');
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [retentionNote, setRetentionNote] = useState('Retenção tributária/contratual documentada');
  const [divergenceType, setDivergenceType] = useState<ReconciliationDivergenceType>('retencao_tributaria');

  const handleCreateTitleFromBatch = async (batchId: string) => {
    const res = await insuranceBillingService.generateReceivableForGuideOrBatch({
      targetKind: 'lote',
      targetId: batchId,
      confirmed: true,
    });
    if (!res.ok) return onFeedback(res.error ?? 'Erro ao gerar título.', true);
    await onChanged();
    onFeedback('Título a receber gerado no Financeiro (com proteção anti-duplicidade).');
  };

  const handleGenerateCopay = async (guideId: string) => {
    const res = await insuranceBillingService.generatePatientCopaymentReceivable({
      guideId,
      contractualBasis: 'Cláusula contratual de coparticipação confirmada no cadastro do plano.',
      confirmed: true,
    });
    if (!res.ok) return onFeedback(res.error ?? 'Erro ao gerar coparticipação.', true);
    await onChanged();
    onFeedback('Título de coparticipação do paciente gerado separadamente da parcela da operadora.');
  };

  const handleRecordRecon = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetOpId = opId || operators[0]?.id;
    if (!targetOpId) return onFeedback('Selecione a operadora.', true);
    const approvedCents = Math.round(Number(approvedReais.replace(',', '.')) * 100);
    const depositedCents = Math.round(Number(depositedReais.replace(',', '.')) * 100);
    const retentionCents = Math.round(Number(retentionReais.replace(',', '.')) * 100);
    const reversalCents = Math.round(Number(reversalReais.replace(',', '.')) * 100);
    const targetTitle = filteredTitles.find((t) => t.id === receivableTitleId);
    const res = await insuranceBillingService.recordReconciliation({
      operatorId: targetOpId,
      targetKind: targetTitle?.origin === 'convenio_guia' ? 'guia' : 'lote',
      batchId: targetTitle?.billingBatchId,
      guideId: targetTitle?.insuranceGuideId,
      receivableTitleId: targetTitle?.id,
      financialAccountId: accountId || accounts[0]?.id || undefined,
      idempotencyKey: idempotencyKey.trim() || undefined,
      expectedValueCents: approvedCents,
      approvedValueCents: approvedCents,
      depositedValueCents: depositedCents,
      retentionCents,
      reversalCents: reversalCents > 0 ? reversalCents : undefined,
      divergenceType,
      retentionJustification: retentionCents > 0 ? retentionNote : undefined,
      notes: reversalCents > 0 ? retentionNote : undefined,
      responsibleName: actorName,
    });
    if (!res.ok) return onFeedback(res.error ?? 'Erro ao conciliar.', true);
    setIdempotencyKey('');
    setReversalReais('0.00');
    await onChanged();
    onFeedback(
      `Conciliação registrada (saldo pendente: ${fmtBRL(res.data?.outstandingBalanceCents ?? 0)}; caixa atualizado somente pelo valor depositado).`
    );
  };

  const guidesWithCopay = guides.filter(
    (g) =>
      g.status !== 'cancelada' &&
      g.status !== 'rascunho' &&
      g.totalPatientCopaymentCents > 0 &&
      !g.patientCopaymentReceivableId
  );

  const financialDistinction = computeInsuranceFinancialDistinction({
    guides,
    glosas: snapshot.glosaRecords ?? [],
    reconciliations,
    procedureExecutions: snapshot.procedureExecutions ?? [],
    procedures: snapshot.procedures ?? [],
    receivableTitles: snapshot.receivableTitles ?? [],
    receiptRecords: snapshot.receiptRecords ?? [],
    feeCalculationRecords: snapshot.feeCalculationRecords ?? [],
    commissionEntries: snapshot.commissionEntries ?? [],
    serviceLocations: snapshot.serviceLocations ?? [],
  });

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[#172B3A]">
            Separação Financeira de Convênios (Produção × Faturamento × Aprovado × Recebido × Honorários)
          </span>
          <span className="text-[11px] text-[#64748B]">
            {financialDistinction.manualModeDisclaimer}
          </span>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-2.5 text-xs">
          <div className="border border-slate-200 rounded-lg p-2.5">
            <div className="text-[11px] text-[#64748B]">Produção clínica</div>
            <div className="font-semibold text-[#172B3A] tabular-nums mt-0.5">
              {fmtBRL(financialDistinction.clinicalProductionCents)}
            </div>
          </div>
          <div className="border border-slate-200 rounded-lg p-2.5">
            <div className="text-[11px] text-[#64748B]">Faturado total</div>
            <div className="font-semibold text-[#172B3A] tabular-nums mt-0.5">
              {fmtBRL(financialDistinction.billedTotalCents)}
            </div>
            <div className="text-[10px] text-[#64748B] tabular-nums">
              Copart.: {fmtBRL(financialDistinction.billedPatientCopaymentCents)}
            </div>
          </div>
          <div className="border border-slate-200 rounded-lg p-2.5">
            <div className="text-[11px] text-[#64748B]">Aprovado + recup.</div>
            <div className="font-semibold text-[#24677D] tabular-nums mt-0.5">
              {fmtBRL(financialDistinction.approvedOperatorCents)}
            </div>
          </div>
          <div className="border border-slate-200 rounded-lg p-2.5">
            <div className="text-[11px] text-[#64748B]">Recebido (caixa)</div>
            <div className="font-semibold text-emerald-700 tabular-nums mt-0.5">
              {fmtBRL(financialDistinction.totalReceivedCents)}
            </div>
            <div className="text-[10px] text-[#64748B] tabular-nums">
              Retenções: {fmtBRL(financialDistinction.withholdingCents)}
            </div>
          </div>
          <div className="border border-slate-200 rounded-lg p-2.5">
            <div className="text-[11px] text-[#64748B]">Saldo em aberto</div>
            <div className="font-semibold text-amber-800 tabular-nums mt-0.5">
              {fmtBRL(financialDistinction.totalOutstandingCents)}
            </div>
          </div>
          <div className="border border-slate-200 rounded-lg p-2.5">
            <div className="text-[11px] text-[#64748B]">Clínica parceira</div>
            <div className="font-semibold text-[#172B3A] tabular-nums mt-0.5">
              {fmtBRL(financialDistinction.partnerClinicRevenueCents)}
            </div>
          </div>
          <div className="border border-slate-200 rounded-lg p-2.5">
            <div className="text-[11px] text-[#64748B]">Remun. profissional</div>
            <div className="font-semibold text-[#172B3A] tabular-nums mt-0.5">
              {fmtBRL(financialDistinction.professionalRemunerationCents)}
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <form
          onSubmit={handleRecordRecon}
          className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-[#172B3A]">
            <Scale className="w-4 h-4 text-[#24677D]" />
            Registrar Conciliação de Repasse (sem tratar retenção como glosa ou caixa)
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            <SelectField
              label="Operadora"
              value={activeOpId}
              onChange={(e) => {
                setOpId(e.target.value);
                setReceivableTitleId('');
              }}
              options={operators.map((o) => ({ value: o.id, label: o.tradeName }))}
            />
            <SelectField
              label="Conta financeira (obrigatória para depósito/estorno)"
              value={accountId || accounts[0]?.id || ''}
              onChange={(e) => setAccountId(e.target.value)}
              options={accounts.map((a) => ({ value: a.id, label: a.name }))}
            />
          </div>
          <SelectField
            label="Título a receber da operadora (opcional)"
            value={receivableTitleId}
            onChange={(e) => setReceivableTitleId(e.target.value)}
            options={[
              { value: '', label: 'Sem vínculo com título específico (conciliação avulsa)' },
              ...filteredTitles.map((t) => ({
                value: t.id,
                label: `${t.description} — ${fmtBRL(t.netAmountCents)} (${t.status})`,
              })),
            ]}
          />
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            <InputField label="Aprovado (R$)" value={approvedReais} onChange={(e) => setApprovedReais(e.target.value)} required />
            <InputField label="Depositado (R$)" value={depositedReais} onChange={(e) => setDepositedReais(e.target.value)} required />
            <InputField label="Retenção (R$)" value={retentionReais} onChange={(e) => setRetentionReais(e.target.value)} />
            <InputField label="Estorno (R$)" value={reversalReais} onChange={(e) => setReversalReais(e.target.value)} />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            <SelectField
              label="Classificação"
              value={divergenceType}
              onChange={(e) => setDivergenceType(e.target.value as ReconciliationDivergenceType)}
              options={[
                { value: 'pagamento_integral', label: 'Pagamento integral' },
                { value: 'pagamento_parcial', label: 'Pagamento parcial' },
                { value: 'retencao_tributaria', label: 'Retenção documentada' },
                { value: 'desconto_contratual', label: 'Desconto contratual' },
                { value: 'glosa', label: 'Glosa' },
                { value: 'valor_excedente', label: 'Valor excedente' },
                { value: 'valor_nao_identificado', label: 'Valor não identificado' },
                { value: 'estorno', label: 'Estorno' },
              ]}
            />
            <InputField
              label="Chave de idempotência (opcional)"
              value={idempotencyKey}
              onChange={(e) => setIdempotencyKey(e.target.value)}
              placeholder="Ex.: REC-BANCO-2026-08-001"
            />
          </div>
          <InputField label="Justificativa da retenção / observação" value={retentionNote} onChange={(e) => setRetentionNote(e.target.value)} />
          <Button type="submit" size="sm" className="w-full">
            Registrar conciliação
          </Button>
        </form>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#172B3A]">
            <Landmark className="w-4 h-4 text-[#24677D]" />
            Integração com Contas a Receber (Anti-duplicidade)
          </div>
          <div className="space-y-2 text-xs">
            {batches.map((b) => (
              <div key={b.id} className="flex items-center justify-between border border-slate-200 rounded-lg p-2.5">
                <div>
                  <div className="font-medium text-[#172B3A]">{b.batchCode}</div>
                  <div className="text-[#64748B]">
                    Apresentado: {fmtBRL(b.totalPresentedCents)} · Aprovado:{' '}
                    {fmtBRL(b.totalApprovedCents)}
                  </div>
                </div>
                {b.receivableTitleId ? (
                  <Badge variant="success">Título gerado</Badge>
                ) : (
                  <Button size="sm" variant="secondary" onClick={() => handleCreateTitleFromBatch(b.id)}>
                    Gerar título
                  </Button>
                )}
              </div>
            ))}
            {guidesWithCopay.map((g) => (
              <div key={g.id} className="flex items-center justify-between border border-slate-200 rounded-lg p-2.5 bg-slate-50">
                <div>
                  <div className="font-medium text-[#172B3A]">
                    Coparticipação · {g.guideNumber}
                  </div>
                  <div className="text-[#64748B]">
                    Parcela paciente: {fmtBRL(g.totalPatientCopaymentCents)}
                  </div>
                </div>
                <Button size="sm" variant="secondary" onClick={() => handleGenerateCopay(g.id)}>
                  Gerar coparticipação
                </Button>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
        <h3 className="text-sm font-semibold text-[#172B3A]">
          Histórico de Conciliações ({reconciliations.length})
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-[#64748B]">
                <th className="py-2 pr-2">Data</th>
                <th className="py-2 px-2">Operadora</th>
                <th className="py-2 px-2">Tipo</th>
                <th className="py-2 px-2 text-right">Aprovado</th>
                <th className="py-2 px-2 text-right">Depositado</th>
                <th className="py-2 px-2 text-right">Retenção</th>
                <th className="py-2 px-2 text-right">Glosa</th>
                <th className="py-2 pl-2 text-right">Saldo Pendente</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {reconciliations.map((r) => (
                <tr key={r.id}>
                  <td className="py-2 pr-2 tabular-nums">{r.reconciliationDate}</td>
                  <td className="py-2 px-2">{operators.find((o) => o.id === r.operatorId)?.tradeName ?? '—'}</td>
                  <td className="py-2 px-2">{r.divergenceType}</td>
                  <td className="py-2 px-2 text-right tabular-nums">{fmtBRL(r.approvedValueCents)}</td>
                  <td className="py-2 px-2 text-right tabular-nums">{fmtBRL(r.depositedValueCents)}</td>
                  <td className="py-2 px-2 text-right tabular-nums text-[#24677D]">{fmtBRL(r.retentionCents)}</td>
                  <td className="py-2 px-2 text-right tabular-nums text-red-700">{fmtBRL(r.glosaCents)}</td>
                  <td className="py-2 pl-2 text-right tabular-nums font-semibold">{fmtBRL(r.outstandingBalanceCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

const REPORT_CATALOG: Array<{ kind: InsuranceReportKind; label: string; desc: string }> = [
  { kind: 'operadoras', label: 'Operadoras', desc: 'Cadastro comercial, categorias e prazos contratuais.' },
  { kind: 'planos', label: 'Planos', desc: 'Planos por operadora, coparticipação e exigência de senha.' },
  { kind: 'beneficiarios', label: 'Beneficiários', desc: 'Vínculos ativos, carteirinhas e dependências.' },
  { kind: 'autorizacoes', label: 'Autorizações', desc: 'Solicitações, senhas, validades e quantidades.' },
  { kind: 'guias', label: 'Guias', desc: 'Guias médicas e odontológicas com separação operadora/paciente.' },
  { kind: 'lotes', label: 'Lotes', desc: 'Lotes montados, protocolos manuais e retornos.' },
  { kind: 'faturamento', label: 'Faturamento', desc: 'Indicadores consolidados e taxas matemáticas.' },
  { kind: 'glosas', label: 'Glosas', desc: 'Glosas parciais/integrais, recuperações e definitivas.' },
  { kind: 'recursos', label: 'Recursos', desc: 'Contestações enviadas, protocolos e resultados.' },
  { kind: 'recebimentos', label: 'Recebimentos', desc: 'Depósitos, retenções e saldos pendentes.' },
  { kind: 'conciliacao', label: 'Conciliação', desc: 'Classificação detalhada de divergências financeiras.' },
  { kind: 'rentabilidade', label: 'Rentabilidade', desc: 'Margem estimada por operadora (com aviso de estimativa).' },
  { kind: 'tabelas_contratuais', label: 'Tabelas contratuais', desc: 'Preços negociados versionados por vigência.' },
  { kind: 'prazos', label: 'Prazos', desc: 'Prazos contratuais de pagamento e apresentação.' },
];

export function InsuranceReportsTab({
  snapshot,
  onFeedback,
}: {
  snapshot: ClinicDataSnapshot;
  onFeedback: (msg: string, isError?: boolean) => void;
}) {
  const handleDownload = (kind: InsuranceReportKind) => {
    const out = insuranceBillingService.exportInsuranceReportCsv(snapshot, kind);
    const blob = new Blob([out.csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = out.filename;
    link.click();
    URL.revokeObjectURL(url);
    onFeedback(`Relatório "${out.filename}" exportado (${out.rowCount} linha(s), protegido contra fórmulas CSV).`);
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
      <div>
        <h3 className="text-sm font-semibold text-[#172B3A]">
          Central de Relatórios de Convênios (14 Exportações CSV Seguras)
        </h3>
        <p className="text-xs text-[#64748B] mt-0.5">
          Todos os arquivos CSV aplicam neutralização contra injeção de fórmulas e refletem dados
          demonstrativos da organização ativa.
        </p>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
        {REPORT_CATALOG.map((item) => (
          <div
            key={item.kind}
            className="border border-slate-200 rounded-lg p-3 flex flex-col justify-between gap-2"
          >
            <div>
              <div className="text-xs font-semibold text-[#172B3A]">{item.label}</div>
              <div className="text-[11px] text-[#64748B] mt-0.5">{item.desc}</div>
            </div>
            <Button size="sm" variant="secondary" onClick={() => handleDownload(item.kind)}>
              <Download className="w-3.5 h-3.5 mr-1" /> Exportar CSV
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}

export function InsuranceSettingsTab({
  snapshot,
  onChanged,
  onFeedback,
}: {
  snapshot: ClinicDataSnapshot;
  onChanged: () => Promise<void>;
  onFeedback: (msg: string, isError?: boolean) => void;
}) {
  const settings = snapshot.insuranceSettings;
  const [eligDays, setEligDays] = useState(String(settings?.defaultEligibilityAlertDays ?? 7));
  const [authDays, setAuthDays] = useState(String(settings?.defaultAuthorizationAlertDays ?? 5));
  const [appealDays, setAppealDays] = useState(String(settings?.defaultAppealAlertDays ?? 10));

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await insuranceService.updateInsuranceSettings({
      defaultEligibilityAlertDays: Math.max(1, Number(eligDays) || 7),
      defaultAuthorizationAlertDays: Math.max(1, Number(authDays) || 5),
      defaultAppealAlertDays: Math.max(1, Number(appealDays) || 10),
    });
    if (!res.ok) return onFeedback(res.error ?? 'Erro ao salvar configurações.', true);
    await onChanged();
    onFeedback('Configurações de alertas de convênios atualizadas.');
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-[#172B3A]">
          <Settings2 className="w-4 h-4 text-[#24677D]" />
          Governança Regulatória TISS/TUSS (Preparação Estrutural)
        </div>
        <div className="text-xs text-[#64748B] space-y-1">
          <div>
            Referência oficial ANS:{' '}
            <span className="font-mono text-[#172B3A] break-all">
              {settings?.tissReferenceUrl ?? 'https://www.gov.br/ans/pt-br/assuntos/prestadores/padrao-para-troca-de-informacao-de-saude-suplementar-2013-tiss/'}
            </span>
          </div>
          <div>
            Conformidade oficial TISS/ANS declarada:{' '}
            <strong className="text-amber-800">NÃO (ambiente demonstrativo)</strong> · Transmissão
            XML oficial: <strong className="text-amber-800">Desabilitada</strong>
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-1">
          {(settings?.tissComponentVersions ?? []).map((comp) => (
            <div key={comp.component} className="border border-slate-200 rounded-lg p-3 text-xs">
              <div className="flex justify-between items-center gap-2">
                <span className="font-semibold text-[#172B3A]">{comp.label}</span>
                <Badge variant={comp.officialVerified ? 'success' : 'warning'}>
                  {comp.officialVerified ? 'Oficial' : 'Preparação'}
                </Badge>
              </div>
              <div className="text-[#24677D] font-medium mt-1">{comp.versionLabel}</div>
              <div className="text-[11px] text-[#64748B] mt-0.5">{comp.notes}</div>
            </div>
          ))}
        </div>
      </div>

      <form
        onSubmit={handleSave}
        className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 md:grid-cols-3 gap-3"
      >
        <InputField label="Alerta elegibilidade (dias)" type="number" min={1} value={eligDays} onChange={(e) => setEligDays(e.target.value)} />
        <InputField label="Alerta vencimento autorização (dias)" type="number" min={1} value={authDays} onChange={(e) => setAuthDays(e.target.value)} />
        <InputField label="Alerta prazo recurso de glosa (dias)" type="number" min={1} value={appealDays} onChange={(e) => setAppealDays(e.target.value)} />
        <div className="md:col-span-3">
          <Button type="submit" size="sm">Salvar parâmetros de alerta</Button>
        </div>
      </form>
    </div>
  );
}
