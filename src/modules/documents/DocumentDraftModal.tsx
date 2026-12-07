import React, { useEffect, useMemo, useState } from 'react';
import { FilePlus2, Lock, Plus, Save, Trash2 } from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { InputField, SelectField } from '@/src/components/ui/FormFields';
import { Modal } from '@/src/components/ui/Modal';
import {
  extractPlainTextFromHtml,
  plainTextToSanitizedHtml,
} from '@/src/domain/documentSanitizer';
import {
  buildManualPrescriptionHtml,
  inferLegacyDocumentType,
  resolveDocumentDynamicFields,
} from '@/src/domain/documentTemplateRules';
import { formatIsoDatePtBr } from '@/src/lib/date';
import { generateUuid } from '@/src/lib/uuid';
import {
  DEMO_DOCUMENT_DISCLAIMER,
  DOCUMENT_SUBTYPE_LABELS,
  type Appointment,
  type Clinic,
  type ClinicalDocumentRecord,
  type ClinicalNote,
  type DocumentSubtype,
  type DocumentTemplate,
  type EntityId,
  type Organization,
  type Patient,
  type PrescriptionItem,
  type Professional,
  type ServiceLocation,
  type SurgicalCase,
  type TreatmentPlan,
} from '@/src/types/models';
import { RichDocumentEditor } from './RichDocumentEditor';

const CLINICAL_SUBTYPES: readonly DocumentSubtype[] = [
  'atestado_odontologico',
  'atestado_medico',
  'declaracao_comparecimento',
  'relatorio_clinico',
  'relatorio_cirurgico',
  'encaminhamento',
  'solicitacao_exames',
  'prescricao',
  'orientacoes_pre_operatorias',
  'orientacoes_pos_operatorias',
  'resumo_clinico',
  'documento_personalizado',
];

export interface DocumentDraftSubmitValues {
  patientId: EntityId;
  professionalId: EntityId;
  appointmentId?: EntityId;
  clinicalNoteId?: EntityId;
  serviceLocationId?: EntityId;
  treatmentPlanId?: EntityId;
  surgicalCaseId?: EntityId;
  documentType: ClinicalDocumentRecord['documentType'];
  category: ClinicalDocumentRecord['category'];
  subtype: DocumentSubtype;
  templateId?: EntityId;
  title: string;
  content: string;
  headerHtml: string;
  bodyHtml: string;
  footerHtml: string;
  showOrganizationLogo: boolean;
  logoLabel: string;
  prescriptionItems?: PrescriptionItem[];
  finalize: boolean;
}

interface DocumentDraftModalProps {
  open: boolean;
  onClose: () => void;
  editingDraft: ClinicalDocumentRecord | null;
  defaultPatientId?: EntityId;
  defaultProfessionalId: EntityId;
  organization?: Organization;
  clinic?: Clinic;
  clinicName: string;
  timezone: string;
  patients: readonly Patient[];
  professionals: readonly Professional[];
  appointments: readonly Appointment[];
  clinicalNotes?: readonly ClinicalNote[];
  serviceLocations?: readonly ServiceLocation[];
  treatmentPlans?: readonly TreatmentPlan[];
  surgicalCases?: readonly SurgicalCase[];
  templates?: readonly DocumentTemplate[];
  canFinalize?: boolean;
  submitting: boolean;
  onSubmit: (values: DocumentDraftSubmitValues) => Promise<void>;
}

function createEmptyPrescriptionItem(): PrescriptionItem {
  return {
    id: generateUuid(),
    medication: '',
    formulation: '',
    concentration: '',
    dose: '',
    route: '',
    frequency: '',
    duration: '',
    quantity: '',
    instructions: '',
  };
}

