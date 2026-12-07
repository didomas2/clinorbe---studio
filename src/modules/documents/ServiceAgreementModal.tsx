import React, { useEffect, useMemo, useState } from 'react';
import { FileCheck2, Lock, Save } from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { InputField, SelectField } from '@/src/components/ui/FormFields';
import { Modal } from '@/src/components/ui/Modal';
import {
  buildServiceAgreementSnapshotFromBudget,
  buildServiceAgreementSummaryTableHtml,
  resolveDocumentDynamicFields,
} from '@/src/domain/documentTemplateRules';
import { formatCentsBRL } from '@/src/domain/financialMath';
import { getTodayIsoDate } from '@/src/lib/date';
import { documentCenterService } from '@/src/services/documentCenterService';
import {
  DEMO_DOCUMENT_DISCLAIMER,
  DOCUMENT_SUBTYPE_LABELS,
  type Budget,
  type Clinic,
  type DocumentSubtype,
  type DocumentTemplate,
  type EntityId,
  type Organization,
  type Patient,
  type Professional,
  type ServiceLocation,
  type TreatmentPlan,
} from '@/src/types/models';
import { RichDocumentEditor } from './RichDocumentEditor';

const AGREEMENT_SUBTYPES: readonly DocumentSubtype[] = [
  'contrato_servicos_medicos',
  'contrato_tratamento_odontologico',
  'contrato_implantodontia',
  'contrato_ortodontia',
  'contrato_cirurgia',
  'contrato_multidisciplinar',
  'aditivo_contratual',
  'termo_renegociacao',
  'termo_distrato',
];

interface ServiceAgreementModalProps {
  open: boolean;
  onClose: () => void;
  defaultPatientId?: EntityId;
  defaultBudgetId?: EntityId;
  defaultProfessionalId: EntityId;
  organization: Organization;
  clinic: Clinic;
  patients: readonly Patient[];
  professionals: readonly Professional[];
  budgets: readonly Budget[];
  treatmentPlans: readonly TreatmentPlan[];
  serviceLocations: readonly ServiceLocation[];
  templates: readonly DocumentTemplate[];
  canFinalize: boolean;
  onCreated: (message: string) => Promise<void>;
}

