import React, { useEffect, useMemo, useState } from 'react';
import { Lock, Save, ShieldCheck } from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { InputField, SelectField } from '@/src/components/ui/FormFields';
import { Modal } from '@/src/components/ui/Modal';
import { extractPlainTextFromHtml } from '@/src/domain/documentSanitizer';
import {
  buildConsentDocumentHtml,
  inferLegacyDocumentType,
  resolveAuthorizationScopeForCategory,
  resolveDocumentDynamicFields,
} from '@/src/domain/documentTemplateRules';
import { documentCenterService } from '@/src/services/documentCenterService';
import {
  AUTHORIZATION_SCOPE_LABELS,
  DEMO_DOCUMENT_DISCLAIMER,
  DOCUMENT_SUBTYPE_LABELS,
  type Clinic,
  type ConsentStructuredSections,
  type DocumentCategory,
  type DocumentSubtype,
  type DocumentTemplate,
  type EntityId,
  type ImageUseAuthorizationDetails,
  type Organization,
  type Patient,
  type Professional,
  type SurgicalCase,
  type TreatmentPlan,
} from '@/src/types/models';
import { SafeDocumentRenderer } from './SafeDocumentRenderer';

const CONSENT_CATEGORIES: readonly { category: DocumentCategory; label: string }[] = [
  { category: 'informed_consent', label: 'Consentimento informado clínico (TCLE)' },
  { category: 'image_use_authorization', label: 'Autorização independente de uso de imagem' },
  { category: 'administrative_authorization', label: 'Autorização administrativa independente' },
  { category: 'communication_preference', label: 'Preferências de comunicação (independente)' },
  { category: 'data_processing_authorization', label: 'Autorização de tratamento de dados (demo)' },
];

const SUBTYPES_FOR_CONSENT_CATEGORY: Record<string, DocumentSubtype[]> = {
  informed_consent: [
    'consentimento_odontologico',
    'consentimento_implante',
    'consentimento_enxerto_osseo',
    'consentimento_extracao',
    'consentimento_terceiro_molar',
    'consentimento_bucomaxilofacial',
    'consentimento_dtm',
    'consentimento_medico',
    'consentimento_pediatrico',
    'consentimento_personalizado',
  ],
  image_use_authorization: ['autorizacao_uso_imagem'],
  administrative_authorization: ['autorizacao_administrativa'],
  communication_preference: ['preferencia_comunicacao'],
  data_processing_authorization: ['autorizacao_tratamento_dados'],
};

interface ConsentComposerModalProps {
  open: boolean;
  onClose: () => void;
  defaultPatientId?: EntityId;
  defaultSurgicalCaseId?: EntityId;
  defaultProfessionalId: EntityId;
  organization: Organization;
  clinic: Clinic;
  patients: readonly Patient[];
  professionals: readonly Professional[];
  treatmentPlans: readonly TreatmentPlan[];
  surgicalCases: readonly SurgicalCase[];
  templates: readonly DocumentTemplate[];
  canFinalize: boolean;
  onCreated: (message: string) => Promise<void>;
}

const EMPTY_SECTIONS: ConsentStructuredSections = {
  proposedProcedure: '',
  objectives: '',
  expectedBenefits: '',
  disclosedRisks: '',
  alternatives: '',
  limitations: '',
  instructions: '',
  signaturePlaceholders:
    'Paciente / Responsável legal: ______________________________ | Profissional ({{profissional.nome}} — {{profissional.conselho}} {{profissional.registro}}): ______________________________ | Data: {{data.hoje}}',
};