export function DocumentDraftModal({
  open,
  onClose,
  editingDraft,
  defaultPatientId,
  defaultProfessionalId,
  organization,
  clinic,
  clinicName,
  patients,
  professionals,
  appointments,
  clinicalNotes = [],
  serviceLocations = [],
  treatmentPlans = [],
  surgicalCases = [],
  templates = [],
  canFinalize = true,
  submitting,
  onSubmit,
}: DocumentDraftModalProps) {
  const [patientId, setPatientId] = useState<EntityId>('');
  const [professionalId, setProfessionalId] = useState<EntityId>('');
  const [appointmentId, setAppointmentId] = useState<string>('');
  const [clinicalNoteId, setClinicalNoteId] = useState<string>('');
  const [serviceLocationId, setServiceLocationId] = useState<string>('');
  const [treatmentPlanId, setTreatmentPlanId] = useState<string>('');
  const [surgicalCaseId, setSurgicalCaseId] = useState<string>('');
  const [subtype, setSubtype] = useState<DocumentSubtype>('declaracao_comparecimento');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
  const [title, setTitle] = useState('');
  const [headerHtml, setHeaderHtml] = useState(
    '<p data-align="center"><strong>{{clinica.nome}}</strong> — {{organizacao.nome}}</p><hr />'
  );
  const [bodyHtml, setBodyHtml] = useState('');
  const [footerHtml, setFooterHtml] = useState(
    '<hr /><p data-align="center"><em>Documento demonstrativo sem validade jurídica, clínica ou regulatória homologada.</em></p>'
  );
  const [showOrganizationLogo, setShowOrganizationLogo] = useState(true);
  const [logoLabel, setLogoLabel] = useState(clinicName);
  const [prescriptionItems, setPrescriptionItems] = useState<PrescriptionItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  const clinicalTemplates = useMemo(
    () =>
      templates.filter(
        (t) =>
          t.active &&
          t.category === 'clinical_document' &&
          (!t.professionalId || !professionalId || t.professionalId === professionalId)
      ),
    [templates, professionalId]
  );

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editingDraft) {
      setPatientId(editingDraft.patientId);
      setProfessionalId(editingDraft.professionalId);
      setAppointmentId(editingDraft.appointmentId ?? '');
      setClinicalNoteId(editingDraft.clinicalNoteId ?? '');
      setServiceLocationId(editingDraft.serviceLocationId ?? '');
      setTreatmentPlanId(editingDraft.treatmentPlanId ?? '');
      setSurgicalCaseId(editingDraft.surgicalCaseId ?? '');
      setSubtype(editingDraft.subtype ?? 'documento_personalizado');
      setSelectedTemplateId(editingDraft.templateId ?? '');
      setTitle(editingDraft.title);
      setHeaderHtml(editingDraft.headerHtml ?? '');
      setBodyHtml(editingDraft.bodyHtml ?? plainTextToSanitizedHtml(editingDraft.content));
      setFooterHtml(editingDraft.footerHtml ?? '');
      setShowOrganizationLogo(editingDraft.showOrganizationLogo ?? true);
      setLogoLabel(editingDraft.logoLabel ?? clinicName);
      setPrescriptionItems(
        editingDraft.prescriptionItems ? editingDraft.prescriptionItems.map((i) => ({ ...i })) : []
      );
    } else {
      const initialPatient =
        (defaultPatientId && patients.some((p) => p.id === defaultPatientId)
          ? defaultPatientId
          : patients.find((p) => p.status === 'active')?.id ?? patients[0]?.id) ?? '';
      const initialProf =
        (defaultProfessionalId && professionals.some((p) => p.id === defaultProfessionalId)
          ? defaultProfessionalId
          : professionals[0]?.id) ?? '';
      setPatientId(initialPatient);
      setProfessionalId(initialProf);
      setAppointmentId('');
      setClinicalNoteId('');
      setServiceLocationId('');
      setTreatmentPlanId('');
      setSurgicalCaseId('');
      setSubtype('declaracao_comparecimento');
      setSelectedTemplateId('');
      setTitle('');
      setHeaderHtml(
        '<p data-align="center"><strong>{{clinica.nome}}</strong> — {{organizacao.nome}}</p><hr />'
      );
      setBodyHtml('');
      setFooterHtml(
        '<hr /><p data-align="center"><em>Documento demonstrativo sem validade jurídica, clínica ou regulatória homologada.</em></p>'
      );
      setShowOrganizationLogo(true);
      setLogoLabel(clinicName);
      setPrescriptionItems([]);
    }
  }, [open, editingDraft, defaultPatientId, defaultProfessionalId, patients, professionals, clinicName]);

  const patientAppointments = useMemo(() => {
    if (!patientId) return [];
    return appointments
      .filter((a) => a.patientId === patientId)
      .sort((a, b) => `${b.date}T${b.startTime}`.localeCompare(`${a.date}T${a.startTime}`))
      .slice(0, 30);
  }, [appointments, patientId]);

  const patientClinicalNotes = useMemo(() => {
    if (!patientId) return [];
    return clinicalNotes
      .filter((n) => n.patientId === patientId)
      .sort((a, b) => b.dateTime.localeCompare(a.dateTime))
      .slice(0, 30);
  }, [clinicalNotes, patientId]);

  const patientPlans = useMemo(
    () => (patientId ? treatmentPlans.filter((p) => p.patientId === patientId) : []),
    [treatmentPlans, patientId]
  );

  const patientSurgicalCases = useMemo(
    () => (patientId ? surgicalCases.filter((c) => c.patientId === patientId) : []),
    [surgicalCases, patientId]
  );

  const selectedTemplate = useMemo(
    () => clinicalTemplates.find((t) => t.id === selectedTemplateId),
    [clinicalTemplates, selectedTemplateId]
  );

  const previewBodyWithPrescription = useMemo(() => {
    if (subtype !== 'prescricao' || prescriptionItems.length === 0) return bodyHtml;
    const validItems = prescriptionItems.filter((i) => i.medication.trim());
    if (validItems.length === 0) return bodyHtml;
    return `${bodyHtml}\n${buildManualPrescriptionHtml(validItems)}`;
  }, [subtype, prescriptionItems, bodyHtml]);

  const resolvedPreview = useMemo(() => {
    const patient = patients.find((p) => p.id === patientId);
    const professional = professionals.find((p) => p.id === professionalId);
    const appointment = appointments.find((a) => a.id === appointmentId);
    const treatmentPlan = treatmentPlans.find((t) => t.id === treatmentPlanId);
    const resolvedLocId = serviceLocationId || appointment?.serviceLocationId;
    const serviceLocation = resolvedLocId
      ? serviceLocations.find((l) => l.id === resolvedLocId)
      : undefined;

    return resolveDocumentDynamicFields({
      headerHtml,
      bodyHtml: previewBodyWithPrescription,
      footerHtml,
      requiredFields: selectedTemplate?.requiredFields,
      context: {
        organization,
        clinic,
        patient,
        professional,
        appointment,
        serviceLocation,
        treatmentPlan,
      },
    });
  }, [
    headerHtml,
    previewBodyWithPrescription,
    footerHtml,
    selectedTemplate,
    organization,
    clinic,
    patients,
    patientId,
    professionals,
    professionalId,
    appointments,
    appointmentId,
    serviceLocations,
    serviceLocationId,
    treatmentPlans,
    treatmentPlanId,
  ]);

  const handleApplyTemplate = (tplId: string) => {
    setSelectedTemplateId(tplId);
    const tpl = clinicalTemplates.find((t) => t.id === tplId);
    if (!tpl) return;
    setSubtype(tpl.subtype);
    if (!title.trim()) {
      setTitle(tpl.name);
    }
    setHeaderHtml(tpl.headerHtml);
    setBodyHtml(tpl.bodyHtml);
    setFooterHtml(tpl.footerHtml);
    setShowOrganizationLogo(tpl.showOrganizationLogo);
    if (tpl.logoLabel) setLogoLabel(tpl.logoLabel);
    if (tpl.subtype === 'prescricao' && prescriptionItems.length === 0) {
      setPrescriptionItems([createEmptyPrescriptionItem()]);
    }
    setError(null);
  };

  const handleSubtypeChange = (nextSubtype: DocumentSubtype) => {
    setSubtype(nextSubtype);
    if (nextSubtype === 'prescricao' && prescriptionItems.length === 0) {
      setPrescriptionItems([createEmptyPrescriptionItem()]);
    }
  };

  const updatePrescriptionRow = (id: string, field: keyof PrescriptionItem, value: string) => {
    setPrescriptionItems((prev) =>
      prev.map((row) => (row.id === id ? { ...row, [field]: value } : row))
    );
  };

  const handleSave = async (finalize: boolean) => {
    if (!patientId) {
      setError('Selecione um paciente para vincular ao documento.');
      return;
    }
    if (!professionalId) {
      setError('Selecione o profissional responsável.');
      return;
    }
    if (!title.trim()) {
      setError('Informe um título para o documento.');
      return;
    }

    const activePrescriptionItems =
      subtype === 'prescricao'
        ? prescriptionItems.filter((item) => item.medication.trim() || item.dose.trim())
        : undefined;

    if (subtype === 'prescricao') {
      if (!activePrescriptionItems || activePrescriptionItems.length === 0) {
        setError('Informe manualmente ao menos um item na prescrição.');
        return;
      }
      for (let i = 0; i < activePrescriptionItems.length; i += 1) {
        const it = activePrescriptionItems[i];
        if (!it.medication.trim() || !it.dose.trim() || !it.frequency.trim()) {
          setError(`Item ${i + 1} da prescrição: preencha manualmente medicamento, dose e frequência.`);
          return;
        }
      }
    }

    const plainText = extractPlainTextFromHtml(previewBodyWithPrescription);
    if (!plainText.trim()) {
      setError('Informe o conteúdo do documento antes de salvar.');
      return;
    }

    setError(null);
    await onSubmit({
      patientId,
      professionalId,
      appointmentId: appointmentId || undefined,
      clinicalNoteId: clinicalNoteId || undefined,
      serviceLocationId: serviceLocationId || undefined,
      treatmentPlanId: treatmentPlanId || undefined,
      surgicalCaseId: surgicalCaseId || undefined,
      category: 'clinical_document',
      subtype,
      documentType: inferLegacyDocumentType('clinical_document', subtype),
      templateId: selectedTemplateId || undefined,
      title: title.trim(),
      content: plainText,
      headerHtml,
      bodyHtml,
      footerHtml,
      showOrganizationLogo,
      logoLabel,
      prescriptionItems: activePrescriptionItems,
      finalize,
    });
  };

  const isAdministrativeDeclaration = subtype === 'declaracao_comparecimento';
  const isCertificate = subtype === 'atestado_medico' || subtype === 'atestado_odontologico';

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={
        editingDraft
          ? 'Editar rascunho de documento clínico (Demo)'
          : 'Novo documento clínico demonstrativo'
      }
      subtitle="Criação manual com editor visual sanitizado, modelos por especialidade e prévia de impressão."
    >
      <div className="space-y-4">
        <div className="rounded-lg border border-amber-200 bg-amber-50/80 px-3.5 py-2 text-xs text-amber-900">
          {DEMO_DOCUMENT_DISCLAIMER} Este módulo não recomenda medicamentos, doses, diagnósticos ou
          períodos de afastamento e não copia prontuários automaticamente.
        </div>

        {isAdministrativeDeclaration && (
          <div className="rounded-lg border border-slate-200 bg-[#F4F7FA] px-3.5 py-2 text-xs text-[#172B3A]">
            <strong>Declaração administrativa de comparecimento:</strong> finalidade exclusivamente
            administrativa (comprovação de presença). Distinta de atestado clínico — não inclua
            diagnósticos ou afastamento médico/odontológico neste instrumento.
          </div>
        )}

        {isCertificate && (
          <div className="rounded-lg border border-slate-200 bg-[#F4F7FA] px-3.5 py-2 text-xs text-[#172B3A]">
            <strong>Atestado clínico (manual):</strong> o profissional define e revisa manualmente
            eventuais períodos de afastamento e somente inclui diagnósticos com revisão e
            autorização explícita.
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
          >
            {error}
          </div>
        )}

        {/* Row 1: Patient & Professional */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <SelectField
            label="Paciente"
            required
            value={patientId}
            disabled={Boolean(editingDraft)}
            onChange={(e) => {
              setPatientId(e.target.value);
              setAppointmentId('');
              setClinicalNoteId('');
              setTreatmentPlanId('');
              setSurgicalCaseId('');
            }}
          >
            <option value="">Selecione um paciente</option>
            {patients.map((p) => (
              <option key={p.id} value={p.id}>
                {p.fullName} ({p.internalCode}){p.status === 'inactive' ? ' — Inativo' : ''}
              </option>
            ))}
          </SelectField>

          <SelectField
            label="Profissional responsável"
            required
            value={professionalId}
            onChange={(e) => setProfessionalId(e.target.value)}
          >
            <option value="">Selecione o profissional</option>
            {professionals.map((prof) => (
              <option key={prof.id} value={prof.id}>
                {prof.name} · {prof.specialty} ({prof.council} {prof.registrationNumber})
              </option>
            ))}
          </SelectField>
        </div>

        {/* Row 2: Subtype & Template */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <SelectField
            label="Tipo de documento clínico / administrativo"
            required
            value={subtype}
            onChange={(e) => handleSubtypeChange(e.target.value as DocumentSubtype)}
          >
            {CLINICAL_SUBTYPES.map((st) => (
              <option key={st} value={st}>
                {DOCUMENT_SUBTYPE_LABELS[st]}
              </option>
            ))}
          </SelectField>

          <SelectField
            label="Aplicar modelo por especialidade / profissional (opcional)"
            value={selectedTemplateId}
            onChange={(e) => handleApplyTemplate(e.target.value)}
          >
            <option value="">Selecionar modelo ilustrativo...</option>
            {clinicalTemplates.map((tpl) => (
              <option key={tpl.id} value={tpl.id}>
                {tpl.name} {tpl.specialty ? `· ${tpl.specialty}` : ''}
                {tpl.professionalId ? ' · Exclusivo' : ''} (v{tpl.versionNumber})
              </option>
            ))}
          </SelectField>
        </div>

        {/* Row 3: Optional Links (Appointment, Clinical Note, Service Location) */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <SelectField
            label="Atendimento vinculado (opcional)"
            value={appointmentId}
            onChange={(e) => setAppointmentId(e.target.value)}
            disabled={!patientId}
          >
            <option value="">Sem atendimento específico</option>
            {patientAppointments.map((appt) => (
              <option key={appt.id} value={appt.id}>
                {formatIsoDatePtBr(appt.date)} · {appt.startTime}–{appt.endTime} ({appt.type})
              </option>
            ))}
          </SelectField>

          <SelectField
            label="Evolução clínica vinculada (opcional)"
            value={clinicalNoteId}
            onChange={(e) => setClinicalNoteId(e.target.value)}
            disabled={!patientId}
          >
            <option value="">Sem evolução vinculada</option>
            {patientClinicalNotes.map((note) => (
              <option key={note.id} value={note.id}>
                {formatIsoDatePtBr(note.dateTime.slice(0, 10))} · {note.reason}
              </option>
            ))}
          </SelectField>

          <SelectField
            label="Local de atendimento (opcional)"
            value={serviceLocationId}
            onChange={(e) => setServiceLocationId(e.target.value)}
          >
            <option value="">Padrão da unidade / atendimento</option>
            {serviceLocations
              .filter((loc) => loc.active)
              .map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.name}
                </option>
              ))}
          </SelectField>
        </div>

        {/* Row 4: Treatment Plan & Surgical Case */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <SelectField
            label="Plano de tratamento (opcional)"
            value={treatmentPlanId}
            onChange={(e) => setTreatmentPlanId(e.target.value)}
            disabled={!patientId}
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
            disabled={!patientId}
          >
            <option value="">Nenhum caso cirúrgico</option>
            {patientSurgicalCases.map((sc) => (
              <option key={sc.id} value={sc.id}>
                {sc.code} · {sc.primaryProcedureNameSnapshot}
              </option>
            ))}
          </SelectField>
        </div>

        <InputField
          label="Título do documento"
          required
          maxLength={180}
          placeholder="Ex.: Relatório Clínico de Acompanhamento (Demo)"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />

        {/* Manual Prescription Structured Section (v0.12.2) */}
        {subtype === 'prescricao' && (
          <div className="rounded-lg border border-slate-200 bg-[#F4F7FA]/70 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-[#142D40]">
                  Itens da Prescrição Manual (100% preenchidos pelo profissional)
                </h3>
                <p className="text-[11px] text-[#64748B]">
                  Nenhuma medicação, dose ou posologia é sugerida automaticamente pelo sistema.
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  setPrescriptionItems((prev) => [...prev, createEmptyPrescriptionItem()])
                }
                icon={<Plus className="w-3.5 h-3.5" />}
              >
                Adicionar item manual
              </Button>
            </div>

            {prescriptionItems.map((item, idx) => (
              <div
                key={item.id}
                className="rounded-md border border-slate-200 bg-white p-3 space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-[#142D40] font-mono">
                    Item #{idx + 1}
                  </span>
                  {prescriptionItems.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setPrescriptionItems((prev) => prev.filter((r) => r.id !== item.id))
                      }
                      className="text-xs text-red-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Remover
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    placeholder="Medicamento *"
                    value={item.medication}
                    onChange={(e) => updatePrescriptionRow(item.id, 'medication', e.target.value)}
                    className="h-8 rounded border border-slate-300 px-2.5 text-xs"
                  />
                  <input
                    type="text"
                    placeholder="Forma farmacêutica (ex.: comprimido)"
                    value={item.formulation}
                    onChange={(e) => updatePrescriptionRow(item.id, 'formulation', e.target.value)}
                    className="h-8 rounded border border-slate-300 px-2.5 text-xs"
                  />
                  <input
                    type="text"
                    placeholder="Concentração"
                    value={item.concentration}
                    onChange={(e) => updatePrescriptionRow(item.id, 'concentration', e.target.value)}
                    className="h-8 rounded border border-slate-300 px-2.5 text-xs"
                  />
                  <input
                    type="text"
                    placeholder="Dose *"
                    value={item.dose}
                    onChange={(e) => updatePrescriptionRow(item.id, 'dose', e.target.value)}
                    className="h-8 rounded border border-slate-300 px-2.5 text-xs"
                  />
                  <input
                    type="text"
                    placeholder="Via de administração"
                    value={item.route}
                    onChange={(e) => updatePrescriptionRow(item.id, 'route', e.target.value)}
                    className="h-8 rounded border border-slate-300 px-2.5 text-xs"
                  />
                  <input
                    type="text"
                    placeholder="Frequência *"
                    value={item.frequency}
                    onChange={(e) => updatePrescriptionRow(item.id, 'frequency', e.target.value)}
                    className="h-8 rounded border border-slate-300 px-2.5 text-xs"
                  />
                  <input
                    type="text"
                    placeholder="Duração"
                    value={item.duration}
                    onChange={(e) => updatePrescriptionRow(item.id, 'duration', e.target.value)}
                    className="h-8 rounded border border-slate-300 px-2.5 text-xs"
                  />
                  <input
                    type="text"
                    placeholder="Quantidade"
                    value={item.quantity}
                    onChange={(e) => updatePrescriptionRow(item.id, 'quantity', e.target.value)}
                    className="h-8 rounded border border-slate-300 px-2.5 text-xs"
                  />
                  <input
                    type="text"
                    placeholder="Orientações específicas"
                    value={item.instructions}
                    onChange={(e) => updatePrescriptionRow(item.id, 'instructions', e.target.value)}
                    className="h-8 rounded border border-slate-300 px-2.5 text-xs"
                  />
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Rich Visual Editor + Dynamic Fields + Live Print Preview */}
        <RichDocumentEditor
          headerHtml={headerHtml}
          bodyHtml={bodyHtml}
          footerHtml={footerHtml}
          showOrganizationLogo={showOrganizationLogo}
          logoLabel={logoLabel}
          organizationName={organization?.name ?? clinicName}
          onChangeHeaderHtml={setHeaderHtml}
          onChangeBodyHtml={setBodyHtml}
          onChangeFooterHtml={setFooterHtml}
          onChangeShowLogo={setShowOrganizationLogo}
          onChangeLogoLabel={setLogoLabel}
          resolvedPreview={resolvedPreview}
        />

        <div className="flex flex-wrap items-center justify-end gap-2 pt-4 border-t border-slate-200">
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button
            variant="secondary"
            onClick={() => void handleSave(false)}
            disabled={submitting}
            icon={<Save className="w-4 h-4" />}
          >
            {editingDraft ? 'Salvar rascunho' : 'Salvar como rascunho'}
          </Button>
          {canFinalize && (
            <Button
              variant="primary"
              onClick={() => void handleSave(true)}
              disabled={submitting}
              icon={editingDraft ? <Lock className="w-4 h-4" /> : <FilePlus2 className="w-4 h-4" />}
            >
              Finalizar documento (Demo)
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}
