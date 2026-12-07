import React from 'react';
import { Printer } from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { Modal } from '@/src/components/ui/Modal';
import { buildPatientFacingQuotationView } from '@/src/domain/budgetRules';
import { formatCentsBRL } from '@/src/domain/financialMath';
import { useClinicData } from '@/src/hooks/useClinicData';
import { formatIsoDatePtBr } from '@/src/lib/date';
import { BUDGET_STATUS_LABELS } from '@/src/lib/locale';
import { Budget } from '@/src/types/models';

interface BudgetPrintPreviewProps {
  budget: Budget | null;
  onClose: () => void;
}

export function BudgetPrintPreview({ budget, onClose }: BudgetPrintPreviewProps) {
  const { snapshot } = useClinicData();

  if (!budget || !snapshot) return null;

  const clinic = snapshot.clinic;
  const patient = snapshot.patients.find((p) => p.id === budget.patientId);
  const professional = snapshot.professionals.find((p) => p.id === budget.professionalId);
  const treatmentPlan = budget.treatmentPlanId
    ? snapshot.treatmentPlans.find((tp) => tp.id === budget.treatmentPlanId)
    : undefined;

  // Strictly allowlisted patient-facing projection: never includes internal costs or profit margins
  const view = buildPatientFacingQuotationView({
    budget,
    patient,
    clinic,
    professional,
  });

  return (
    <Modal
      open={Boolean(budget)}
      onClose={onClose}
      title={`Visualização para Impressão — ${view.code} (v${view.versionNumber})`}
      maxWidthClass="max-w-3xl"
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 print:hidden">
          <p className="text-xs text-[#64748B]">
            Utilize a função de impressão do navegador para gerar cópia física ou salvar em PDF local.
          </p>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={onClose}>
              Fechar
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => window.print()}
              icon={<Printer className="w-3.5 h-3.5" />}
            >
              Imprimir orçamento
            </Button>
          </div>
        </div>

        {/* Printable Commercial Sheet (Patient-Facing Safe Projection) */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5 text-[#172B3A]">
          {/* Stamp */}
          <div className="bg-amber-50 border border-amber-300 rounded-lg px-3 py-2 text-[11px] font-semibold text-amber-950 text-center">
            DOCUMENTO DEMONSTRATIVO — ORÇAMENTO COMERCIAL SEM VALIDADE FISCAL, CONTÁBIL OU CONTRATUAL
          </div>

          {/* Clinic & Budget Header */}
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b border-slate-200">
            <div className="space-y-0.5">
              <h2 className="text-base font-bold text-[#142D40]">{view.clinicName}</h2>
              {view.clinicAddress && <p className="text-xs text-[#64748B]">{view.clinicAddress}</p>}
              <p className="text-xs text-[#64748B] font-mono tabular-nums">
                {[view.clinicPhone, view.clinicEmail].filter(Boolean).join(' · ')}
              </p>
            </div>
            <div className="text-left sm:text-right space-y-0.5">
              <div className="text-sm font-bold font-mono tabular-nums text-[#142D40]">
                Orçamento {view.code} · v{view.versionNumber}
              </div>
              <div className="text-xs text-[#64748B]">
                Situação:{' '}
                <strong className="text-[#172B3A]">
                  {BUDGET_STATUS_LABELS[view.status] ?? view.status}
                </strong>
              </div>
              <div className="text-xs text-[#64748B] font-mono tabular-nums">
                Emissão: {formatIsoDatePtBr(view.issueDate)}
                {view.validUntil ? ` · Validade: ${formatIsoDatePtBr(view.validUntil)}` : ''}
              </div>
            </div>
          </div>

          {/* Patient & Professional Metadata */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-[#F4F7FA] border border-slate-200 rounded-lg p-3.5 text-xs">
            <div className="space-y-0.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                Paciente
              </div>
              <div className="font-semibold text-[#142D40]">{view.patientName}</div>
              {view.patientCode && (
                <div className="text-[#64748B] font-mono tabular-nums">
                  {view.patientCode}
                  {patient?.phone ? ` · ${patient.phone}` : ''}
                </div>
              )}
            </div>
            <div className="space-y-0.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                Profissional Responsável
              </div>
              <div className="font-semibold text-[#142D40]">{view.professionalName}</div>
              {view.professionalRegistration && (
                <div className="text-[#64748B]">
                  {professional?.specialty ? `${professional.specialty} · ` : ''}
                  {view.professionalRegistration}
                </div>
              )}
              {treatmentPlan && (
                <div className="text-[#24677D]">Plano vinculado: {treatmentPlan.title}</div>
              )}
            </div>
          </div>

          {/* Distinct Legal Guardian vs. Financial Responsible */}
          {(view.legalGuardian || view.financialResponsible) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border border-slate-200 rounded-lg p-3 text-xs">
              {view.legalGuardian && (
                <div className="space-y-0.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                    Responsável Legal
                  </div>
                  <div className="font-medium text-[#172B3A]">{view.legalGuardian.name}</div>
                  {view.legalGuardian.contact && (
                    <div className="text-[#64748B]">{view.legalGuardian.contact}</div>
                  )}
                </div>
              )}
              {view.financialResponsible && (
                <div className="space-y-0.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                    Responsável Financeiro
                  </div>
                  <div className="font-medium text-[#172B3A]">
                    {view.financialResponsible.name}
                    {view.financialResponsible.relation
                      ? ` (${view.financialResponsible.relation})`
                      : ''}
                  </div>
                  {view.financialResponsible.contact && (
                    <div className="text-[#64748B]">{view.financialResponsible.contact}</div>
                  )}
                </div>
              )}
            </div>
          )}

          <div>
            <h3 className="text-sm font-semibold text-[#142D40] mb-2">{view.title}</h3>
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#F4F7FA] border-b border-slate-200 text-[11px] font-semibold text-[#64748B]">
                    <th className="py-2 px-3">Procedimento / Item</th>
                    <th className="py-2 px-3 text-center">Qtd.</th>
                    <th className="py-2 px-3 text-right">Valor unit.</th>
                    <th className="py-2 px-3 text-right">Desconto</th>
                    <th className="py-2 px-3 text-right">Subtotal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {view.items.map((item) => (
                    <tr
                      key={item.id}
                      className={item.acceptanceStatus === 'recusado' ? 'opacity-50 line-through' : ''}
                    >
                      <td className="py-2 px-3">
                        <div className="font-medium text-[#172B3A]">
                          {item.procedureCodeSnapshot ? `${item.procedureCodeSnapshot} — ` : ''}
                          {item.nameSnapshot}
                        </div>
                        <div className="text-[11px] text-[#64748B] flex flex-wrap gap-2">
                          {item.specialtySnapshot && <span>{item.specialtySnapshot}</span>}
                          {item.phaseName && <span>Fase: {item.phaseName}</span>}
                          {item.teeth && item.teeth.length > 0 && (
                            <span>Dente(s): {item.teeth.join(', ')}</span>
                          )}
                          {item.anatomicalRegion && <span>Região: {item.anatomicalRegion}</span>}
                          {item.acceptanceStatus === 'aceito' && (
                            <span className="text-emerald-700 font-semibold">Aceito</span>
                          )}
                          {item.acceptanceStatus === 'recusado' && (
                            <span className="text-slate-500">Não incluído no aceite</span>
                          )}
                        </div>
                        {item.notes && (
                          <div className="text-[11px] text-[#64748B] italic">{item.notes}</div>
                        )}
                      </td>
                      <td className="py-2 px-3 text-center font-mono tabular-nums">
                        {item.quantity}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatCentsBRL(item.unitPriceCents)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap text-[#64748B]">
                        {item.discountCents > 0 ? `-${formatCentsBRL(item.discountCents)}` : '—'}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-[#142D40] whitespace-nowrap">
                        {formatCentsBRL(item.totalCents)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Totals & Payment terms */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start pt-2">
            <div className="space-y-2 text-xs">
              {view.suggestedPaymentSummary && (
                <div className="bg-[#F4F7FA] border border-slate-200 rounded-lg p-3">
                  <div className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wide">
                    Condição de pagamento sugerida
                  </div>
                  <p className="text-[#172B3A] mt-0.5">{view.suggestedPaymentSummary}</p>
                </div>
              )}
              {view.notes && (
                <div className="bg-[#F4F7FA] border border-slate-200 rounded-lg p-3">
                  <div className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wide">
                    Observações comerciais
                  </div>
                  <p className="text-[#172B3A] mt-0.5 whitespace-pre-wrap">{view.notes}</p>
                </div>
              )}
            </div>

            <div className="border border-slate-200 rounded-lg p-3.5 space-y-1.5 text-xs">
              <div className="flex items-center justify-between text-[#64748B]">
                <span>Subtotal bruto dos itens</span>
                <span className="font-mono tabular-nums">{formatCentsBRL(view.subtotalCents)}</span>
              </div>
              <div className="flex items-center justify-between text-[#64748B]">
                <span>Descontos nos itens</span>
                <span className="font-mono tabular-nums">
                  {view.itemDiscountsTotalCents > 0
                    ? `-${formatCentsBRL(view.itemDiscountsTotalCents)}`
                    : formatCentsBRL(0)}
                </span>
              </div>
              <div className="flex items-center justify-between text-[#64748B]">
                <span>Desconto global</span>
                <span className="font-mono tabular-nums">
                  {view.globalDiscountCents > 0
                    ? `-${formatCentsBRL(view.globalDiscountCents)}`
                    : formatCentsBRL(0)}
                </span>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-slate-200 text-sm font-bold text-[#142D40]">
                <span>Valor líquido proposto</span>
                <span className="font-mono tabular-nums">{formatCentsBRL(view.netTotalCents)}</span>
              </div>
              {view.partialAcceptance && view.acceptedTotalCents !== undefined && (
                <div className="flex items-center justify-between pt-1.5 border-t border-emerald-200 text-sm font-bold text-emerald-800">
                  <span>Valor líquido aceito (parcial)</span>
                  <span className="font-mono tabular-nums">
                    {formatCentsBRL(view.acceptedTotalCents)}
                  </span>
                </div>
              )}
            </div>
          </div>

          <p className="text-[11px] text-[#64748B] pt-2 border-t border-slate-100">
            Aviso demonstrativo: o status &ldquo;Aceito (comercial demo)&rdquo; não constitui assinatura
            digital legal, consentimento informado assinado ou comprovante de recebimento em caixa.
          </p>
        </div>
      </div>
    </Modal>
  );
}

