import React, { useState } from 'react';
import { CheckCircle2, ClipboardCheck, ShieldCheck, UserCheck } from 'lucide-react';
import { Badge } from '@/src/components/ui/Badge';
import { Button } from '@/src/components/ui/Button';
import { InputField, SelectField } from '@/src/components/ui/FormFields';
import { resolveEffectiveEligibilityStatus } from '@/src/domain/insurance/insuranceRules';
import { addDaysToIsoDate, getTodayIsoDate } from '@/src/lib/date';
import { DEFAULT_LOCALE_CONFIG } from '@/src/lib/locale';
import { insuranceService } from '@/src/services/insuranceService';
import type {
  ClinicDataSnapshot,
  EligibilityStatus,
  EligibilityVerificationSource,
  PatientInsuranceDependency,
} from '@/src/types/models';

export function InsuranceBeneficiariesTab({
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
  const patients = snapshot.patients;
  const operators = snapshot.insuranceOperators ?? [];
  const plans = snapshot.insurancePlans ?? [];
  const patInsurances = snapshot.patientInsurances ?? [];
  const verifications = snapshot.eligibilityVerifications ?? [];

  const [patientId, setPatientId] = useState(patients[0]?.id ?? '');
  const [operatorId, setOperatorId] = useState(operators[0]?.id ?? '');
  const operatorPlans = plans.filter((p) => p.operatorId === (operatorId || operators[0]?.id));
  const [planId, setPlanId] = useState(operatorPlans[0]?.id ?? '');
  const [beneficiaryNumber, setBeneficiaryNumber] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [holderName, setHolderName] = useState('');
  const [relationship, setRelationship] = useState<PatientInsuranceDependency>('titular');

  const [eligPatInsId, setEligPatInsId] = useState(patInsurances[0]?.id ?? '');
  const [eligSource, setEligSource] = useState<EligibilityVerificationSource>('portal_operadora');
  const [eligResult, setEligResult] = useState<EligibilityStatus>('elegivel_conforme_resposta');
  const [eligProtocol, setEligProtocol] = useState('');
  const [eligValidUntil, setEligValidUntil] = useState(addDaysToIsoDate(todayIso, 15));

  const handleAddPatientInsurance = async (e: React.FormEvent) => {
    e.preventDefault();
    const pId = patientId || patients[0]?.id;
    const opId = operatorId || operators[0]?.id;
    const plId =
      operatorPlans.find((p) => p.id === planId)?.id ?? operatorPlans[0]?.id ?? plans[0]?.id;
    if (!pId || !opId || !plId) {
      return onFeedback('Selecione paciente, operadora e plano.', true);
    }
    const patient = patients.find((p) => p.id === pId);
    const res = await insuranceService.addPatientInsurance({
      patientId: pId,
      operatorId: opId,
      planId: plId,
      beneficiaryNumber,
      cardNumber,
      holderName: holderName || patient?.fullName || 'Titular Demo',
      holderRelationship: relationship,
      effectiveFrom: todayIso,
    });
    if (!res.ok) return onFeedback(res.error ?? 'Erro ao vincular convênio ao paciente.', true);
    setBeneficiaryNumber('');
    setCardNumber('');
    setHolderName('');
    await onChanged();
    onFeedback('Convênio vinculado ao paciente sem duplicar o cadastro.');
  };

  const handleRecordEligibility = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetIns = patInsurances.find((pi) => pi.id === (eligPatInsId || patInsurances[0]?.id));
    if (!targetIns) return onFeedback('Selecione um vínculo de beneficiário.', true);
    const res = await insuranceService.recordEligibilityVerification({
      patientId: targetIns.patientId,
      patientInsuranceId: targetIns.id,
      source: eligSource,
      responsibleName: actorName,
      protocolNumber: eligProtocol,
      result: eligResult,
      validUntil: eligValidUntil || undefined,
    });
    if (!res.ok) return onFeedback(res.error ?? 'Erro ao registrar elegibilidade.', true);
    setEligProtocol('');
    await onChanged();
    onFeedback(
      'Verificação manual de elegibilidade registrada. Lembrete: elegibilidade não significa autorização ou garantia de pagamento.'
    );
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <form
          onSubmit={handleAddPatientInsurance}
          className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-[#172B3A]">
            <UserCheck className="w-4 h-4 text-[#24677D]" />
            Vincular Convênio ao Paciente (suporta múltiplos convênios)
          </div>
          <SelectField
            label="Paciente"
            value={patientId || patients[0]?.id || ''}
            onChange={(e) => setPatientId(e.target.value)}
            options={patients.map((p) => ({ value: p.id, label: `${p.fullName} (${p.internalCode})` }))}
          />
          <div className="grid grid-cols-2 gap-2">
            <SelectField
              label="Operadora"
              value={operatorId || operators[0]?.id || ''}
              onChange={(e) => {
                setOperatorId(e.target.value);
                const nextPlans = plans.filter((p) => p.operatorId === e.target.value);
                setPlanId(nextPlans[0]?.id ?? '');
              }}
              options={operators.map((o) => ({ value: o.id, label: o.tradeName }))}
            />
            <SelectField
              label="Plano"
              value={operatorPlans.find((p) => p.id === planId)?.id ?? operatorPlans[0]?.id ?? ''}
              onChange={(e) => setPlanId(e.target.value)}
              options={operatorPlans.map((p) => ({ value: p.id, label: p.name }))}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <InputField label="Nº Beneficiário" value={beneficiaryNumber} onChange={(e) => setBeneficiaryNumber(e.target.value)} required placeholder="BEN-DEMO-0099" />
            <InputField label="Nº Carteirinha" value={cardNumber} onChange={(e) => setCardNumber(e.target.value)} required placeholder="0001 0002 0003" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <InputField label="Titular (ou responsável legal)" value={holderName} onChange={(e) => setHolderName(e.target.value)} placeholder="Opcional (usa nome do paciente)" />
            <SelectField
              label="Dependência"
              value={relationship}
              onChange={(e) => setRelationship(e.target.value as PatientInsuranceDependency)}
              options={[
                { value: 'titular', label: 'Titular' },
                { value: 'dependente', label: 'Dependente (incl. pediátrico)' },
                { value: 'agregado', label: 'Agregado' },
              ]}
            />
          </div>
          <Button type="submit" size="sm" className="w-full">
            Salvar vínculo de convênio
          </Button>
        </form>

        <form
          onSubmit={handleRecordEligibility}
          className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-[#172B3A]">
            <ShieldCheck className="w-4 h-4 text-[#24677D]" />
            Registrar Verificação Manual de Elegibilidade
          </div>
          <p className="text-[11px] text-[#64748B]">
            Sem consulta automática em tempo real à operadora. Elegibilidade registrada não equivale
            a autorização prévia nem garantia de pagamento.
          </p>
          <SelectField
            label="Beneficiário / Convênio"
            value={eligPatInsId || patInsurances[0]?.id || ''}
            onChange={(e) => setEligPatInsId(e.target.value)}
            options={patInsurances.map((pi) => {
              const pat = patients.find((p) => p.id === pi.patientId)?.fullName ?? 'Paciente';
              const op = operators.find((o) => o.id === pi.operatorId)?.tradeName ?? 'Operadora';
              return { value: pi.id, label: `${pat} — ${op} (${pi.beneficiaryNumber})` };
            })}
          />
          <div className="grid grid-cols-2 gap-2">
            <SelectField
              label="Resultado informado"
              value={eligResult}
              onChange={(e) => setEligResult(e.target.value as EligibilityStatus)}
              options={[
                { value: 'elegivel_conforme_resposta', label: 'Elegível conforme resposta' },
                { value: 'inelegivel_conforme_resposta', label: 'Inelegível conforme resposta' },
                { value: 'pendente', label: 'Pendente' },
                { value: 'expirada', label: 'Expirada' },
                { value: 'nao_foi_possivel_verificar', label: 'Não foi possível verificar' },
                { value: 'nao_verificada', label: 'Não verificada' },
              ]}
            />
            <SelectField
              label="Fonte da conferência"
              value={eligSource}
              onChange={(e) => setEligSource(e.target.value as EligibilityVerificationSource)}
              options={[
                { value: 'portal_operadora', label: 'Portal da operadora' },
                { value: 'telefone', label: 'Telefone' },
                { value: 'email', label: 'E-mail' },
                { value: 'manual_recepcao', label: 'Manual na recepção' },
                { value: 'outro', label: 'Outro' },
              ]}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <InputField label="Protocolo" value={eligProtocol} onChange={(e) => setEligProtocol(e.target.value)} placeholder="ELIG-DEMO-2026" />
            <InputField label="Validade informada" type="date" value={eligValidUntil} onChange={(e) => setEligValidUntil(e.target.value)} />
          </div>
          <Button type="submit" size="sm" variant="secondary" className="w-full">
            Registrar elegibilidade manual
          </Button>
        </form>
      </div>

      {/* Lista de Beneficiários + Status de Elegibilidade */}
      <div className="bg-white border border-slate-200 rounded-xl p-4">
        <h3 className="text-sm font-semibold text-[#172B3A] mb-3">
          Beneficiários Cadastrados ({patInsurances.length})
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-[#64748B]">
                <th className="py-2 pr-2">Paciente</th>
                <th className="py-2 px-2">Operadora / Plano</th>
                <th className="py-2 px-2">Beneficiário / Carteirinha</th>
                <th className="py-2 px-2">Dependência / Responsável</th>
                <th className="py-2 pl-2">Elegibilidade Atual</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {patInsurances.map((pi) => {
                const pat = patients.find((p) => p.id === pi.patientId);
                const op = operators.find((o) => o.id === pi.operatorId);
                const pl = plans.find((p) => p.id === pi.planId);
                const latestVer = [...verifications]
                  .filter((v) => v.patientInsuranceId === pi.id)
                  .sort((a, b) => b.verifiedAt.localeCompare(a.verifiedAt))[0];
                const evalRes = resolveEffectiveEligibilityStatus(latestVer, todayIso);
                return (
                  <tr key={pi.id}>
                    <td className="py-2.5 pr-2 font-medium text-[#172B3A]">
                      {pat?.fullName ?? '—'}{' '}
                      {pi.isPrimary && <Badge variant="info">Principal</Badge>}
                    </td>
                    <td className="py-2.5 px-2">
                      <div>{op?.tradeName ?? '—'}</div>
                      <div className="text-[11px] text-[#64748B]">{pl?.name ?? '—'}</div>
                    </td>
                    <td className="py-2.5 px-2 font-mono text-[11px]">
                      <div>{pi.beneficiaryNumber}</div>
                      <div className="text-[#64748B]">{pi.cardNumber}</div>
                    </td>
                    <td className="py-2.5 px-2 text-[#64748B]">
                      {pi.holderRelationship} · {pi.legalGuardianName ?? pi.holderName}
                    </td>
                    <td className="py-2.5 pl-2">
                      <Badge
                        variant={
                          evalRes.status === 'elegivel_conforme_resposta'
                            ? 'success'
                            : evalRes.status === 'expirada' || evalRes.status === 'inelegivel_conforme_resposta'
                              ? 'danger'
                              : 'warning'
                        }
                      >
                        {evalRes.status}
                      </Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function InsuranceAuthorizationsTab({
  snapshot,
  onChanged,
  onFeedback,
}: {
  snapshot: ClinicDataSnapshot;
  onChanged: () => Promise<void>;
  onFeedback: (msg: string, isError?: boolean) => void;
}) {
  const todayIso = getTodayIsoDate(DEFAULT_LOCALE_CONFIG.defaultTimezone);
  const patInsurances = snapshot.patientInsurances ?? [];
  const patients = snapshot.patients;
  const professionals = snapshot.professionals;
  const procedures = snapshot.procedures ?? [];
  const operators = snapshot.insuranceOperators ?? [];
  const authorizations = snapshot.authorizationRequests ?? [];

  const [patInsId, setPatInsId] = useState(patInsurances[0]?.id ?? '');
  const [profId, setProfId] = useState(professionals[0]?.id ?? '');
  const [procId, setProcId] = useState(procedures[0]?.id ?? '');
  const [qty, setQty] = useState('1');
  const [toothFdi, setToothFdi] = useState('');
  const [protocol, setProtocol] = useState('');

  const handleCreateAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetIns = patInsurances.find((pi) => pi.id === (patInsId || patInsurances[0]?.id));
    if (!targetIns) return onFeedback('Selecione um convênio de paciente.', true);
    const res = await insuranceService.createAuthorizationRequest({
      patientId: targetIns.patientId,
      patientInsuranceId: targetIns.id,
      professionalId: profId || professionals[0]?.id || '',
      requestProtocol: protocol || `SOL-DEMO-${Date.now().toString().slice(-4)}`,
      items: [
        {
          procedureId: procId || procedures[0]?.id || '',
          requestedQuantity: Math.max(1, Number(qty) || 1),
          toothFdi: toothFdi || undefined,
        },
      ],
    });
    if (!res.ok) return onFeedback(res.error ?? 'Erro ao solicitar autorização.', true);
    setProtocol('');
    setToothFdi('');
    await onChanged();
    onFeedback('Solicitação de autorização registrada.');
  };

  const handleQuickApprove = async (authId: string, partial: boolean) => {
    const auth = authorizations.find((a) => a.id === authId);
    if (!auth) return;
    const res = await insuranceService.recordAuthorizationResponse({
      authorizationId: auth.id,
      authorizationPassword: `SENHA-DEMO-${Date.now().toString().slice(-5)}`,
      responseProtocol: `RESP-${Date.now().toString().slice(-5)}`,
      validUntil: addDaysToIsoDate(todayIso, 30),
      reportedResponse: partial
        ? 'Aprovação parcial registrada manualmente.'
        : 'Aprovação integral registrada manualmente.',
      itemDecisions: auth.items.map((it, idx) => ({
        itemId: it.id,
        authorizedQuantity:
          partial && idx === auth.items.length - 1
            ? Math.max(0, it.requestedQuantity - 1)
            : it.requestedQuantity,
        status:
          partial && idx === auth.items.length - 1
            ? it.requestedQuantity > 1
              ? 'parcialmente_autorizado'
              : 'negado'
            : 'autorizado',
      })),
    });
    if (!res.ok) return onFeedback(res.error ?? 'Erro ao registrar resposta.', true);
    await onChanged();
    onFeedback(`Resposta registrada (situação atual: ${res.data?.status}).`);
  };

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleCreateAuth}
        className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 md:grid-cols-3 gap-3"
      >
        <div className="md:col-span-3 flex items-center gap-2 text-sm font-semibold text-[#172B3A]">
          <ClipboardCheck className="w-4 h-4 text-[#24677D]" />
          Nova Solicitação de Autorização Prévia
        </div>
        <SelectField
          label="Paciente / Convênio"
          value={patInsId || patInsurances[0]?.id || ''}
          onChange={(e) => setPatInsId(e.target.value)}
          options={patInsurances.map((pi) => {
            const pat = patients.find((p) => p.id === pi.patientId)?.fullName ?? 'Paciente';
            const op = operators.find((o) => o.id === pi.operatorId)?.tradeName ?? 'Operadora';
            return { value: pi.id, label: `${pat} — ${op}` };
          })}
        />
        <SelectField
          label="Profissional solicitante"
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
        <InputField label="Quantidade solicitada" type="number" min={1} value={qty} onChange={(e) => setQty(e.target.value)} />
        <InputField label="Dente FDI (opcional)" value={toothFdi} onChange={(e) => setToothFdi(e.target.value)} placeholder="Ex.: 16" />
        <InputField label="Protocolo solicitação" value={protocol} onChange={(e) => setProtocol(e.target.value)} placeholder="SOL-DEMO-2026" />
        <div className="md:col-span-3">
          <Button type="submit" size="sm">Registrar solicitação</Button>
        </div>
      </form>

      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <h3 className="text-sm font-semibold text-[#172B3A]">
          Autorizações e Controle de Utilização ({authorizations.length})
        </h3>
        <div className="space-y-3">
          {authorizations.map((auth) => {
            const pat = patients.find((p) => p.id === auth.patientId)?.fullName ?? '—';
            const op = operators.find((o) => o.id === auth.operatorId)?.tradeName ?? '—';
            return (
              <div key={auth.id} className="border border-slate-200 rounded-lg p-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-[#172B3A]">
                      {pat} · {op}
                    </div>
                    <div className="text-xs text-[#64748B]">
                      Protocolo: {auth.requestProtocol ?? '—'} · Senha:{' '}
                      <span className="font-mono">{auth.authorizationPassword ?? 'Aguardando'}</span>{' '}
                      · Validade: {auth.validUntil ?? '—'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge
                      variant={
                        auth.status === 'autorizada'
                          ? 'success'
                          : auth.status === 'parcialmente_autorizada'
                            ? 'warning'
                            : auth.status === 'negada' || auth.status === 'expirada'
                              ? 'danger'
                              : 'info'
                      }
                    >
                      {auth.status}
                    </Badge>
                    {(auth.status === 'solicitada' || auth.status === 'pendente') && (
                      <>
                        <Button size="sm" variant="secondary" onClick={() => handleQuickApprove(auth.id, false)}>
                          <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> Aprovar integral
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => handleQuickApprove(auth.id, true)}>
                          Aprovar parcial
                        </Button>
                      </>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                  {auth.items.map((it) => (
                    <div key={it.id} className="bg-[#F4F7FA] rounded p-2 flex justify-between items-center">
                      <div>
                        <div className="font-medium text-[#172B3A]">
                          {it.procedureNameSnapshot}
                          {it.toothFdi ? ` (Dente ${it.toothFdi})` : ''}
                        </div>
                        <div className="text-[11px] text-[#64748B]">
                          Solic.: {it.requestedQuantity} · Autoriz.: {it.authorizedQuantity} · Utiliz.:{' '}
                          {it.usedQuantity} · Disp.: {Math.max(0, it.authorizedQuantity - it.usedQuantity)}
                        </div>
                      </div>
                      <Badge variant={it.status === 'autorizado' ? 'success' : it.status === 'negado' ? 'danger' : 'warning'}>
                        {it.status}
                      </Badge>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