export function ServiceAgreementModal({
  open,
  onClose,
  defaultPatientId,
  defaultBudgetId,
  defaultProfessionalId,
  organization,
  clinic,
  patients,
  professionals,
  budgets,
  treatmentPlans,
  serviceLocations,
  templates,
  canFinalize,
  onCreated,
}: ServiceAgreementModalProps) {
  const [patientId, setPatientId] = useState<EntityId>('');
  const [professionalId, setProfessionalId] = useState<EntityId>('');
  const [providerKind, setProviderKind] = useState<'independent_professional' | 'clinic_organization'>(
    'clinic_organization'
  );
  const [serviceLocationId, setServiceLocationId] = useState('');
  const [attendanceLocationOwnerOverride, setAttendanceLocationOwnerOverride] = useState('');
  const [subtype, setSubtype] = useState<DocumentSubtype>('contrato_tratamento_odontologico');
  const [templateId, setTemplateId] = useState('');
  const [title, setTitle] = useState('');

  // Responsáveis separados (legal e financeiro)
  const [legalGuardianName, setLegalGuardianName] = useState('');
  const [legalGuardianContact, setLegalGuardianContact] = useState('');
  const [financialGuardianName, setFinancialGuardianName] = useState('');
  const [financialGuardianContact, setFinancialGuardianContact] = useState('');
  const [financialGuardianRelation, setFinancialGuardianRelation] = useState('');
  const [financialGuardianDocumentDemo, setFinancialGuardianDocumentDemo] = useState('');

  // Integração com orçamento aceito / plano de tratamento (incluindo aceite parcial)
  const [budgetId, setBudgetId] = useState('');
  const [treatmentPlanId, setTreatmentPlanId] = useState('');
  const [selectedBudgetItemIds, setSelectedBudgetItemIds] = useState<string[]>([]);

  // Condições financeiras e cláusulas (somente documental — nunca cria contas a receber!)
  const [extraDiscountReais, setExtraDiscountReais] = useState('0');
  const [initialPaymentReais, setInitialPaymentReais] = useState('0');
  const [installmentCount, setInstallmentCount] = useState('1');
  const [firstDueDate, setFirstDueDate] = useState(getTodayIsoDate());
  const [effectiveStartDate, setEffectiveStartDate] = useState(getTodayIsoDate());
  const [effectiveEndDate, setEffectiveEndDate] = useState('');
  const [paymentConditionsSummary, setPaymentConditionsSummary] = useState('');
  const [customClauses, setCustomClauses] = useState('');

  // Texto editável da minuta (substituível por minuta jurídica própria)
  const [headerHtml, setHeaderHtml] = useState(
    '<p data-align="center"><strong>{{clinica.nome}}</strong> — {{organizacao.nome}}</p><hr />'
  );
  const [bodyHtml, setBodyHtml] = useState('');
  const [footerHtml, setFooterHtml] = useState(
    '<hr /><p data-align="center"><em>Minuta contratual ilustrativa substituível. Sem validade jurídica homologada.</em></p>'
  );
  const [showLogo, setShowLogo] = useState(true);
  const [logoLabel, setLogoLabel] = useState(clinic.tradeName || clinic.name);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const agreementTemplates = useMemo(
    () => templates.filter((t) => t.active && t.category === 'service_agreement'),
    [templates]
  );

  useEffect(() => {
    if (!open) return;
    setError(null);
    const initialBudget = defaultBudgetId
      ? budgets.find((b) => b.id === defaultBudgetId)
      : undefined;
    const initPatient =
      initialBudget?.patientId ??
      (defaultPatientId && patients.some((p) => p.id === defaultPatientId)
        ? defaultPatientId
        : patients.find((p) => p.status === 'active')?.id ?? patients[0]?.id ?? '');
    const initProf =
      initialBudget?.professionalId ??
      (defaultProfessionalId && professionals.some((p) => p.id === defaultProfessionalId)
        ? defaultProfessionalId
        : professionals[0]?.id ?? '');
    const patientObj = patients.find((p) => p.id === initPatient);

    setPatientId(initPatient);
    setProfessionalId(initProf);
    setProviderKind('clinic_organization');
    setServiceLocationId(serviceLocations[0]?.id ?? '');
    setAttendanceLocationOwnerOverride(organization.name);
    setSubtype('contrato_tratamento_odontologico');
    const firstTpl = agreementTemplates[0];
    setTemplateId(firstTpl?.id ?? '');
    setTitle(firstTpl?.name ?? 'Contrato de Prestação de Serviços (Minuta Ilustrativa)');
    setHeaderHtml(firstTpl?.headerHtml ?? '<p data-align="center"><strong>{{clinica.nome}}</strong></p><hr />');
    setBodyHtml(firstTpl?.bodyHtml ?? '');
    setFooterHtml(
      firstTpl?.footerHtml ??
        '<hr /><p data-align="center"><em>Minuta ilustrativa substituível — sem validade jurídica homologada.</em></p>'
    );
    setLegalGuardianName(initialBudget?.legalGuardianName ?? patientObj?.guardianName ?? '');
    setLegalGuardianContact(initialBudget?.legalGuardianContact ?? patientObj?.guardianContact ?? '');
    setFinancialGuardianName(initialBudget?.financialResponsibleName ?? '');
    setFinancialGuardianContact(initialBudget?.financialResponsibleContact ?? '');
    setFinancialGuardianRelation(initialBudget?.financialResponsibleRelation ?? '');
    setFinancialGuardianDocumentDemo(initialBudget?.financialResponsibleDocumentDemo ?? '');
    const isInitialAccepted =
      initialBudget?.status === 'aceito' && !initialBudget?.supersededByBudgetId;
    setBudgetId(isInitialAccepted ? initialBudget.id : '');
    setTreatmentPlanId(initialBudget?.treatmentPlanId ?? '');
    setSelectedBudgetItemIds(
      isInitialAccepted
        ? initialBudget.acceptedItemIds && initialBudget.acceptedItemIds.length > 0
          ? [...initialBudget.acceptedItemIds]
          : initialBudget.items.map((i) => i.id)
        : []
    );
    setExtraDiscountReais('0');
    setInitialPaymentReais('0');
    setInstallmentCount('1');
    setFirstDueDate(getTodayIsoDate());
    setEffectiveStartDate(getTodayIsoDate());
    setEffectiveEndDate('');
    setPaymentConditionsSummary('');
    setCustomClauses('');
    setShowLogo(true);
    setLogoLabel(clinic.tradeName || clinic.name);
  }, [
    open,
    defaultPatientId,
    defaultBudgetId,
    defaultProfessionalId,
    patients,
    professionals,
    budgets,
    serviceLocations,
    agreementTemplates,
    organization.name,
    clinic.name,
    clinic.tradeName,
  ]);

  const patientAcceptedBudgets = useMemo(
    () =>
      patientId
        ? budgets.filter(
            (b) => b.patientId === patientId && b.status === 'aceito' && !b.supersededByBudgetId
          )
        : [],
    [budgets, patientId]
  );

  const patientPlans = useMemo(
    () => (patientId ? treatmentPlans.filter((p) => p.patientId === patientId) : []),
    [treatmentPlans, patientId]
  );

  const selectedBudget = useMemo(
    () => patientAcceptedBudgets.find((b) => b.id === budgetId),
    [patientAcceptedBudgets, budgetId]
  );

  const handleSelectBudget = (nextBudgetId: string) => {
    setBudgetId(nextBudgetId);
    const found = patientAcceptedBudgets.find((b) => b.id === nextBudgetId);
    if (found) {
      setSelectedBudgetItemIds(
        found.acceptedItemIds && found.acceptedItemIds.length > 0
          ? [...found.acceptedItemIds]
          : found.items.map((i) => i.id)
      );
      if (found.treatmentPlanId) setTreatmentPlanId(found.treatmentPlanId);
      if (found.legalGuardianName && !legalGuardianName) {
        setLegalGuardianName(found.legalGuardianName);
      }
      if (found.legalGuardianContact && !legalGuardianContact) {
        setLegalGuardianContact(found.legalGuardianContact);
      }
      if (found.financialResponsibleName) {
        setFinancialGuardianName(found.financialResponsibleName);
      }
      if (found.financialResponsibleContact) {
        setFinancialGuardianContact(found.financialResponsibleContact);
      }
      if (found.financialResponsibleRelation) {
        setFinancialGuardianRelation(found.financialResponsibleRelation);
      }
      if (found.financialResponsibleDocumentDemo) {
        setFinancialGuardianDocumentDemo(found.financialResponsibleDocumentDemo);
      }
    } else {
      setSelectedBudgetItemIds([]);
    }
  };

  const handleToggleBudgetItem = (itemId: string) => {
    if (
      selectedBudget?.acceptedItemIds &&
      selectedBudget.acceptedItemIds.length > 0 &&
      !selectedBudget.acceptedItemIds.includes(itemId)
    ) {
      return;
    }
    setSelectedBudgetItemIds((prev) =>
      prev.includes(itemId) ? prev.filter((id) => id !== itemId) : [...prev, itemId]
    );
  };

  const handleApplyTemplate = (tplId: string) => {
    setTemplateId(tplId);
    const tpl = agreementTemplates.find((t) => t.id === tplId);
    if (!tpl) return;
    setSubtype(tpl.subtype);
    setTitle(tpl.name);
    setHeaderHtml(tpl.headerHtml);
    setBodyHtml(tpl.bodyHtml);
    setFooterHtml(tpl.footerHtml);
  };

  const previewSnapshotResult = useMemo(() => {
    const patient = patients.find((p) => p.id === patientId);
    const professional = professionals.find((p) => p.id === professionalId);
    if (!patient || !professional) return null;
    const plan = patientPlans.find((p) => p.id === treatmentPlanId);
    const loc = serviceLocations.find((l) => l.id === serviceLocationId);

    return buildServiceAgreementSnapshotFromBudget({
      providerKind,
      professional,
      clinic,
      organization,
      patient,
      serviceLocation: loc,
      attendanceLocationOwnerOverride: attendanceLocationOwnerOverride || undefined,
      legalGuardianName: legalGuardianName || undefined,
      legalGuardianContact: legalGuardianContact || undefined,
      financialGuardianName: financialGuardianName || undefined,
      financialGuardianContact: financialGuardianContact || undefined,
      financialGuardianRelation: financialGuardianRelation || undefined,
      financialGuardianDocumentDemo: financialGuardianDocumentDemo || undefined,
      budget: selectedBudget,
      treatmentPlan: plan,
      selectedBudgetItemIds: selectedBudget ? selectedBudgetItemIds : undefined,
      extraDiscountCents: Math.round((Number(extraDiscountReais) || 0) * 100),
      initialPaymentCents: Math.round((Number(initialPaymentReais) || 0) * 100),
      installmentCount: Math.max(1, Number(installmentCount) || 1),
      firstDueDate,
      paymentConditionsSummary,
      customClauses,
      effectiveStartDate,
      effectiveEndDate: effectiveEndDate || undefined,
    });
  }, [
    patients,
    patientId,
    professionals,
    professionalId,
    patientPlans,
    treatmentPlanId,
    serviceLocations,
    serviceLocationId,
    providerKind,
    clinic,
    organization,
    attendanceLocationOwnerOverride,
    legalGuardianName,
    legalGuardianContact,
    financialGuardianName,
    financialGuardianContact,
    financialGuardianRelation,
    financialGuardianDocumentDemo,
    selectedBudget,
    selectedBudgetItemIds,
    extraDiscountReais,
    initialPaymentReais,
    installmentCount,
    firstDueDate,
    paymentConditionsSummary,
    customClauses,
    effectiveStartDate,
    effectiveEndDate,
  ]);

  const resolvedPreview = useMemo(() => {
    const patient = patients.find((p) => p.id === patientId);
    const professional = professionals.find((p) => p.id === professionalId);
    const plan = patientPlans.find((p) => p.id === treatmentPlanId);
    const loc = serviceLocations.find((l) => l.id === serviceLocationId);
    const snapshot = previewSnapshotResult?.snapshot;
    const combinedBody = snapshot
      ? `${bodyHtml}\n${buildServiceAgreementSummaryTableHtml(snapshot)}`
      : bodyHtml;

    return resolveDocumentDynamicFields({
      headerHtml,
      bodyHtml: combinedBody,
      footerHtml,
      context: {
        organization,
        clinic,
        patient,
        professional,
        budget: selectedBudget,
        treatmentPlan: plan,
        serviceLocation: loc,
        serviceAgreement: snapshot,
      },
    });
  }, [
    patients,
    patientId,
    professionals,
    professionalId,
    patientPlans,
    treatmentPlanId,
    serviceLocations,
    serviceLocationId,
    previewSnapshotResult,
    bodyHtml,
    headerHtml,
    footerHtml,
    organization,
    clinic,
    selectedBudget,
  ]);

  const handleSubmit = async (finalize: boolean) => {
    if (!patientId || !professionalId) {
      setError('Selecione o paciente e o profissional responsável.');
      return;
    }
    if (!title.trim()) {
      setError('Informe o título do contrato.');
      return;
    }
    if (selectedBudget && selectedBudgetItemIds.length === 0) {
      setError('Selecione ao menos um procedimento aceito do orçamento.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await documentCenterService.createServiceAgreementFromBudget({
        patientId,
        professionalId,
        templateId: templateId || undefined,
        subtype,
        title: title.trim(),
        providerKind,
        serviceLocationId: serviceLocationId || undefined,
        attendanceLocationOwnerOverride: attendanceLocationOwnerOverride || undefined,
        legalGuardianName: legalGuardianName || undefined,
        legalGuardianContact: legalGuardianContact || undefined,
        financialGuardianName: financialGuardianName || undefined,
        financialGuardianDocumentDemo: financialGuardianDocumentDemo || undefined,
        financialGuardianContact: financialGuardianContact || undefined,
        financialGuardianRelation: financialGuardianRelation || undefined,
        budgetId: selectedBudget?.id,
        treatmentPlanId: treatmentPlanId || undefined,
        selectedBudgetItemIds: selectedBudget ? selectedBudgetItemIds : undefined,
        extraDiscountCents: Math.round((Number(extraDiscountReais) || 0) * 100),
        initialPaymentCents: Math.round((Number(initialPaymentReais) || 0) * 100),
        installmentCount: Math.max(1, Number(installmentCount) || 1),
        firstDueDate,
        paymentConditionsSummary,
        customClauses,
        effectiveStartDate,
        effectiveEndDate: effectiveEndDate || undefined,
        headerHtml,
        bodyHtml,
        footerHtml,
        showOrganizationLogo: showLogo,
        logoLabel,
        finalize,
      });

      if (!res.ok) {
        setError(res.error ?? 'Não foi possível criar o contrato ilustrativo.');
        return;
      }

      await onCreated(
        finalize
          ? 'Contrato ilustrativo finalizado com snapshot congelado (nenhum título financeiro foi gerado automaticamente).'
          : 'Rascunho de contrato ilustrativo salvo com sucesso.'
      );
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title="Novo contrato de prestação de serviços (Minuta Ilustrativa)"
      subtitle="Integrado a orçamentos aceitos (total ou parcial) e planos de tratamento. Não gera títulos financeiros automaticamente."
    >
      <div className="space-y-4">
        <div className="rounded-lg border border-amber-200 bg-amber-50/80 px-3.5 py-2 text-xs text-amber-900">
          {DEMO_DOCUMENT_DISCLAIMER} Todos os modelos contratuais são ilustrativos e devem ser
          substituídos por minuta jurídica própria. Criar ou finalizar um contrato nunca gera contas
          a receber duplicadas nem altera o módulo Financeiro.
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-800"
          >
            {error}
          </div>
        )}

        {/* Partes e Prestador vs. Local Físico */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <SelectField
            label="Paciente"
            required
            value={patientId}
            onChange={(e) => {
              const nextId = e.target.value;
              setPatientId(nextId);
              setBudgetId('');
              setTreatmentPlanId('');
              setSelectedBudgetItemIds([]);
              const p = patients.find((item) => item.id === nextId);
              setLegalGuardianName(p?.guardianName ?? '');
              setLegalGuardianContact(p?.guardianContact ?? '');
            }}
          >
            <option value="">Selecione...</option>
            {patients.map((p) => (
              <option key={p.id} value={p.id}>
                {p.fullName} ({p.internalCode})
              </option>
            ))}
          </SelectField>

          <SelectField
            label="Profissional vinculado"
            required
            value={professionalId}
            onChange={(e) => setProfessionalId(e.target.value)}
          >
            <option value="">Selecione...</option>
            {professionals.map((prof) => (
              <option key={prof.id} value={prof.id}>
                {prof.name} ({prof.council} {prof.registrationNumber})
              </option>
            ))}
          </SelectField>

          <SelectField
            label="Prestador de serviços contratado"
            value={providerKind}
            onChange={(e) =>
              setProviderKind(
                e.target.value as 'independent_professional' | 'clinic_organization'
              )
            }
          >
            <option value="clinic_organization">Clínica / Organização de saúde</option>
            <option value="independent_professional">
              Profissional autônomo (distinto do titular do local)
            </option>
          </SelectField>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <SelectField
            label="Local físico de atendimento"
            value={serviceLocationId}
            onChange={(e) => setServiceLocationId(e.target.value)}
          >
            <option value="">{clinic.tradeName || clinic.name} (Unidade padrão)</option>
            {serviceLocations.map((loc) => (
              <option key={loc.id} value={loc.id}>
                {loc.name}
              </option>
            ))}
          </SelectField>

          <InputField
            label="Titular / proprietário do local físico de atendimento"
            value={attendanceLocationOwnerOverride}
            onChange={(e) => setAttendanceLocationOwnerOverride(e.target.value)}
            placeholder="Ex.: Organização proprietária do espaço físico"
          />
        </div>

        {/* Responsável Legal vs. Responsável Financeiro */}
        <div className="rounded-lg border border-slate-200 bg-[#F4F7FA]/60 p-3 space-y-2.5">
          <div className="text-xs font-semibold text-[#142D40]">
            Responsáveis (separação entre responsável legal e responsável financeiro)
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5">
            <InputField
              label="Responsável legal (nome)"
              value={legalGuardianName}
              onChange={(e) => setLegalGuardianName(e.target.value)}
              placeholder="Opcional"
            />
            <InputField
              label="Contato resp. legal"
              value={legalGuardianContact}
              onChange={(e) => setLegalGuardianContact(e.target.value)}
              placeholder="Telefone / e-mail demo"
            />
            <InputField
              label="Responsável financeiro (nome)"
              value={financialGuardianName}
              onChange={(e) => setFinancialGuardianName(e.target.value)}
              placeholder="Quando distinto do paciente"
            />
            <InputField
              label="Contato / vínculo financeiro"
              value={financialGuardianContact}
              onChange={(e) => setFinancialGuardianContact(e.target.value)}
              placeholder="Telefone / relação"
            />
          </div>
        </div>

        {/* Modelo e Orçamento Aceito / Plano de Tratamento */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <SelectField
            label="Modelo ilustrativo"
            value={templateId}
            onChange={(e) => handleApplyTemplate(e.target.value)}
          >
            <option value="">Selecionar minuta ilustrativa...</option>
            {agreementTemplates.map((tpl) => (
              <option key={tpl.id} value={tpl.id}>
                {tpl.name} (v{tpl.versionNumber})
              </option>
            ))}
          </SelectField>

          <SelectField
            label="Subtipo contratual"
            value={subtype}
            onChange={(e) => setSubtype(e.target.value as DocumentSubtype)}
          >
            {AGREEMENT_SUBTYPES.map((st) => (
              <option key={st} value={st}>
                {DOCUMENT_SUBTYPE_LABELS[st]}
              </option>
            ))}
          </SelectField>

          <InputField
            label="Título do contrato"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <SelectField
            label="Orçamento aceito vinculado (opcional)"
            value={budgetId}
            onChange={(e) => handleSelectBudget(e.target.value)}
            hint="Apenas orçamentos com situação 'Aceito' podem originar contrato."
          >
            <option value="">Sem orçamento vinculado</option>
            {patientAcceptedBudgets.map((b) => (
              <option key={b.id} value={b.id}>
                {b.code} · {b.title} ({formatCentsBRL(b.netTotalCents)})
              </option>
            ))}
          </SelectField>

          <SelectField
            label="Plano de tratamento vinculado (opcional)"
            value={treatmentPlanId}
            onChange={(e) => setTreatmentPlanId(e.target.value)}
          >
            <option value="">Nenhum plano selecionado</option>
            {patientPlans.map((plan) => (
              <option key={plan.id} value={plan.id}>
                {plan.title}
              </option>
            ))}
          </SelectField>
        </div>

        {/* Seleção de procedimentos (Aceite Parcial) */}
        {selectedBudget && selectedBudget.items.length > 0 && (
          <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#142D40]">
                Procedimentos do orçamento {selectedBudget.code} (permite aceite parcial)
              </span>
              <span className="font-mono tabular-nums text-[#64748B]">
                {selectedBudgetItemIds.length} de {selectedBudget.items.length} selecionados
              </span>
            </div>
            <div className="divide-y divide-slate-100">
              {selectedBudget.items.map((item) => {
                const checked = selectedBudgetItemIds.includes(item.id);
                return (
                  <label
                    key={item.id}
                    className="py-1.5 flex items-center justify-between gap-2 text-xs cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2 text-[#172B3A]">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => handleToggleBudgetItem(item.id)}
                        className="rounded border-slate-300"
                      />
                      <span>
                        {item.nameSnapshot} (qtd. {item.quantity})
                      </span>
                    </span>
                    <span className="font-mono tabular-nums font-medium text-[#142D40]">
                      {formatCentsBRL(item.totalCents)}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {/* Condições Financeiras Documentais */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5">
          <InputField
            label="Desconto adicional (R$)"
            type="number"
            min="0"
            step="0.01"
            value={extraDiscountReais}
            onChange={(e) => setExtraDiscountReais(e.target.value)}
          />
          <InputField
            label="Entrada (R$)"
            type="number"
            min="0"
            step="0.01"
            value={initialPaymentReais}
            onChange={(e) => setInitialPaymentReais(e.target.value)}
          />
          <InputField
            label="Parcelas"
            type="number"
            min="1"
            max="36"
            value={installmentCount}
            onChange={(e) => setInstallmentCount(e.target.value)}
          />
          <InputField
            label="Início da vigência"
            type="date"
            value={effectiveStartDate}
            onChange={(e) => setEffectiveStartDate(e.target.value)}
          />
          <InputField
            label="1º vencimento"
            type="date"
            value={firstDueDate}
            onChange={(e) => setFirstDueDate(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <InputField
            label="Resumo das condições de pagamento (opcional)"
            value={paymentConditionsSummary}
            onChange={(e) => setPaymentConditionsSummary(e.target.value)}
            placeholder="Deixe em branco para gerar resumo automático"
          />
          <InputField
            label="Cláusulas específicas adicionais (substituíveis)"
            value={customClauses}
            onChange={(e) => setCustomClauses(e.target.value)}
            placeholder="Ex.: regras de reagendamento e vigência específicas"
          />
        </div>

        {previewSnapshotResult?.snapshot && (
          <div className="rounded-lg border border-slate-200 bg-[#F4F7FA] px-3.5 py-2 text-xs flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong>Total contratado (snapshot congelado):</strong>{' '}
              <span className="font-mono tabular-nums text-[#142D40] font-semibold">
                {formatCentsBRL(previewSnapshotResult.snapshot.contractedTotalCents)}
              </span>
              {previewSnapshotResult.snapshot.isPartialAcceptance && (
                <span className="ml-2 text-amber-800 font-medium">· Aceite parcial</span>
              )}
            </span>
            <span className="text-[#64748B]">
              Não gera conta a receber automaticamente
            </span>
          </div>
        )}

        <RichDocumentEditor
          headerHtml={headerHtml}
          bodyHtml={bodyHtml}
          footerHtml={footerHtml}
          showOrganizationLogo={showLogo}
          logoLabel={logoLabel}
          organizationName={organization.name}
          onChangeHeaderHtml={setHeaderHtml}
          onChangeBodyHtml={setBodyHtml}
          onChangeFooterHtml={setFooterHtml}
          onChangeShowLogo={setShowLogo}
          onChangeLogoLabel={setLogoLabel}
          resolvedPreview={resolvedPreview}
        />

        <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-slate-200">
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button
            variant="secondary"
            onClick={() => void handleSubmit(false)}
            disabled={submitting}
            icon={<Save className="w-4 h-4" />}
          >
            Salvar rascunho de contrato
          </Button>
          {canFinalize && (
            <Button
              variant="primary"
              onClick={() => void handleSubmit(true)}
              disabled={submitting}
              icon={<Lock className="w-4 h-4" />}
            >
              Finalizar contrato (Demo)
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}