export function ConsentComposerModal({
  open,
  onClose,
  defaultPatientId,
  defaultSurgicalCaseId,
  defaultProfessionalId,
  organization,
  clinic,
  patients,
  professionals,
  treatmentPlans,
  surgicalCases,
  templates,
  canFinalize,
  onCreated,
}: ConsentComposerModalProps) {
  const [category, setCategory] = useState<DocumentCategory>('informed_consent');
  const [subtype, setSubtype] = useState<DocumentSubtype>('consentimento_odontologico');
  const [templateId, setTemplateId] = useState('');
  const [patientId, setPatientId] = useState<EntityId>('');
  const [professionalId, setProfessionalId] = useState<EntityId>('');
  const [treatmentPlanId, setTreatmentPlanId] = useState('');
  const [surgicalCaseId, setSurgicalCaseId] = useState('');
  const [title, setTitle] = useState('');
  const [sections, setSections] = useState<ConsentStructuredSections>(EMPTY_SECTIONS);
  const [imageUseDetails, setImageUseDetails] = useState<ImageUseAuthorizationDetails>({
    internalClinicalRecord: true,
    scientificEducation: false,
    institutionalCommunication: false,
    anonymizedOnly: true,
    notes: '',
  });
  const [professionalReviewed, setProfessionalReviewed] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const categoryTemplates = useMemo(
    () => templates.filter((t) => t.active && t.category === category),
    [templates, category]
  );

  useEffect(() => {
    if (!open) return;
    setError(null);
    const linkedCase = defaultSurgicalCaseId
      ? surgicalCases.find((c) => c.id === defaultSurgicalCaseId)
      : undefined;
    const initPatient =
      linkedCase?.patientId ??
      (defaultPatientId && patients.some((p) => p.id === defaultPatientId)
        ? defaultPatientId
        : patients.find((p) => p.status === 'active')?.id ?? patients[0]?.id ?? '');
    const initProf =
      linkedCase?.responsibleProfessionalId ??
      (defaultProfessionalId && professionals.some((p) => p.id === defaultProfessionalId)
        ? defaultProfessionalId
        : professionals[0]?.id ?? '');

    setCategory('informed_consent');
    setSubtype('consentimento_odontologico');
    setPatientId(initPatient);
    setProfessionalId(initProf);
    setTreatmentPlanId(linkedCase?.treatmentPlanId ?? '');
    setSurgicalCaseId(linkedCase?.id ?? '');
    setTemplateId('');
    setTitle(
      linkedCase
        ? `TCLE — ${linkedCase.primaryProcedureNameSnapshot} (Editável Demo)`
        : 'Termo de Consentimento Informado (Editável Demo)'
    );
    setSections({
      ...EMPTY_SECTIONS,
      proposedProcedure: linkedCase?.primaryProcedureNameSnapshot ?? '',
    });
    setImageUseDetails({
      internalClinicalRecord: true,
      scientificEducation: false,
      institutionalCommunication: false,
      anonymizedOnly: true,
      notes: '',
    });
    setProfessionalReviewed(false);
    setShowPreview(false);
  }, [open, defaultPatientId, defaultSurgicalCaseId, defaultProfessionalId, patients, professionals, surgicalCases]);

  const patientPlans = useMemo(
    () => (patientId ? treatmentPlans.filter((p) => p.patientId === patientId) : []),
    [treatmentPlans, patientId]
  );

  const patientCases = useMemo(
    () => (patientId ? surgicalCases.filter((c) => c.patientId === patientId) : []),
    [surgicalCases, patientId]
  );

  const handleCategoryChange = (nextCategory: DocumentCategory) => {
    setCategory(nextCategory);
    const nextSubtypes = SUBTYPES_FOR_CONSENT_CATEGORY[nextCategory] ?? ['consentimento_personalizado'];
    setSubtype(nextSubtypes[0]);
    setTemplateId('');
    setTitle(DOCUMENT_SUBTYPE_LABELS[nextSubtypes[0]]);
    setProfessionalReviewed(false);
  };

  const handleApplyTemplate = (tplId: string) => {
    setTemplateId(tplId);
    const tpl = categoryTemplates.find((t) => t.id === tplId);
    if (!tpl) return;
    setSubtype(tpl.subtype);
    setTitle(tpl.name);
    if (tpl.consentSections) {
      setSections({ ...tpl.consentSections });
    }
    setProfessionalReviewed(false);
  };

  const authorizationScope = resolveAuthorizationScopeForCategory(category) ?? 'clinical_informed_consent';

  const generatedBodyHtml = useMemo(
    () =>
      buildConsentDocumentHtml({
        title: title.trim() || DOCUMENT_SUBTYPE_LABELS[subtype],
        scope: authorizationScope,
        sections,
        imageUseDetails: category === 'image_use_authorization' ? imageUseDetails : undefined,
      }),
    [title, subtype, authorizationScope, sections, category, imageUseDetails]
  );

  const resolvedPreview = useMemo(() => {
    const patient = patients.find((p) => p.id === patientId);
    const professional = professionals.find((p) => p.id === professionalId);
    const plan = patientPlans.find((p) => p.id === treatmentPlanId);
    return resolveDocumentDynamicFields({
      headerHtml: '<p data-align="center"><strong>{{clinica.nome}}</strong> — {{organizacao.nome}}</p><hr />',
      bodyHtml: generatedBodyHtml,
      footerHtml:
        '<hr /><p data-align="center"><em>Documento demonstrativo sem assinatura eletrônica real. A disponibilidade deste termo não implica aptidão cirúrgica nem compreensão validada.</em></p>',
      context: {
        organization,
        clinic,
        patient,
        professional,
        treatmentPlan: plan,
      },
    });
  }, [
    generatedBodyHtml,
    organization,
    clinic,
    patients,
    patientId,
    professionals,
    professionalId,
    patientPlans,
    treatmentPlanId,
  ]);

  const handleSubmit = async (finalize: boolean) => {
    if (!patientId || !professionalId) {
      setError('Selecione o paciente e o profissional responsável.');
      return;
    }
    if (!title.trim()) {
      setError('Informe o título do termo.');
      return;
    }
    if (!sections.proposedProcedure.trim()) {
      setError('Descreva manualmente o procedimento ou finalidade proposta.');
      return;
    }
    if (finalize && !professionalReviewed) {
      setError(
        'Confirme que o profissional revisou manualmente todas as seções antes de finalizar este termo.'
      );
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const prof = professionals.find((p) => p.id === professionalId);
      const res = await documentCenterService.createDocument({
        patientId,
        professionalId,
        treatmentPlanId: treatmentPlanId || undefined,
        surgicalCaseId: surgicalCaseId || undefined,
        category,
        subtype,
        documentType: inferLegacyDocumentType(category, subtype),
        templateId: templateId || undefined,
        title: title.trim(),
        headerHtml:
          '<p data-align="center"><strong>{{clinica.nome}}</strong> — {{organizacao.nome}}</p><hr />',
        bodyHtml: generatedBodyHtml,
        footerHtml:
          '<hr /><p data-align="center"><em>Documento demonstrativo sem assinatura eletrônica real.</em></p>',
        content: extractPlainTextFromHtml(generatedBodyHtml),
        showOrganizationLogo: true,
        logoLabel: clinic.tradeName || clinic.name,
        consentSections: {
          authorizationScope,
          ...sections,
          professionalReviewed,
          reviewedByName: professionalReviewed ? prof?.name : undefined,
          reviewedAt: professionalReviewed ? new Date().toISOString() : undefined,
          ...(category === 'image_use_authorization' ? { imageUseDetails } : {}),
          documentAvailabilityDoesNotImplyFitness: true,
        },
        finalize,
        finalizedByName: prof?.name,
      });

      if (!res.ok) {
        setError(res.error ?? 'Não foi possível salvar o termo.');
        return;
      }
      await onCreated(
        finalize
          ? `Termo "${title.trim()}" finalizado com escopo separado (${AUTHORIZATION_SCOPE_LABELS[authorizationScope]}).`
          : `Rascunho de "${title.trim()}" salvo com sucesso.`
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
      title="Novo consentimento informado ou autorização independente"
      subtitle="Escopos estritamente separados: consentimento clínico, uso de imagem, administração, comunicação e dados nunca são mesclados."
    >
      <div className="space-y-4">
        <div className="rounded-lg border border-amber-200 bg-amber-50/80 px-3.5 py-2 text-xs text-amber-900">
          {DEMO_DOCUMENT_DISCLAIMER} Este sistema não gera riscos clínicos validados, não coleta
          assinatura eletrônica real e a disponibilidade do documento nunca implica aptidão
          cirúrgica ou compreensão verificada do paciente.
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-800"
          >
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <SelectField
            label="Escopo independente do instrumento"
            required
            value={category}
            onChange={(e) => handleCategoryChange(e.target.value as DocumentCategory)}
          >
            {CONSENT_CATEGORIES.map((item) => (
              <option key={item.category} value={item.category}>
                {item.label}
              </option>
            ))}
          </SelectField>

          <SelectField
            label="Subtipo"
            value={subtype}
            onChange={(e) => setSubtype(e.target.value as DocumentSubtype)}
          >
            {(SUBTYPES_FOR_CONSENT_CATEGORY[category] ?? []).map((st) => (
              <option key={st} value={st}>
                {DOCUMENT_SUBTYPE_LABELS[st]}
              </option>
            ))}
          </SelectField>

          <SelectField
            label="Aplicar modelo editável (opcional)"
            value={templateId}
            onChange={(e) => handleApplyTemplate(e.target.value)}
          >
            <option value="">Selecionar modelo da categoria...</option>
            {categoryTemplates.map((tpl) => (
              <option key={tpl.id} value={tpl.id}>
                {tpl.name} (v{tpl.versionNumber})
              </option>
            ))}
          </SelectField>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <SelectField
            label="Paciente"
            required
            value={patientId}
            onChange={(e) => {
              setPatientId(e.target.value);
              setTreatmentPlanId('');
              setSurgicalCaseId('');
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
            label="Profissional responsável pela orientação"
            required
            value={professionalId}
            onChange={(e) => setProfessionalId(e.target.value)}
          >
            <option value="">Selecione...</option>
            {professionals.map((prof) => (
              <option key={prof.id} value={prof.id}>
                {prof.name} · {prof.specialty}
              </option>
            ))}
          </SelectField>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <InputField
            label="Título do termo"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <SelectField
            label="Plano de tratamento (opcional)"
            value={treatmentPlanId}
            onChange={(e) => setTreatmentPlanId(e.target.value)}
          >
            <option value="">Nenhum plano vinculado</option>
            {patientPlans.map((plan) => (
              <option key={plan.id} value={plan.id}>
                {plan.title}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="Caso cirúrgico (opcional)"
            value={surgicalCaseId}
            onChange={(e) => setSurgicalCaseId(e.target.value)}
          >
            <option value="">Nenhum caso cirúrgico</option>
            {patientCases.map((sc) => (
              <option key={sc.id} value={sc.id}>
                {sc.code} · {sc.primaryProcedureNameSnapshot}
              </option>
            ))}
          </SelectField>
        </div>

        {/* Independent Image Use Granular Options */}
        {category === 'image_use_authorization' && (
          <div className="rounded-lg border border-slate-200 bg-[#F4F7FA] p-3.5 space-y-2">
            <div className="text-xs font-semibold text-[#142D40]">
              Finalidades opcionais de uso de imagem (totalmente separadas do consentimento clínico)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-[#172B3A]">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={imageUseDetails.internalClinicalRecord}
                  onChange={(e) =>
                    setImageUseDetails((prev) => ({
                      ...prev,
                      internalClinicalRecord: e.target.checked,
                    }))
                  }
                />
                Registro clínico interno no prontuário
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={imageUseDetails.scientificEducation}
                  onChange={(e) =>
                    setImageUseDetails((prev) => ({
                      ...prev,
                      scientificEducation: e.target.checked,
                    }))
                  }
                />
                Uso científico e educacional
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={imageUseDetails.institutionalCommunication}
                  onChange={(e) =>
                    setImageUseDetails((prev) => ({
                      ...prev,
                      institutionalCommunication: e.target.checked,
                    }))
                  }
                />
                Comunicação institucional
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={imageUseDetails.anonymizedOnly}
                  onChange={(e) =>
                    setImageUseDetails((prev) => ({ ...prev, anonymizedOnly: e.target.checked }))
                  }
                />
                Exigir anonimização (sem identificação do paciente)
              </label>
            </div>
          </div>
        )}

        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-[#142D40]">
            Seções estruturadas (preenchimento e revisão manual pelo profissional)
          </span>
          <button
            type="button"
            onClick={() => setShowPreview((v) => !v)}
            className="text-xs font-medium text-[#24677D] hover:underline cursor-pointer"
          >
            {showPreview ? 'Voltar às seções editáveis' : 'Visualizar prévia sanitizada'}
          </button>
        </div>

        {showPreview ? (
          <div className="bg-[#F4F7FA] p-4 rounded-lg border border-slate-200 max-h-[380px] overflow-y-auto">
            <SafeDocumentRenderer
              headerHtml={resolvedPreview.resolvedHeaderHtml}
              bodyHtml={resolvedPreview.resolvedBodyHtml}
              footerHtml={resolvedPreview.resolvedFooterHtml}
              showOrganizationLogo
              logoLabel={clinic.tradeName || clinic.name}
              organizationName={organization.name}
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <SectionField
              label="1. Procedimento ou finalidade proposta *"
              value={sections.proposedProcedure}
              onChange={(v) => setSections((p) => ({ ...p, proposedProcedure: v }))}
            />
            <SectionField
              label="2. Objetivos"
              value={sections.objectives}
              onChange={(v) => setSections((p) => ({ ...p, objectives: v }))}
            />
            <SectionField
              label="3. Benefícios esperados"
              value={sections.expectedBenefits}
              onChange={(v) => setSections((p) => ({ ...p, expectedBenefits: v }))}
            />
            <SectionField
              label="4. Riscos, desconfortos e intercorrências esclarecidos (preenchimento manual)"
              value={sections.disclosedRisks}
              onChange={(v) => setSections((p) => ({ ...p, disclosedRisks: v }))}
            />
            <SectionField
              label="5. Alternativas discutidas"
              value={sections.alternatives}
              onChange={(v) => setSections((p) => ({ ...p, alternatives: v }))}
            />
            <SectionField
              label="6. Limitações"
              value={sections.limitations}
              onChange={(v) => setSections((p) => ({ ...p, limitations: v }))}
            />
            <SectionField
              label="7. Orientações e direito de revogação"
              value={sections.instructions}
              onChange={(v) => setSections((p) => ({ ...p, instructions: v }))}
            />
            <SectionField
              label="8. Campos de assinatura (uso impresso / demonstrativo — sem assinatura eletrônica)"
              value={sections.signaturePlaceholders}
              onChange={(v) => setSections((p) => ({ ...p, signaturePlaceholders: v }))}
            />
          </div>
        )}

        <label className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-[#F4F7FA] p-3 text-xs text-[#172B3A] cursor-pointer">
          <input
            type="checkbox"
            checked={professionalReviewed}
            onChange={(e) => setProfessionalReviewed(e.target.checked)}
            className="mt-0.5 rounded border-slate-300"
          />
          <span>
            <strong className="inline-flex items-center gap-1 text-[#142D40]">
              <ShieldCheck className="w-3.5 h-3.5 text-[#24677D]" />
              Revisão profissional confirmada (obrigatório para finalizar):
            </strong>{' '}
            confirmo que o conteúdo, riscos e orientações deste instrumento foram inseridos ou
            revisados manualmente pelo profissional responsável.
          </span>
        </label>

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
            Salvar rascunho
          </Button>
          {canFinalize && (
            <Button
              variant="primary"
              onClick={() => void handleSubmit(true)}
              disabled={submitting}
              icon={<Lock className="w-4 h-4" />}
            >
              Finalizar termo (Demo)
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}

function SectionField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div>
      <label className="block text-[11px] font-semibold text-[#172B3A] mb-1">{label}</label>
      <textarea
        rows={3}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-[#172B3A] focus:outline-none focus:border-[#24677D]"
      />
    </div>
  );
}
