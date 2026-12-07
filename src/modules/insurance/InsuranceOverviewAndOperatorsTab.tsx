import React, { useMemo, useState } from 'react';
import { Building2, FileSpreadsheet, FileText, Plus, ShieldAlert, Upload } from 'lucide-react';
import { Badge } from '@/src/components/ui/Badge';
import { Button } from '@/src/components/ui/Button';
import { InputField, SelectField } from '@/src/components/ui/FormFields';
import {
  computeInsuranceDashboardMetrics,
  computeOperatorProfitabilityRows,
  parseContractualTableCsvPreview,
} from '@/src/domain/insurance/insuranceRules';
import { getTodayIsoDate } from '@/src/lib/date';
import { DEFAULT_LOCALE_CONFIG } from '@/src/lib/locale';
import { insuranceService } from '@/src/services/insuranceService';
import type { ClinicDataSnapshot, InsuranceOperatorCategory } from '@/src/types/models';

const fmtBRL = (cents: number) =>
  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export function InsuranceOverviewTab({ snapshot }: { snapshot: ClinicDataSnapshot }) {
  const todayIso = getTodayIsoDate(DEFAULT_LOCALE_CONFIG.defaultTimezone);

  const metrics = useMemo(
    () =>
      computeInsuranceDashboardMetrics({
        todayIso,
        alertDays: snapshot.insuranceSettings?.defaultAuthorizationAlertDays ?? 7,
        operators: snapshot.insuranceOperators ?? [],
        patientInsurances: snapshot.patientInsurances ?? [],
        authorizations: snapshot.authorizationRequests ?? [],
        guides: snapshot.insuranceGuides ?? [],
        batches: snapshot.billingBatches ?? [],
        glosas: snapshot.glosaRecords ?? [],
        appeals: snapshot.glosaAppeals ?? [],
        reconciliations: snapshot.insuranceReconciliations ?? [],
        receivableTitles: snapshot.receivableTitles,
      }),
    [snapshot, todayIso]
  );

  const profitability = useMemo(
    () =>
      computeOperatorProfitabilityRows({
        operators: snapshot.insuranceOperators ?? [],
        guides: snapshot.insuranceGuides ?? [],
        batches: snapshot.billingBatches ?? [],
        glosas: snapshot.glosaRecords ?? [],
        reconciliations: snapshot.insuranceReconciliations ?? [],
        pricingSnapshots: snapshot.pricingSnapshots ?? [],
        feeCalculationRecords: snapshot.feeCalculationRecords ?? [],
      }),
    [snapshot]
  );

  const cards = [
    { label: 'Operadoras ativas', value: String(metrics.activeOperatorsCount) },
    { label: 'Beneficiários ativos', value: String(metrics.activeBeneficiariesCount) },
    { label: 'Autorizações pendentes', value: String(metrics.pendingAuthorizationsCount) },
    { label: 'Autoriz. vencendo', value: String(metrics.expiringAuthorizationsCount) },
    { label: 'Guias prontas p/ faturar', value: String(metrics.readyToBillGuidesCount) },
    { label: 'Faturado (Operadoras)', value: fmtBRL(metrics.totalBilledCents) },
    { label: 'Aprovado', value: fmtBRL(metrics.totalApprovedCents) },
    { label: 'Recebido líquido', value: fmtBRL(metrics.totalReceivedCents) },
    { label: 'Glosado total', value: fmtBRL(metrics.totalGlosaCents) },
    { label: 'Saldo pendente', value: fmtBRL(metrics.totalPendingCents) },
    { label: 'Recuperado em recursos', value: fmtBRL(metrics.totalRecoveredCents) },
    {
      label: 'Prazo médio pagamento',
      value:
        metrics.averagePaymentTermDays !== null
          ? `${metrics.averagePaymentTermDays} dias`
          : 'Indisponível',
    },
  ];

  const mathIndicators = [
    { title: 'Taxa de glosa por valor', ind: metrics.glosaRateByValue },
    { title: 'Taxa de glosa por guia', ind: metrics.glosaRateByGuide },
    { title: 'Taxa de recuperação', ind: metrics.recoveryRate },
    { title: 'Taxa de recebimento', ind: metrics.receiptRate },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
        {cards.map((card) => (
          <div
            key={card.label}
            className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-xs"
          >
            <div className="text-[11px] font-medium text-[#64748B]">{card.label}</div>
            <div className="text-lg font-semibold text-[#172B3A] mt-1 tabular-nums">
              {card.value}
            </div>
          </div>
        ))}
      </div>

      {/* Indicadores Matemáticos Auditáveis */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[#172B3A]">
            Indicadores Matemáticos de Saúde Suplementar
          </h3>
          <span className="text-[11px] text-[#64748B]">
            Denominador zero exibido como indisponível (sem divisão artificial)
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          {mathIndicators.map(({ title, ind }) => (
            <div
              key={title}
              className="border border-slate-200 rounded-lg p-3 bg-[#F4F7FA]/60 space-y-1"
            >
              <div className="text-xs font-medium text-[#172B3A]">{title}</div>
              <div className="text-xl font-bold text-[#142D40] tabular-nums">
                {ind.available ? `${ind.ratePercent}%` : 'Indisponível'}
              </div>
              <div className="text-[11px] text-[#64748B] leading-snug">{ind.formulaLabel}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Rentabilidade por Operadora */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div>
          <h3 className="text-sm font-semibold text-[#172B3A]">
            Rentabilidade Gerencial por Operadora
          </h3>
          <p className="text-xs text-[#64748B] mt-0.5">
            Custos diretos são estimados via fichas/snapshots de precificação (não apresentados como
            custos efetivamente apurados). Indicadores estritamente gerenciais — nunca indicam nem
            contraindicam tratamentos clínicos.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-[#64748B]">
                <th className="py-2 pr-3 font-medium">Operadora</th>
                <th className="py-2 px-2 font-medium text-right">Guias</th>
                <th className="py-2 px-2 font-medium text-right">Receita Própria</th>
                <th className="py-2 px-2 font-medium text-right">Recebido</th>
                <th className="py-2 px-2 font-medium text-right">Custo Estimado</th>
                <th className="py-2 px-2 font-medium text-right">Impacto Glosas</th>
                <th className="py-2 pl-2 font-medium text-right">Margem Estimada</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {profitability.map((row) => (
                <tr key={row.operatorId} className="hover:bg-slate-50/70">
                  <td className="py-2.5 pr-3 font-medium text-[#172B3A]">{row.operatorName}</td>
                  <td className="py-2.5 px-2 text-right tabular-nums">{row.guidesCount}</td>
                  <td className="py-2.5 px-2 text-right tabular-nums">
                    {fmtBRL(row.recognizedOwnRevenueCents)}
                  </td>
                  <td className="py-2.5 px-2 text-right tabular-nums">
                    {fmtBRL(row.receivedCents)}
                  </td>
                  <td className="py-2.5 px-2 text-right tabular-nums text-[#64748B]">
                    {fmtBRL(row.estimatedDirectCostCents)} (est.)
                  </td>
                  <td className="py-2.5 px-2 text-right tabular-nums text-red-700">
                    {fmtBRL(row.glosaImpactCents)}
                  </td>
                  <td className="py-2.5 pl-2 text-right tabular-nums font-semibold text-[#142D40]">
                    {fmtBRL(row.contributionMarginEstimatedCents)}
                  </td>
                </tr>
              ))}
              {profitability.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-[#64748B]">
                    Nenhuma operadora cadastrada para cálculo de rentabilidade.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function InsuranceOperatorsAndPlansTab({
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
  const todayIso = getTodayIsoDate(DEFAULT_LOCALE_CONFIG.defaultTimezone);
  const operators = snapshot.insuranceOperators ?? [];
  const plans = snapshot.insurancePlans ?? [];
  const contracts = snapshot.insuranceProviderContracts ?? [];

  const [opName, setOpName] = useState('');
  const [opLegal, setOpLegal] = useState('');
  const [opAns, setOpAns] = useState('');
  const [opCat, setOpCat] = useState<InsuranceOperatorCategory>('mista');
  const [opTerm, setOpTerm] = useState('30');
  const [opSubDeadline, setOpSubDeadline] = useState('60');

  const [planOpId, setPlanOpId] = useState(operators[0]?.id ?? '');
  const [planName, setPlanName] = useState('');
  const [planReqAuth, setPlanReqAuth] = useState('sim');
  const [planCopay, setPlanCopay] = useState('nao');
  const [planCopayPct, setPlanCopayPct] = useState('20');

  const [ctrOpId, setCtrOpId] = useState(operators[0]?.id ?? '');
  const [ctrHolder, setCtrHolder] = useState<'clinica' | 'profissional_autonomo' | 'organizacao' | 'unidade'>('clinica');
  const [ctrCode, setCtrCode] = useState('');
  const [ctrRules, setCtrRules] = useState('');

  const handleCreateOperator = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await insuranceService.createOperator({
      tradeName: opName,
      legalName: opLegal || `${opName} (Fictícia)`,
      ansRegistrationNumber: opAns,
      category: opCat,
      paymentTermDays: Number(opTerm) || 30,
      submissionDeadlineDays: Number(opSubDeadline) || 60,
    });
    if (!res.ok) return onFeedback(res.error ?? 'Erro ao cadastrar operadora.', true);
    setOpName('');
    setOpLegal('');
    setOpAns('');
    await onChanged();
    onFeedback(`Operadora "${res.data?.tradeName}" cadastrada (registro ANS informado não verificado).`);
  };

  const handleCreatePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetOpId = planOpId || operators[0]?.id;
    if (!targetOpId) return onFeedback('Cadastre uma operadora antes de criar um plano.', true);
    const hasCopay = planCopay === 'sim';
    const res = await insuranceService.createPlan({
      operatorId: targetOpId,
      name: planName,
      category: operators.find((o) => o.id === targetOpId)?.category ?? 'mista',
      requiresAuthorization: planReqAuth === 'sim',
      hasCopayment: hasCopay,
      defaultCopaymentPercentBp: hasCopay ? Math.round((Number(planCopayPct) || 0) * 100) : undefined,
      effectiveFrom: todayIso,
    });
    if (!res.ok) return onFeedback(res.error ?? 'Erro ao cadastrar plano.', true);
    setPlanName('');
    await onChanged();
    onFeedback(`Plano "${res.data?.name}" cadastrado.`);
  };

  const handleCreateContract = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetOpId = ctrOpId || operators[0]?.id;
    if (!targetOpId) return onFeedback('Selecione uma operadora.', true);
    const res = await insuranceService.createProviderContract({
      operatorId: targetOpId,
      holderKind: ctrHolder,
      providerCodeAtOperator: ctrCode,
      commercialRules: ctrRules,
      effectiveFrom: todayIso,
      changedByName: actorName,
    });
    if (!res.ok) return onFeedback(res.error ?? 'Erro ao cadastrar contrato.', true);
    setCtrCode('');
    setCtrRules('');
    await onChanged();
    onFeedback(`Contrato do prestador ${res.data?.providerCodeAtOperator} registrado.`);
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <form
          onSubmit={handleCreateOperator}
          className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-[#172B3A]">
            <Building2 className="w-4 h-4 text-[#24677D]" />
            Nova Operadora (Fictícia)
          </div>
          <InputField label="Nome comercial" value={opName} onChange={(e) => setOpName(e.target.value)} required placeholder="Ex.: Operadora Demo Alfa" />
          <InputField label="Razão social fictícia" value={opLegal} onChange={(e) => setOpLegal(e.target.value)} placeholder="Opcional" />
          <div className="grid grid-cols-2 gap-2">
            <InputField label="Registro ANS (informado)" value={opAns} onChange={(e) => setOpAns(e.target.value)} placeholder="000000-DEMO" />
            <SelectField
              label="Categoria"
              value={opCat}
              onChange={(e) => setOpCat(e.target.value as InsuranceOperatorCategory)}
              options={[
                { value: 'mista', label: 'Mista' },
                { value: 'medica', label: 'Médica' },
                { value: 'odontologica', label: 'Odontológica' },
              ]}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <InputField label="Prazo pagto (dias)" type="number" value={opTerm} onChange={(e) => setOpTerm(e.target.value)} />
            <InputField label="Prazo apres. (dias)" type="number" value={opSubDeadline} onChange={(e) => setOpSubDeadline(e.target.value)} />
          </div>
          <Button type="submit" size="sm" className="w-full">
            <Plus className="w-4 h-4 mr-1" /> Cadastrar operadora
          </Button>
        </form>

        <form
          onSubmit={handleCreatePlan}
          className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-[#172B3A]">
            <FileText className="w-4 h-4 text-[#24677D]" />
            Novo Plano por Operadora
          </div>
          <SelectField
            label="Operadora"
            value={planOpId || operators[0]?.id || ''}
            onChange={(e) => setPlanOpId(e.target.value)}
            options={operators.map((o) => ({ value: o.id, label: o.tradeName }))}
          />
          <InputField label="Nome do plano" value={planName} onChange={(e) => setPlanName(e.target.value)} required placeholder="Ex.: Plano Demo Básico" />
          <div className="grid grid-cols-2 gap-2">
            <SelectField
              label="Exige autorização"
              value={planReqAuth}
              onChange={(e) => setPlanReqAuth(e.target.value)}
              options={[
                { value: 'sim', label: 'Sim' },
                { value: 'nao', label: 'Não' },
              ]}
            />
            <SelectField
              label="Coparticipação"
              value={planCopay}
              onChange={(e) => setPlanCopay(e.target.value)}
              options={[
                { value: 'nao', label: 'Não' },
                { value: 'sim', label: 'Sim' },
              ]}
            />
          </div>
          {planCopay === 'sim' && (
            <InputField label="Coparticipação padrão (%)" type="number" value={planCopayPct} onChange={(e) => setPlanCopayPct(e.target.value)} />
          )}
          <Button type="submit" size="sm" variant="secondary" className="w-full">
            <Plus className="w-4 h-4 mr-1" /> Adicionar plano
          </Button>
        </form>

        <form
          onSubmit={handleCreateContract}
          className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-[#172B3A]">
            <FileSpreadsheet className="w-4 h-4 text-[#24677D]" />
            Novo Contrato de Prestador
          </div>
          <SelectField
            label="Operadora"
            value={ctrOpId || operators[0]?.id || ''}
            onChange={(e) => setCtrOpId(e.target.value)}
            options={operators.map((o) => ({ value: o.id, label: o.tradeName }))}
          />
          <SelectField
            label="Titular do credenciamento"
            value={ctrHolder}
            onChange={(e) => setCtrHolder(e.target.value as typeof ctrHolder)}
            options={[
              { value: 'clinica', label: 'Clínica' },
              { value: 'profissional_autonomo', label: 'Profissional autônomo' },
              { value: 'organizacao', label: 'Organização' },
              { value: 'unidade', label: 'Unidade' },
            ]}
          />
          <InputField label="Código do prestador na operadora" value={ctrCode} onChange={(e) => setCtrCode(e.target.value)} required placeholder="PREST-DEMO-0099" />
          <InputField label="Regras comerciais" value={ctrRules} onChange={(e) => setCtrRules(e.target.value)} required placeholder="Ciclo mensal, vigência anual..." />
          <Button type="submit" size="sm" variant="secondary" className="w-full">
            <Plus className="w-4 h-4 mr-1" /> Registrar contrato
          </Button>
        </form>
      </div>

      {/* Lista de Operadoras e Planos */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <h3 className="text-sm font-semibold text-[#172B3A]">
          Operadoras, Planos ({plans.length}) e Contratos ({contracts.length})
        </h3>
        <div className="space-y-3">
          {operators.map((op) => {
            const opPlans = plans.filter((p) => p.operatorId === op.id);
            const opContracts = contracts.filter((c) => c.operatorId === op.id);
            return (
              <div key={op.id} className="border border-slate-200 rounded-lg p-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-[#172B3A]">{op.tradeName}</div>
                    <div className="text-xs text-[#64748B]">
                      {op.legalName} · ANS informado: {op.ansRegistrationNumber ?? 'Não informado'}{' '}
                      (não verificado oficialmente) · Pagto: {op.paymentTermDays}d · Apres.:{' '}
                      {op.submissionDeadlineDays}d
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant="info">{op.category}</Badge>
                    <Badge variant={op.status === 'ativa' ? 'success' : 'warning'}>
                      {op.status}
                    </Badge>
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1 text-xs">
                  <div className="bg-[#F4F7FA] rounded-md p-2.5">
                    <div className="font-medium text-[#172B3A] mb-1">
                      Planos cadastrados ({opPlans.length})
                    </div>
                    {opPlans.map((pl) => (
                      <div key={pl.id} className="text-[#64748B] flex justify-between py-0.5">
                        <span>{pl.name}</span>
                        <span>
                          {pl.requiresAuthorization ? 'Exige senha' : 'Sem senha'} ·{' '}
                          {pl.hasCopayment ? 'Coparticipação' : 'Integral'}
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="bg-[#F4F7FA] rounded-md p-2.5">
                    <div className="font-medium text-[#172B3A] mb-1">
                      Contratos de credenciamento ({opContracts.length})
                    </div>
                    {opContracts.map((c) => (
                      <div key={c.id} className="text-[#64748B] flex justify-between py-0.5">
                        <span>
                          {c.providerCodeAtOperator} ({c.holderKind})
                        </span>
                        <span>v{c.versionNumber} · {c.status}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function InsuranceContractualTablesTab({
  snapshot,
  onChanged,
  onFeedback,
}: {
  snapshot: ClinicDataSnapshot;
  onChanged: () => Promise<void>;
  onFeedback: (msg: string, isError?: boolean) => void;
}) {
  const todayIso = getTodayIsoDate(DEFAULT_LOCALE_CONFIG.defaultTimezone);
  const operators = snapshot.insuranceOperators ?? [];
  const plans = snapshot.insurancePlans ?? [];
  const procedures = snapshot.procedures ?? [];
  const terminologies = snapshot.terminologyEntries ?? [];
  const mappings = snapshot.procedureTerminologyMappings ?? [];
  const prices = snapshot.contractualPriceEntries ?? [];

  const [termCode, setTermCode] = useState('');
  const [termDesc, setTermDesc] = useState('');
  const [termVer, setTermVer] = useState('DEMO-2026.1');
  const [mapProcId, setMapProcId] = useState(procedures[0]?.id ?? '');
  const [mapTermId, setMapTermId] = useState(terminologies[0]?.id ?? '');

  const [priceOpId, setPriceOpId] = useState(operators[0]?.id ?? '');
  const [priceProcId, setPriceProcId] = useState(procedures[0]?.id ?? '');
  const [priceReais, setPriceReais] = useState('350.00');
  const [copayReais, setCopayReais] = useState('0.00');
  const [priceDate, setPriceDate] = useState(todayIso);

  const [csvText, setCsvText] = useState(
    `procedimento;valor_unitario;coparticipacao;exige_autorizacao;vigencia_inicio\n${procedures[0]?.name ?? 'Consulta'};320,00;40,00;nao;${todayIso}`
  );
  const [showCsvPreview, setShowCsvPreview] = useState(false);

  const csvPreview = useMemo(
    () => parseContractualTableCsvPreview(csvText, procedures, todayIso),
    [csvText, procedures, todayIso]
  );

  const handleAddTerm = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await insuranceService.createTerminologyEntry({
      code: termCode,
      description: termDesc,
      sourceTable: 'TABELA_PROPRIA_DEMO',
      tableVersion: termVer,
      effectiveFrom: todayIso,
      sourceReference: 'Registro sintético local (não oficial ANS)',
      verificationStatus: 'exemplo_sintetico_nao_oficial',
    });
    if (!res.ok) return onFeedback(res.error ?? 'Erro ao criar terminologia.', true);
    setTermCode('');
    setTermDesc('');
    await onChanged();
    onFeedback(`Código "${res.data?.code}" adicionado (identificado como exemplo sintético).`);
  };

  const handleMapProc = async (e: React.FormEvent) => {
    e.preventDefault();
    const pId = mapProcId || procedures[0]?.id;
    const tId = mapTermId || terminologies[0]?.id;
    if (!pId || !tId) return onFeedback('Selecione procedimento e terminologia.', true);
    const res = await insuranceService.mapProcedureToTerminology({
      procedureId: pId,
      terminologyEntryId: tId,
      effectiveFrom: todayIso,
    });
    if (!res.ok) return onFeedback(res.error ?? 'Erro ao mapear procedimento.', true);
    await onChanged();
    onFeedback('Mapeamento atualizado preservando histórico anterior.');
  };

  const handleAddPrice = async (e: React.FormEvent) => {
    e.preventDefault();
    const opId = priceOpId || operators[0]?.id;
    const procId = priceProcId || procedures[0]?.id;
    if (!opId || !procId) return onFeedback('Selecione operadora e procedimento.', true);
    const unitCents = Math.round(Number(priceReais.replace(',', '.')) * 100);
    const copayCents = Math.round(Number(copayReais.replace(',', '.')) * 100);
    const res = await insuranceService.createContractualPriceEntry({
      operatorId: opId,
      procedureId: procId,
      unitValueCents: unitCents,
      operatorShareCents: Math.max(0, unitCents - copayCents),
      patientCopaymentCents: copayCents,
      requiresAuthorization: false,
      effectiveFrom: priceDate,
    });
    if (!res.ok) return onFeedback(res.error ?? 'Erro ao salvar valor contratual.', true);
    await onChanged();
    onFeedback(
      `Preço contratual v${res.data?.versionNumber} salvo (guias anteriores preservam seus snapshots originais).`
    );
  };

  const handleConfirmCsvImport = async () => {
    const opId = priceOpId || operators[0]?.id;
    if (!opId) return onFeedback('Selecione a operadora de destino.', true);
    const res = await insuranceService.importContractualPricesCsv({
      operatorId: opId,
      csvText,
      defaultEffectiveFrom: todayIso,
      confirmed: true,
    });
    if (!res.ok) return onFeedback(res.error ?? 'Falha ao importar CSV.', true);
    setShowCsvPreview(false);
    await onChanged();
    onFeedback(`${res.data?.importedCount} preço(s) contratual(is) importado(s) com sucesso.`);
  };

  return (
    <div className="space-y-6">
      <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900 flex items-start gap-2">
        <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
        <span>
          Terminologia TUSS/TISS e valores negociados são mantidos separadamente. Códigos de
          demonstração são marcados explicitamente como <strong>exemplo sintético não oficial</strong>.
          Não há declaração de conformidade ANS/TISS nesta versão.
        </span>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <form onSubmit={handleAddTerm} className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="text-sm font-semibold text-[#172B3A]">Nova Terminologia (TUSS / Sintética)</div>
          <InputField label="Código" value={termCode} onChange={(e) => setTermCode(e.target.value)} required placeholder="DEMO-TUSS-0099" />
          <InputField label="Descrição" value={termDesc} onChange={(e) => setTermDesc(e.target.value)} required />
          <InputField label="Versão da tabela" value={termVer} onChange={(e) => setTermVer(e.target.value)} />
          <Button type="submit" size="sm" className="w-full">Adicionar terminologia</Button>
        </form>

        <form onSubmit={handleMapProc} className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="text-sm font-semibold text-[#172B3A]">Mapear Procedimento Interno</div>
          <SelectField
            label="Procedimento interno"
            value={mapProcId || procedures[0]?.id || ''}
            onChange={(e) => setMapProcId(e.target.value)}
            options={procedures.map((p) => ({ value: p.id, label: p.name }))}
          />
          <SelectField
            label="Código de terminologia"
            value={mapTermId || terminologies[0]?.id || ''}
            onChange={(e) => setMapTermId(e.target.value)}
            options={terminologies.map((t) => ({
              value: t.id,
              label: `${t.code} — ${t.description.slice(0, 32)}`,
            }))}
          />
          <Button type="submit" size="sm" variant="secondary" className="w-full">
            Salvar mapeamento (preserva histórico)
          </Button>
          <div className="text-[11px] text-[#64748B]">
            Mapeamentos ativos: {mappings.filter((m) => m.active).length} · Históricos:{' '}
            {mappings.filter((m) => !m.active).length}
          </div>
        </form>

        <form onSubmit={handleAddPrice} className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="text-sm font-semibold text-[#172B3A]">Novo Preço Contratual Negociado</div>
          <SelectField
            label="Operadora"
            value={priceOpId || operators[0]?.id || ''}
            onChange={(e) => setPriceOpId(e.target.value)}
            options={operators.map((o) => ({ value: o.id, label: o.tradeName }))}
          />
          <SelectField
            label="Procedimento"
            value={priceProcId || procedures[0]?.id || ''}
            onChange={(e) => setPriceProcId(e.target.value)}
            options={procedures.map((p) => ({ value: p.id, label: p.name }))}
          />
          <div className="grid grid-cols-2 gap-2">
            <InputField label="Valor contratual (R$)" value={priceReais} onChange={(e) => setPriceReais(e.target.value)} required />
            <InputField label="Coparticipação (R$)" value={copayReais} onChange={(e) => setCopayReais(e.target.value)} />
          </div>
          <InputField label="Vigência início" type="date" value={priceDate} onChange={(e) => setPriceDate(e.target.value)} required />
          <Button type="submit" size="sm" className="w-full">Salvar valor contratual</Button>
        </form>
      </div>

      {/* Importação CSV com prévia e confirmação */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#172B3A]">
            <Upload className="w-4 h-4 text-[#24677D]" />
            Importação CSV de Tabela Contratual (com prévia e confirmação)
          </div>
          <Button size="sm" variant="secondary" onClick={() => setShowCsvPreview((v) => !v)}>
            {showCsvPreview ? 'Ocultar prévia' : 'Validar prévia CSV'}
          </Button>
        </div>
        <textarea
          rows={3}
          value={csvText}
          onChange={(e) => setCsvText(e.target.value)}
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono text-[#172B3A]"
        />
        {showCsvPreview && (
          <div className="border border-slate-200 rounded-lg p-3 bg-[#F4F7FA] space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span>
                Linhas válidas: <strong>{csvPreview.validCount}</strong> · Inválidas:{' '}
                <strong className="text-red-700">{csvPreview.invalidCount}</strong>
              </span>
              <Button
                size="sm"
                disabled={csvPreview.validCount === 0}
                onClick={handleConfirmCsvImport}
              >
                Confirmar importação ({csvPreview.validCount})
              </Button>
            </div>
            {csvPreview.rows.map((r) => (
              <div
                key={r.lineNumber}
                className={`text-xs px-2 py-1 rounded ${r.valid ? 'bg-emerald-50 text-emerald-900' : 'bg-red-50 text-red-900'}`}
              >
                Linha {r.lineNumber}: {r.matchedProcedureName ?? r.procedureCodeOrName} ·{' '}
                {fmtBRL(r.unitValueCents)} · Vigência {r.effectiveFrom}
                {!r.valid && ` — ${r.errors.join(' ')}`}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Tabela de Preços Contratuais */}
      <div className="bg-white border border-slate-200 rounded-xl p-4">
        <h3 className="text-sm font-semibold text-[#172B3A] mb-3">
          Valores Contratuais Cadastrados ({prices.length})
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-[#64748B]">
                <th className="py-2 pr-2">Operadora / Plano</th>
                <th className="py-2 px-2">Procedimento</th>
                <th className="py-2 px-2 text-right">Valor Contratual</th>
                <th className="py-2 px-2 text-right">Operadora</th>
                <th className="py-2 px-2 text-right">Paciente</th>
                <th className="py-2 px-2">Vigência</th>
                <th className="py-2 pl-2">Versão</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {prices.map((pr) => (
                <tr key={pr.id}>
                  <td className="py-2 pr-2">
                    <div className="font-medium text-[#172B3A]">
                      {operators.find((o) => o.id === pr.operatorId)?.tradeName ?? '—'}
                    </div>
                    <div className="text-[11px] text-[#64748B]">
                      {pr.planId ? (plans.find((p) => p.id === pr.planId)?.name ?? 'Plano') : 'Geral da operadora'}
                    </div>
                  </td>
                  <td className="py-2 px-2">
                    {procedures.find((p) => p.id === pr.procedureId)?.name ?? pr.procedureId}
                  </td>
                  <td className="py-2 px-2 text-right tabular-nums font-medium">
                    {fmtBRL(pr.unitValueCents)}
                  </td>
                  <td className="py-2 px-2 text-right tabular-nums">
                    {fmtBRL(pr.operatorShareCents ?? pr.unitValueCents)}
                  </td>
                  <td className="py-2 px-2 text-right tabular-nums">
                    {fmtBRL(pr.patientCopaymentCents ?? 0)}
                  </td>
                  <td className="py-2 px-2 tabular-nums">{pr.effectiveFrom}</td>
                  <td className="py-2 pl-2">v{pr.versionNumber}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
