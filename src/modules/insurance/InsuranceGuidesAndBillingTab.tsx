import React, { useState } from 'react';
import { Code2, FileCheck2, Layers, Printer, Send } from 'lucide-react';
import { Badge } from '@/src/components/ui/Badge';
import { Button } from '@/src/components/ui/Button';
import { InputField, SelectField } from '@/src/components/ui/FormFields';
import { getTodayIsoDate } from '@/src/lib/date';
import { DEFAULT_LOCALE_CONFIG } from '@/src/lib/locale';
import { insuranceBillingService } from '@/src/services/insuranceBillingService';
import type { ClinicDataSnapshot, GuideFlowType } from '@/src/types/models';

const fmtBRL = (cents: number) =>
  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export function InsuranceGuidesTab({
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
  const patInsurances = snapshot.patientInsurances ?? [];
  const patients = snapshot.patients;
  const operators = snapshot.insuranceOperators ?? [];
  const plans = snapshot.insurancePlans ?? [];
  const professionals = snapshot.professionals;
  const procedures = snapshot.procedures ?? [];
  const guides = snapshot.insuranceGuides ?? [];
  const executions = (snapshot.procedureExecutions ?? []).filter((e) => e.status === 'concluido');

  const [flowType, setFlowType] = useState<GuideFlowType>('tratamento_odontologico');
  const [patInsId, setPatInsId] = useState(patInsurances[0]?.id ?? '');
  const [profId, setProfId] = useState(professionals[0]?.id ?? '');
  const [procId, setProcId] = useState(procedures[0]?.id ?? '');
  const [executionRecordId, setExecutionRecordId] = useState('');
  const [toothFdi, setToothFdi] = useState('');
  const [dentalRegion, setDentalRegion] = useState('');
  const [servicePerformed, setServicePerformed] = useState('sim');
  const [execDate, setExecDate] = useState(todayIso);
  const [printPreviewText, setPrintPreviewText] = useState<string | null>(null);

  const selectedPatIns = patInsurances.find((pi) => pi.id === (patInsId || patInsurances[0]?.id));
  const patientConfirmedExecutions = selectedPatIns
    ? executions.filter((ex) => ex.patientId === selectedPatIns.patientId)
    : [];

  const handleSelectExecution = (nextExecId: string) => {
    setExecutionRecordId(nextExecId);
    const found = patientConfirmedExecutions.find((ex) => ex.id === nextExecId);
    if (found) {
      setProcId(found.procedureId);
      setProfId(found.professionalId);
      setExecDate(found.executedAt.slice(0, 10));
      setServicePerformed('sim');
    }
  };

  const handleCreateGuide = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetIns = patInsurances.find((pi) => pi.id === (patInsId || patInsurances[0]?.id));
    if (!targetIns) return onFeedback('Selecione um convênio de beneficiário.', true);
    const selectedExec = executionRecordId
      ? patientConfirmedExecutions.find((ex) => ex.id === executionRecordId)
      : undefined;
    const res = await insuranceBillingService.createGuide({
      flowType,
      patientId: targetIns.patientId,
      patientInsuranceId: targetIns.id,
      executingProfessionalId: profId || professionals[0]?.id || '',
      appointmentId: selectedExec?.appointmentId,
      serviceLocationId: selectedExec?.serviceLocationId,
      executionDate: execDate,
      createdByName: actorName,
      items: [
        {
          procedureId: procId || procedures[0]?.id || '',
          executionDate: execDate,
          servicePerformed: servicePerformed === 'sim',
          quantity: 1,
          executionRecordId: selectedExec?.id,
          appointmentId: selectedExec?.appointmentId,
          treatmentPlanId: selectedExec?.treatmentPlanId,
          treatmentStageId: selectedExec?.treatmentPlanStageId,
          toothFdi: toothFdi || undefined,
          dentalRegion: dentalRegion || undefined,
        },
      ],
    });
    if (!res.ok) return onFeedback(res.error ?? 'Erro ao emitir guia.', true);
    setToothFdi('');
    setDentalRegion('');
    setExecutionRecordId('');
    await onChanged();
    onFeedback(`Guia ${res.data?.guideNumber} emitida (${res.data?.status}) com preço contratual congelado.`);
  };

  const handlePreviewPrint = (guideId: string) => {
    const g = guides.find((x) => x.id === guideId);
    if (!g) return;
    const summary = insuranceBillingService.buildPrintableGuideSummary({
      guide: g,
      operatorName: operators.find((o) => o.id === g.operatorId)?.tradeName ?? 'Operadora',
      planName: plans.find((p) => p.id === g.planId)?.name ?? 'Plano',
      patientName: patients.find((p) => p.id === g.patientId)?.fullName ?? 'Paciente',
      professionalName: professionals.find((p) => p.id === g.executingProfessionalId)?.name ?? 'Profissional',
    });
    setPrintPreviewText(summary);
  };

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleCreateGuide}
        className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 md:grid-cols-3 gap-3"
      >
        <div className="md:col-span-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#172B3A]">
            <FileCheck2 className="w-4 h-4 text-[#24677D]" />
            Emitir Guia Interna (Médica ou Odontológica)
          </div>
          <span className="text-[11px] text-[#64748B]">
            Formulário interno demonstrativo — não homologado para envio TISS
          </span>
        </div>
        <SelectField
          label="Fluxo da guia"
          value={flowType}
          onChange={(e) => setFlowType(e.target.value as GuideFlowType)}
          options={[
            { value: 'consulta_medica', label: 'Consulta médica' },
            { value: 'procedimento_ambulatorial', label: 'Procedimento ambulatorial' },
            { value: 'tratamento_odontologico', label: 'Tratamento odontológico (FDI)' },
            { value: 'exame', label: 'Exame' },
            { value: 'procedimento_cirurgico', label: 'Procedimento cirúrgico' },
            { value: 'honorario_profissional', label: 'Honorário profissional' },
            { value: 'materiais_medicamentos', label: 'Materiais e medicamentos' },
          ]}
        />
        <SelectField
          label="Beneficiário / Convênio"
          value={patInsId || patInsurances[0]?.id || ''}
          onChange={(e) => {
            setPatInsId(e.target.value);
            setExecutionRecordId('');
          }}
          options={patInsurances.map((pi) => {
            const pat = patients.find((p) => p.id === pi.patientId)?.fullName ?? 'Paciente';
            const op = operators.find((o) => o.id === pi.operatorId)?.tradeName ?? 'Operadora';
            return { value: pi.id, label: `${pat} — ${op}` };
          })}
        />
        <SelectField
          label="Execução clínica confirmada (opcional)"
          value={executionRecordId}
          onChange={(e) => handleSelectExecution(e.target.value)}
          options={[
            { value: '', label: 'Sem vínculo direto com registro de execução' },
            ...patientConfirmedExecutions.map((ex) => ({
              value: ex.id,
              label: `${ex.executedAt} · ${ex.procedureNameSnapshot}`,
            })),
          ]}
        />
        <SelectField
          label="Profissional executor"
          value={profId || professionals[0]?.id || ''}
          onChange={(e) => setProfId(e.target.value)}
          options={professionals.map((p) => ({ value: p.id, label: p.name }))}
        />
        <SelectField
          label="Procedimento"
          value={procId || procedures[0]?.id || ''}
          onChange={(e) => setProcId(e.target.value)}
          options={procedures.map((p) => ({ value: p.id, label: p.name }))}
        />
        <InputField label="Data de execução" type="date" value={execDate} onChange={(e) => setExecDate(e.target.value)} required />
        <SelectField
          label="Procedimento efetivamente realizado?"
          value={servicePerformed}
          onChange={(e) => setServicePerformed(e.target.value)}
          options={[
            { value: 'sim', label: 'Sim (elegível p/ faturamento)' },
            { value: 'nao', label: 'Não (apenas agendado — bloqueia faturamento)' },
          ]}
        />
        {flowType === 'tratamento_odontologico' && (
          <>
            <InputField label="Dente FDI" value={toothFdi} onChange={(e) => setToothFdi(e.target.value)} placeholder="Ex.: 16, 36" />
            <InputField label="Região / Face" value={dentalRegion} onChange={(e) => setDentalRegion(e.target.value)} placeholder="Ex.: Superior Direito / O-M" />
          </>
        )}
        <div className="md:col-span-3">
          <Button type="submit" size="sm">Emitir guia interna</Button>
        </div>
      </form>

      {printPreviewText && (
        <div className="bg-white border border-slate-300 rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#172B3A]">
              Resumo de Impressão (Documento demonstrativo — não homologado para envio TISS)
            </span>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => window.print()}>
                <Printer className="w-3.5 h-3.5 mr-1" /> Imprimir
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setPrintPreviewText(null)}>
                Fechar
              </Button>
            </div>
          </div>
          <pre className="text-[11px] font-mono bg-[#F4F7FA] p-3 rounded-lg overflow-x-auto whitespace-pre-wrap text-[#172B3A]">
            {printPreviewText}
          </pre>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl p-4">
        <h3 className="text-sm font-semibold text-[#172B3A] mb-3">
          Guias Registradas ({guides.length})
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-[#64748B]">
                <th className="py-2 pr-2">Guia / Mapeamento TISS</th>
                <th className="py-2 px-2">Paciente / Operadora</th>
                <th className="py-2 px-2">Execução</th>
                <th className="py-2 px-2 text-right">Operadora</th>
                <th className="py-2 px-2 text-right">Coparticipação</th>
                <th className="py-2 px-2">Situação</th>
                <th className="py-2 pl-2 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {guides.map((g) => (
                <tr key={g.id}>
                  <td className="py-2.5 pr-2">
                    <div className="font-mono font-medium text-[#172B3A]">{g.guideNumber}</div>
                    <div className="text-[11px] text-[#64748B]">{g.tissFutureMapping}</div>
                  </td>
                  <td className="py-2.5 px-2">
                    <div>{patients.find((p) => p.id === g.patientId)?.fullName ?? '—'}</div>
                    <div className="text-[11px] text-[#64748B]">
                      {operators.find((o) => o.id === g.operatorId)?.tradeName ?? '—'}
                    </div>
                  </td>
                  <td className="py-2.5 px-2 tabular-nums">{g.executionDate}</td>
                  <td className="py-2.5 px-2 text-right tabular-nums">
                    {fmtBRL(g.totalOperatorShareCents)}
                  </td>
                  <td className="py-2.5 px-2 text-right tabular-nums">
                    {fmtBRL(g.totalPatientCopaymentCents)}
                  </td>
                  <td className="py-2.5 px-2">
                    <Badge
                      variant={
                        g.status === 'aprovada' || g.status === 'conciliada' || g.status === 'paga'
                          ? 'success'
                          : g.status.includes('glosada') || g.status === 'cancelada'
                            ? 'danger'
                            : 'info'
                      }
                    >
                      {g.status}
                    </Badge>
                  </td>
                  <td className="py-2.5 pl-2 text-right">
                    <Button size="sm" variant="ghost" onClick={() => handlePreviewPrint(g.id)}>
                      <Printer className="w-3.5 h-3.5 mr-1" /> Resumo
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function InsuranceBillingTab({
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
  const guides = snapshot.insuranceGuides ?? [];
  const batches = snapshot.billingBatches ?? [];

  const [filterOpId, setFilterOpId] = useState(operators[0]?.id ?? '');
  const [selectedGuideIds, setSelectedGuideIds] = useState<string[]>([]);
  const [xmlPreview, setXmlPreview] = useState<{ batchCode: string; xml: string; disclaimer: string } | null>(null);

  const readyGuides = guides.filter(
    (g) =>
      g.status === 'pronta_para_faturamento' &&
      !g.batchId &&
      (!filterOpId || g.operatorId === filterOpId)
  );

  const toggleGuide = (id: string) => {
    setSelectedGuideIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleCreateBatch = async () => {
    const opId = filterOpId || readyGuides[0]?.operatorId;
    if (!opId || selectedGuideIds.length === 0) {
      return onFeedback('Selecione ao menos uma guia pronta da mesma operadora.', true);
    }
    const res = await insuranceBillingService.createBillingBatch({
      operatorId: opId,
      periodStart: todayIso.slice(0, 8) + '01',
      periodEnd: todayIso,
      guideIds: selectedGuideIds,
      responsibleName: actorName,
    });
    if (!res.ok) return onFeedback(res.error ?? 'Erro ao montar lote.', true);
    setSelectedGuideIds([]);
    await onChanged();
    onFeedback(`Lote ${res.data?.batchCode} montado com sucesso.`);
  };

  const handleManualSubmit = async (batchId: string) => {
    const res = await insuranceBillingService.registerBatchManualSubmission({
      batchId,
      submissionDate: todayIso,
      submissionProtocol: `PROT-MANUAL-${Date.now().toString().slice(-5)}`,
      submissionChannel: 'Portal da operadora (registro manual)',
      responsibleName: actorName,
    });
    if (!res.ok) return onFeedback(res.error ?? 'Erro ao registrar envio.', true);
    await onChanged();
    onFeedback(`Envio manual do lote ${res.data?.batchCode} registrado (sem transmissão real).`);
  };

  const handleOpenXmlPreview = (batchId: string) => {
    const batch = batches.find((b) => b.id === batchId);
    const preview = insuranceBillingService.buildBatchXmlPreparationPreview(snapshot, batchId);
    if (!batch || !preview) return;
    setXmlPreview({
      batchCode: batch.batchCode,
      xml: preview.xmlPreview,
      disclaimer: preview.disclaimer,
    });
  };

  return (
    <div className="space-y-6">
      {/* Guias prontas para montar lote */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#172B3A]">
            <Layers className="w-4 h-4 text-[#24677D]" />
            Central de Faturamento — Guias Prontas ({readyGuides.length})
          </div>
          <div className="flex items-center gap-2">
            <select
              aria-label="Filtrar por operadora"
              value={filterOpId}
              onChange={(e) => {
                setFilterOpId(e.target.value);
                setSelectedGuideIds([]);
              }}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-[#172B3A]"
            >
              <option value="">Todas as operadoras</option>
              {operators.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.tradeName}
                </option>
              ))}
            </select>
            <Button size="sm" disabled={selectedGuideIds.length === 0} onClick={handleCreateBatch}>
              Montar lote ({selectedGuideIds.length})
            </Button>
          </div>
        </div>
        <div className="space-y-1.5">
          {readyGuides.map((g) => (
            <label
              key={g.id}
              className="flex items-center justify-between p-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer text-xs"
            >
              <span className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={selectedGuideIds.includes(g.id)}
                  onChange={() => toggleGuide(g.id)}
                />
                <span className="font-mono font-medium">{g.guideNumber}</span>
                <span className="text-[#64748B]">
                  {operators.find((o) => o.id === g.operatorId)?.tradeName} · Exec.: {g.executionDate}
                </span>
              </span>
              <span className="font-semibold tabular-nums">{fmtBRL(g.totalOperatorShareCents)}</span>
            </label>
          ))}
          {readyGuides.length === 0 && (
            <div className="text-xs text-[#64748B] py-4 text-center">
              Nenhuma guia pronta pendente de lote para o filtro selecionado. Procedimentos apenas
              agendados (não realizados) são excluídos automaticamente.
            </div>
          )}
        </div>
      </div>

      {/* Prévia XML Preparatória */}
      {xmlPreview && (
        <div className="bg-white border border-amber-300 rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#172B3A]">
              Preparação XML Estrutural — {xmlPreview.batchCode} (Não oficial / Sem XSD ANS)
            </span>
            <Button size="sm" variant="ghost" onClick={() => setXmlPreview(null)}>
              Fechar
            </Button>
          </div>
          <p className="text-[11px] text-amber-800 bg-amber-50 p-2 rounded">{xmlPreview.disclaimer}</p>
          <pre className="text-[11px] font-mono bg-[#F4F7FA] p-3 rounded overflow-x-auto max-h-64 text-[#172B3A]">
            {xmlPreview.xml}
          </pre>
        </div>
      )}

      {/* Lotes criados */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <h3 className="text-sm font-semibold text-[#172B3A]">
          Lotes de Faturamento ({batches.length})
        </h3>
        <div className="space-y-2.5">
          {batches.map((b) => (
            <div
              key={b.id}
              className="border border-slate-200 rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
            >
              <div>
                <div className="font-semibold text-[#172B3A]">
                  {b.batchCode} · {operators.find((o) => o.id === b.operatorId)?.tradeName}
                </div>
                <div className="text-[#64748B]">
                  Guias: {b.guideIds.length} · Apresentado: {fmtBRL(b.totalPresentedCents)} ·
                  Aprovado: {fmtBRL(b.totalApprovedCents)} · Glosado: {fmtBRL(b.totalGlosaCents)}
                  {b.submissionProtocol ? ` · Protocolo: ${b.submissionProtocol}` : ''}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant={b.status === 'retorno_completo' ? 'success' : 'info'}>
                  {b.status}
                </Badge>
                {b.status === 'validado' && (
                  <Button size="sm" variant="secondary" onClick={() => handleManualSubmit(b.id)}>
                    <Send className="w-3.5 h-3.5 mr-1" /> Registrar envio manual
                  </Button>
                )}
                <Button size="sm" variant="ghost" onClick={() => handleOpenXmlPreview(b.id)}>
                  <Code2 className="w-3.5 h-3.5 mr-1" /> Preparação XML
                </Button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
