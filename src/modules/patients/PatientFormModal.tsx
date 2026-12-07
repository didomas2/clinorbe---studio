import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, AlertTriangle, Plus, ShieldAlert, Trash2, Zap } from 'lucide-react';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { InputField, SelectField, TextareaField } from '@/src/components/ui/FormFields';
import { Modal } from '@/src/components/ui/Modal';
import {
  PatientInput,
  PatientRegistrationMode,
  ValidationErrors,
  classifyPatientAge,
  evaluatePatientRegistrationCompleteness,
  findDuplicateCpfConflict,
  findPossibleDuplicatePatients,
  getMinorLegalGuardianNotice,
  validatePatientInput,
} from '@/src/domain/patientValidation';
import { useClinicData } from '@/src/hooks/useClinicData';
import { formatIsoDatePtBr } from '@/src/lib/date';
import { CONTACT_PREFERENCE_LABELS, PATIENT_SEX_LABELS } from '@/src/lib/locale';
import { isBackendPersistenceMode } from '@/src/lib/persistenceMode';
import { generateUuid } from '@/src/lib/uuid';
import { clinicService } from '@/src/services/clinicService';
import {
  ContactPreference,
  Patient,
  PatientContactGuardian,
  PatientSex,
  PatientStatus,
} from '@/src/types/models';

interface PatientFormModalProps {
  open: boolean;
  onClose: () => void;
  editingPatient?: Patient | null;
  prefill?: Partial<PatientInput>;
  initialMode?: PatientRegistrationMode;
  onSaved?: (patient: Patient) => void;
  onSelectExistingPatient?: (patient: Patient) => void;
}

const INITIAL_INPUT: PatientInput = {
  fullName: '',
  socialName: '',
  birthDate: '',
  sex: 'nao_informar',
  phone: '',
  secondaryPhone: '',
  email: '',
  cpf: '',
  additionalDocument: '',
  address: '',
  emergencyContact: '',
  contactPreference: 'nao_informado',
  contactReason: '',
  acquisitionChannelId: '',
  origin: '',
  referral: '',
  referenceProfessionalId: '',
  insuranceName: '',
  guardianName: '',
  guardianContact: '',
  contactsGuardians: [],
  administrativeNotes: '',
  status: 'active',
  registrationMode: 'full',
};

export function PatientFormModal({
  open,
  onClose,
  editingPatient,
  prefill,
  initialMode = 'full',
  onSaved,
  onSelectExistingPatient,
}: PatientFormModalProps) {
  const { snapshot, refresh } = useClinicData();
  const { showToast } = useToast();
  const backendMode = isBackendPersistenceMode();

  const [mode, setMode] = useState<PatientRegistrationMode>(initialMode);
  const [form, setForm] = useState<PatientInput>(INITIAL_INPUT);
  const [errors, setErrors] = useState<ValidationErrors>({});
  const [duplicateOverrideConfirmed, setDuplicateOverrideConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const activeChannels = useMemo(() => {
    if (!snapshot || backendMode) return [];
    return (snapshot.crmAcquisitionChannels ?? []).filter(
      (c) =>
        c.organizationId === snapshot.selectedOrganizationId &&
        (c.active || c.id === editingPatient?.acquisitionChannelId)
    );
  }, [snapshot, backendMode, editingPatient?.acquisitionChannelId]);

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setDuplicateOverrideConfirmed(false);
    if (editingPatient) {
      setMode('full');
      const legacyContacts: PatientContactGuardian[] =
        editingPatient.contactsGuardians && editingPatient.contactsGuardians.length > 0
          ? editingPatient.contactsGuardians
          : editingPatient.guardianName
            ? [
                {
                  id: generateUuid(),
                  name: editingPatient.guardianName,
                  relationship: 'Responsável',
                  phone: editingPatient.guardianContact ?? '',
                  isLegalGuardian: true,
                  isFinancialResponsible: false,
                  isPrimaryContact: true,
                },
              ]
            : [];

      setForm({
        fullName: editingPatient.fullName,
        socialName: editingPatient.socialName ?? '',
        birthDate: editingPatient.birthDate ?? '',
        sex: editingPatient.sex,
        phone: editingPatient.phone,
        secondaryPhone: editingPatient.secondaryPhone ?? '',
        email: editingPatient.email,
        cpf: editingPatient.cpf ?? '',
        additionalDocument: editingPatient.additionalDocument ?? '',
        address: editingPatient.address ?? '',
        emergencyContact: editingPatient.emergencyContact ?? '',
        contactPreference: editingPatient.contactPreference ?? 'nao_informado',
        contactReason: editingPatient.contactReason ?? '',
        acquisitionChannelId: editingPatient.acquisitionChannelId ?? '',
        origin: editingPatient.origin ?? '',
        referral: editingPatient.referral ?? '',
        referenceProfessionalId: editingPatient.referenceProfessionalId ?? '',
        insuranceName: editingPatient.insuranceName ?? '',
        guardianName: editingPatient.guardianName ?? '',
        guardianContact: editingPatient.guardianContact ?? '',
        contactsGuardians: legacyContacts,
        administrativeNotes: editingPatient.administrativeNotes ?? '',
        status: editingPatient.status,
        registrationMode: 'full',
      });
    } else {
      setMode(initialMode);
      setForm({
        ...INITIAL_INPUT,
        ...(prefill ?? {}),
        birthDate: prefill?.birthDate ?? '',
        registrationMode: initialMode,
      });
    }
  }, [open, editingPatient, prefill, initialMode]);

  const ageInfo = useMemo(() => classifyPatientAge(form.birthDate), [form.birthDate]);
  const isMinor = ageInfo.isKnownMinor;

  const editingCompleteness = useMemo(
    () => (editingPatient ? evaluatePatientRegistrationCompleteness(editingPatient) : null),
    [editingPatient]
  );

  const minorNotice = useMemo(
    () =>
      getMinorLegalGuardianNotice(
        form.birthDate,
        form.contactsGuardians ?? [],
        form.guardianName
      ),
    [form.birthDate, form.contactsGuardians, form.guardianName]
  );

  const cpfConflict = useMemo(() => {
    if (!snapshot) return null;
    return findDuplicateCpfConflict(
      form.cpf,
      snapshot.patients,
      snapshot.selectedOrganizationId,
      editingPatient?.id
    );
  }, [snapshot, form.cpf, editingPatient?.id]);

  const duplicateMatches = useMemo(() => {
    if (!snapshot) return [];
    return findPossibleDuplicatePatients(
      form,
      snapshot.patients,
      editingPatient?.id,
      {
        organizationId: snapshot.selectedOrganizationId,
        clinicId: snapshot.selectedClinicId,
      }
    );
  }, [snapshot, form, editingPatient?.id]);

  const advisoryDuplicateMatches = useMemo(
    () =>
      duplicateMatches.filter(
        (m) => !(cpfConflict?.blocking && m.patient.id === cpfConflict.conflictPatient.id)
      ),
    [duplicateMatches, cpfConflict]
  );

  const advisoryMatchSignature = useMemo(
    () => advisoryDuplicateMatches.map((m) => m.patient.id).sort().join('|'),
    [advisoryDuplicateMatches]
  );

  useEffect(() => {
    setDuplicateOverrideConfirmed(false);
  }, [advisoryMatchSignature]);

  const requiresDuplicateConfirmation = !editingPatient && advisoryDuplicateMatches.length > 0;

  const contacts = form.contactsGuardians ?? [];

  const handleAddContact = () => {
    setForm((prev) => ({
      ...prev,
      contactsGuardians: [
        ...(prev.contactsGuardians ?? []),
        {
          id: generateUuid(),
          name: '',
          relationship: '',
          phone: '',
          email: '',
          isLegalGuardian: isMinor && (prev.contactsGuardians?.length ?? 0) === 0,
          isFinancialResponsible: false,
          isPrimaryContact: (prev.contactsGuardians?.length ?? 0) === 0,
          notes: '',
        },
      ],
    }));
  };

  const handleUpdateContact = (
    idx: number,
    patch: Partial<PatientContactGuardian>
  ) => {
    setForm((prev) => ({
      ...prev,
      contactsGuardians: (prev.contactsGuardians ?? []).map((item, i) =>
        i === idx ? { ...item, ...patch } : item
      ),
    }));
  };

  const handleRemoveContact = (idx: number) => {
    setForm((prev) => ({
      ...prev,
      contactsGuardians: (prev.contactsGuardians ?? []).filter((_, i) => i !== idx),
    }));
  };

  const handleAcquisitionChannelChange = (channelId: string) => {
    const channel = activeChannels.find((c) => c.id === channelId);
    setForm((prev) => ({
      ...prev,
      acquisitionChannelId: channelId,
      origin: channel ? channel.name : prev.origin,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;

    const payload: PatientInput = {
      ...form,
      registrationMode: editingPatient ? 'full' : mode,
      acquisitionChannelId: backendMode ? undefined : form.acquisitionChannelId || undefined,
    };

    const validationErrors = validatePatientInput(payload);
    if (cpfConflict?.blocking) {
      validationErrors.cpf = `CPF já cadastrado nesta organização para ${cpfConflict.conflictPatient.fullName} (${cpfConflict.conflictPatient.internalCode}).`;
    }
    if (requiresDuplicateConfirmation && !duplicateOverrideConfirmed) {
      validationErrors.duplicateConfirmation =
        'Selecione um cadastro existente acima ou confirme explicitamente que se trata de um novo paciente distinto.';
    }
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    try {
      const res = editingPatient
        ? await clinicService.updatePatient(editingPatient.id, payload, editingPatient.rowVersion)
        : await clinicService.createPatient(payload);

      if (!res.ok || !res.data) {
        showToast({
          variant: 'error',
          title: 'Erro ao salvar paciente',
          description: res.error ?? 'Verifique os campos informados.',
        });
        return;
      }

      await refresh();
      const savedCompleteness = evaluatePatientRegistrationCompleteness(res.data);
      showToast({
        variant: 'success',
        title: editingPatient
          ? savedCompleteness.isIncomplete
            ? 'Cadastro atualizado (pendente de conclusão)'
            : 'Cadastro atualizado e completo'
          : savedCompleteness.isIncomplete
            ? 'Cadastro rápido salvo'
            : 'Paciente cadastrado',
        description: savedCompleteness.isIncomplete
          ? `${res.data.fullName} (${res.data.internalCode}) salvo como cadastro incompleto. Você pode completar os dados depois preservando o mesmo prontuário.`
          : `${res.data.fullName} (${res.data.internalCode}) salvo com sucesso.`,
      });
      onSaved?.(res.data);
      onClose();
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const isQuickMode = !editingPatient && mode === 'quick';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        editingPatient
          ? editingCompleteness?.isIncomplete
            ? `Completar cadastro · ${editingPatient.internalCode}`
            : `Editar paciente · ${editingPatient.internalCode}`
          : isQuickMode
            ? 'Cadastro rápido de paciente'
            : 'Novo paciente'
      }
      subtitle="Ambiente demonstrativo — utilize exclusivamente nomes, documentos e contatos fictícios."
      maxWidthClass={isQuickMode ? 'max-w-xl' : 'max-w-2xl'}
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-5">
        {/* Mode Switcher when creating a new patient */}
        {!editingPatient && (
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div
              role="group"
              aria-label="Modo de cadastro do paciente"
              className="inline-flex items-center p-1 bg-[#F4F7FA] border border-slate-200 rounded-lg"
            >
              <button
                type="button"
                onClick={() => {
                  setMode('quick');
                  setErrors({});
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  isQuickMode
                    ? 'bg-white text-[#142D40] shadow-xs'
                    : 'text-[#64748B] hover:text-[#172B3A]'
                }`}
              >
                <Zap className="w-3.5 h-3.5 text-[#24677D]" />
                <span>Cadastro rápido</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('full');
                  setErrors({});
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  !isQuickMode
                    ? 'bg-white text-[#142D40] shadow-xs'
                    : 'text-[#64748B] hover:text-[#172B3A]'
                }`}
              >
                Cadastro completo
              </button>
            </div>
            <span className="text-[11px] text-[#64748B]">
              {isQuickMode
                ? 'Obrigatórios: nome completo e telefone válido'
                : 'Demais dados podem ser concluídos depois sem datas fictícias'}
            </span>
          </div>
        )}

        {/* Banner when editing an incomplete record */}
        {editingPatient && editingCompleteness?.isIncomplete && (
          <div className="p-3 rounded-lg border border-amber-300 bg-amber-50 text-xs text-amber-950 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">Cadastro incompleto (situação cadastral independente)</p>
              <p className="text-amber-900 mt-0.5">
                Pendência para conclusão:{' '}
                <strong>{editingCompleteness.missingRequiredForComplete.join(', ')}</strong>. Ao
                completar este formulário, o mesmo paciente ({editingPatient.internalCode}), seus
                agendamentos e histórico são preservados sem duplicação.
              </p>
            </div>
          </div>
        )}

        {/* Blocking Organization-Scoped CPF Conflict */}
        {cpfConflict?.blocking && (
          <div
            role="alert"
            className="p-3.5 rounded-lg border border-rose-300 bg-rose-50 text-xs text-rose-950 space-y-2"
          >
            <div className="flex items-center gap-1.5 font-semibold text-rose-900">
              <ShieldAlert className="w-4 h-4 text-rose-700 shrink-0" />
              <span>CPF já cadastrado nesta organização — novo cadastro bloqueado</span>
            </div>
            <div className="p-2.5 rounded-md bg-white/80 border border-rose-200 flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5 text-rose-950">
                <div className="font-semibold">
                  {cpfConflict.conflictPatient.fullName}{' '}
                  <span className="font-normal text-rose-800">
                    ({cpfConflict.conflictPatient.internalCode})
                  </span>
                </div>
                <div className="text-[11px] text-rose-900 flex flex-wrap gap-x-3 gap-y-0.5">
                  <span>Telefone: {cpfConflict.conflictPatient.phone || 'Não informado'}</span>
                  {cpfConflict.conflictPatient.cpf && (
                    <span>CPF: {cpfConflict.conflictPatient.cpf}</span>
                  )}
                  <span>
                    Nascimento:{' '}
                    {cpfConflict.conflictPatient.birthDate
                      ? `${formatIsoDatePtBr(cpfConflict.conflictPatient.birthDate)} (${classifyPatientAge(cpfConflict.conflictPatient.birthDate).label})`
                      : 'Não informado'}
                  </span>
                  <span>
                    Situação:{' '}
                    {cpfConflict.conflictPatient.status === 'active' ? 'Ativo' : 'Inativo'}
                  </span>
                </div>
              </div>
              {onSelectExistingPatient && !editingPatient && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    if (submittingRef.current) return;
                    onSelectExistingPatient(cpfConflict.conflictPatient);
                    onClose();
                  }}
                  className="text-[11px] font-semibold text-white bg-[#142D40] hover:bg-[#1d3e57] px-2.5 py-1.5 rounded cursor-pointer shrink-0 disabled:opacity-50"
                >
                  Usar cadastro existente
                </button>
              )}
            </div>
            <p className="text-[11px] text-rose-900">
              Não é permitido cadastrar o mesmo CPF para dois pacientes distintos na mesma
              organização. Selecione o cadastro existente ou corrija o CPF informado.
            </p>
          </div>
        )}

        {/* Non-blocking notice for pre-existing legacy CPF conflicts during edit */}
        {cpfConflict && !cpfConflict.blocking && cpfConflict.isLegacyUnchangedConflict && (
          <div
            role="status"
            className="p-3 rounded-lg border border-amber-300 bg-amber-50 text-xs text-amber-950 flex items-start gap-2"
          >
            <AlertTriangle className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">
                Conflito legado de CPF detectado ({cpfConflict.conflictPatient.fullName} —{' '}
                {cpfConflict.conflictPatient.internalCode})
              </p>
              <p className="text-amber-900 mt-0.5">
                Como este cadastro já possuía esse CPF anteriormente, você ainda pode atualizar os
                demais dados com segurança (sem mesclagem automática). Revise e corrija o CPF quando
                possível.
              </p>
            </div>
          </div>
        )}

        {/* Advisory Duplicate Warning Banner (name / shared family phone — explicit confirmation required on new registration, never auto-merged) */}
        {advisoryDuplicateMatches.length > 0 && (
          <div
            role="status"
            className="p-3.5 rounded-lg border border-amber-300 bg-amber-50 text-xs text-amber-950 space-y-2.5"
          >
            <div className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="w-4 h-4 text-amber-800 shrink-0" />
              <span>
                Possível duplicidade encontrada ({advisoryDuplicateMatches.length}{' '}
                {advisoryDuplicateMatches.length === 1 ? 'cadastro semelhante' : 'cadastros semelhantes'} — sem mesclagem automática)
              </span>
            </div>
            <ul className="space-y-2">
              {advisoryDuplicateMatches.map((m) => {
                const matchAge = classifyPatientAge(m.patient.birthDate);
                return (
                  <li
                    key={m.patient.id}
                    className="p-2.5 rounded-md bg-white/85 border border-amber-200 leading-relaxed"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-0.5 min-w-0">
                        <div className="font-semibold text-[#142D40]">
                          {m.patient.fullName}{' '}
                          <span className="font-normal text-[#64748B]">
                            ({m.patient.internalCode})
                          </span>{' '}
                          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 text-[#172B3A]">
                            {m.patient.status === 'active' ? 'Ativo' : 'Inativo'}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#475569] flex flex-wrap gap-x-3 gap-y-0.5">
                          <span>Telefone: {m.patient.phone || 'Não informado'}</span>
                          {m.patient.cpf && <span>CPF: {m.patient.cpf}</span>}
                          <span>
                            Nascimento:{' '}
                            {m.patient.birthDate
                              ? `${formatIsoDatePtBr(m.patient.birthDate)} (${matchAge.label})`
                              : 'Não informado'}
                          </span>
                        </div>
                        <div className="text-[11px] text-amber-900 font-medium">
                          Motivo: {m.reasons.join('; ')}
                        </div>
                      </div>
                      {onSelectExistingPatient && !editingPatient && (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => {
                            if (submittingRef.current) return;
                            onSelectExistingPatient(m.patient);
                            onClose();
                          }}
                          className="text-[11px] font-semibold text-[#24677D] bg-white border border-[#24677D]/40 px-2.5 py-1 rounded hover:bg-[#F4F7FA] cursor-pointer shrink-0 disabled:opacity-50"
                        >
                          Usar cadastro existente
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
            {advisoryDuplicateMatches.some((m) => m.sharedPhoneWarning) && (
              <p className="text-[11px] text-amber-900 border-t border-amber-200 pt-1.5">
                Telefones compartilhados entre familiares (ex.: pais e filhos) são permitidos e nunca
                mesclam registros automaticamente.
              </p>
            )}
            {requiresDuplicateConfirmation && (
              <div className="border-t border-amber-200 pt-2">
                <label className="flex items-start gap-2 cursor-pointer text-xs text-amber-950 font-medium">
                  <input
                    id="patient-confirm-new-despite-duplicate"
                    type="checkbox"
                    checked={duplicateOverrideConfirmed}
                    onChange={(e) => {
                      setDuplicateOverrideConfirmed(e.target.checked);
                      if (e.target.checked && errors.duplicateConfirmation) {
                        setErrors((prev) => {
                          const next = { ...prev };
                          delete next.duplicateConfirmation;
                          return next;
                        });
                      }
                    }}
                    className="mt-0.5 rounded border-amber-400 text-[#142D40] focus:ring-[#24677D]"
                  />
                  <span>
                    Confirmo que se trata de um novo paciente distinto e desejo criar um registro
                    separado (sem mesclar com os cadastros acima).
                  </span>
                </label>
                {errors.duplicateConfirmation && (
                  <p className="text-[11px] text-rose-700 font-medium mt-1">
                    {errors.duplicateConfirmation}
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {isQuickMode ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <InputField
                  id="quick-patient-fullName"
                  label="Nome completo"
                  required
                  placeholder="Ex.: Paciente Demo 021"
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  error={errors.fullName}
                />
              </div>

              <InputField
                id="quick-patient-phone"
                label="Telefone de contato"
                required
                placeholder="(82) 90000-0000"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                error={errors.phone}
                hint="Informe DDD e número (10 a 11 dígitos)."
              />

              <InputField
                id="quick-patient-contactReason"
                label="Motivo do contato (opcional)"
                placeholder="Ex.: Avaliação inicial, dor, retorno"
                value={form.contactReason ?? ''}
                onChange={(e) => setForm({ ...form, contactReason: e.target.value })}
              />

              {backendMode ? (
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-[#172B3A]">
                    Canal de aquisição CRM (indisponível no modo backend)
                  </label>
                  <input
                    type="text"
                    disabled
                    value="Operação desabilitada no modo backend atual (sem fallback local)"
                    className="h-10 w-full px-3 rounded-lg border border-slate-200 bg-slate-100 text-xs text-[#64748B] cursor-not-allowed"
                  />
                </div>
              ) : (
                <SelectField
                  id="quick-patient-acquisitionChannel"
                  label="Canal de aquisição (opcional)"
                  value={form.acquisitionChannelId ?? ''}
                  onChange={(e) => handleAcquisitionChannelChange(e.target.value)}
                >
                  <option value="">Não informado</option>
                  {activeChannels.map((ch) => (
                    <option key={ch.id} value={ch.id}>
                      {ch.name}
                    </option>
                  ))}
                </SelectField>
              )}

              <InputField
                id="quick-patient-referral"
                label="Indicação / Indicado por (opcional)"
                placeholder="Nome ou canal de indicação fictício"
                value={form.referral ?? ''}
                onChange={(e) => setForm({ ...form, referral: e.target.value })}
              />

              {backendMode && (
                <div className="sm:col-span-2">
                  <InputField
                    id="quick-patient-origin-text"
                    label="Origem informada (texto livre opcional)"
                    placeholder="Ex.: Indicação, Busca orgânica"
                    value={form.origin ?? ''}
                    onChange={(e) => setForm({ ...form, origin: e.target.value })}
                  />
                </div>
              )}
            </div>

            <div className="p-3 rounded-lg border border-slate-200 bg-[#F4F7FA] text-[11px] text-[#475569] space-y-1">
              <p className="font-medium text-[#172B3A]">
                Cadastro rápido preserva a integridade dos dados:
              </p>
              <p>
                Data de nascimento e demais campos demográficos ficam ausentes (sem preenchimento
                fictício) e o paciente é sinalizado como <strong>Cadastro incompleto</strong> até
                ser completado. Idade desconhecida nunca é presumida como maioridade.
              </p>
            </div>
          </div>
        ) : (
          <>
            {/* Section 1: Personal identification */}
            <div className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[#24677D] border-b border-slate-100 pb-1.5">
                1. Identificação pessoal
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <InputField
                  id="patient-fullName"
                  label="Nome completo"
                  required
                  placeholder="Ex.: Paciente Demo 021"
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  error={errors.fullName}
                />

                <InputField
                  id="patient-socialName"
                  label="Nome social (opcional)"
                  placeholder="Como prefere ser chamado(a)"
                  value={form.socialName ?? ''}
                  onChange={(e) => setForm({ ...form, socialName: e.target.value })}
                />

                <InputField
                  id="patient-birthDate"
                  label="Data de nascimento"
                  type="date"
                  value={form.birthDate ?? ''}
                  onChange={(e) => setForm({ ...form, birthDate: e.target.value })}
                  error={errors.birthDate}
                  hint={
                    ageInfo.age
                      ? `Idade calculada: ${ageInfo.label}`
                      : 'Deixe em branco se ainda desconhecida (sem data fictícia).'
                  }
                />

                <SelectField
                  id="patient-sex"
                  label="Sexo"
                  value={form.sex}
                  onChange={(e) => setForm({ ...form, sex: e.target.value as PatientSex })}
                >
                  {Object.entries(PATIENT_SEX_LABELS).map(([val, label]) => (
                    <option key={val} value={val}>
                      {label}
                    </option>
                  ))}
                </SelectField>

                <InputField
                  id="patient-cpf"
                  label="CPF (opcional · fictício)"
                  placeholder="000.000.000-00"
                  value={form.cpf}
                  onChange={(e) => setForm({ ...form, cpf: e.target.value })}
                  error={errors.cpf}
                  hint="Não utilize números de documentos reais."
                />

                <InputField
                  id="patient-additionalDoc"
                  label="Documento adicional (opcional · fictício)"
                  placeholder="RG ou certidão fictícia"
                  value={form.additionalDocument ?? ''}
                  onChange={(e) => setForm({ ...form, additionalDocument: e.target.value })}
                />

                <SelectField
                  id="patient-status"
                  label="Situação cadastral"
                  value={form.status}
                  onChange={(e) => setForm({ ...form, status: e.target.value as PatientStatus })}
                >
                  <option value="active">Ativo</option>
                  <option value="inactive">Inativo</option>
                </SelectField>
              </div>
            </div>

            {/* Section 2: Contacts & Preferences */}
            <div className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[#24677D] border-b border-slate-100 pb-1.5">
                2. Contatos e preferência
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <InputField
                  id="patient-phone"
                  label="Telefone principal"
                  required
                  placeholder="(82) 90000-0000"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  error={errors.phone}
                />

                <InputField
                  id="patient-secondaryPhone"
                  label="Telefone secundário (opcional)"
                  placeholder="(82) 90000-0000"
                  value={form.secondaryPhone ?? ''}
                  onChange={(e) => setForm({ ...form, secondaryPhone: e.target.value })}
                  error={errors.secondaryPhone}
                />

                <InputField
                  id="patient-email"
                  label="E-mail"
                  type="email"
                  placeholder="paciente.demo@example.com"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  error={errors.email}
                />

                <SelectField
                  id="patient-contactPreference"
                  label="Preferência de contato"
                  value={form.contactPreference ?? 'nao_informado'}
                  onChange={(e) =>
                    setForm({ ...form, contactPreference: e.target.value as ContactPreference })
                  }
                >
                  {Object.entries(CONTACT_PREFERENCE_LABELS).map(([val, label]) => (
                    <option key={val} value={val}>
                      {label}
                    </option>
                  ))}
                </SelectField>

                <InputField
                  id="patient-emergencyContact"
                  label="Contato de emergência (opcional)"
                  placeholder="Nome e telefone fictício"
                  value={form.emergencyContact ?? ''}
                  onChange={(e) => setForm({ ...form, emergencyContact: e.target.value })}
                />

                <InputField
                  id="patient-address"
                  label="Endereço (opcional)"
                  placeholder="Rua Fictícia, 000 — Bairro Demo, Maceió - AL"
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                />
              </div>
            </div>

            {/* Section 3: Guardians & Linked Contacts */}
            <div className="space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[#24677D]">
                  3. Responsáveis e contatos vinculados
                </h3>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={handleAddContact}
                  icon={<Plus className="w-3.5 h-3.5" />}
                >
                  Adicionar contato/responsável
                </Button>
              </div>

              {minorNotice && (
                <div className="p-2.5 rounded-lg border border-slate-200 bg-[#F4F7FA] text-[11px] text-[#172B3A]">
                  {minorNotice}
                </div>
              )}

              {contacts.length === 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <InputField
                    id="patient-guardianName"
                    label="Responsável legal (resumo)"
                    required={isMinor}
                    placeholder={isMinor ? 'Obrigatório para menores de 18 anos' : 'Quando aplicável'}
                    value={form.guardianName}
                    onChange={(e) => setForm({ ...form, guardianName: e.target.value })}
                    error={errors.guardianName}
                  />
                  <InputField
                    id="patient-guardianContact"
                    label="Contato do responsável"
                    required={isMinor}
                    placeholder="(82) 90000-0000"
                    value={form.guardianContact}
                    onChange={(e) => setForm({ ...form, guardianContact: e.target.value })}
                    error={errors.guardianContact}
                  />
                </div>
              ) : (
                <div className="space-y-3">
                  {contacts.map((contact, idx) => (
                    <div
                      key={contact.id}
                      className="p-3.5 rounded-lg border border-slate-200 bg-[#F4F7FA] space-y-3"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-[#142D40]">
                          Contato / Responsável #{idx + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemoveContact(idx)}
                          className="text-xs text-red-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remover</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <InputField
                          id={`contact-${idx}-name`}
                          label="Nome completo"
                          required
                          value={contact.name}
                          onChange={(e) => handleUpdateContact(idx, { name: e.target.value })}
                          error={errors[`contact_${idx}_name`]}
                        />
                        <InputField
                          id={`contact-${idx}-rel`}
                          label="Vínculo / Parentesco"
                          placeholder="Ex.: Mãe, Pai, Cônjuge, Tutor"
                          value={contact.relationship}
                          onChange={(e) => handleUpdateContact(idx, { relationship: e.target.value })}
                        />
                        <InputField
                          id={`contact-${idx}-phone`}
                          label="Telefone"
                          required
                          placeholder="(82) 90000-0000"
                          value={contact.phone}
                          onChange={(e) => handleUpdateContact(idx, { phone: e.target.value })}
                          error={errors[`contact_${idx}_phone`]}
                        />
                        <InputField
                          id={`contact-${idx}-email`}
                          label="E-mail (opcional)"
                          type="email"
                          value={contact.email ?? ''}
                          onChange={(e) => handleUpdateContact(idx, { email: e.target.value })}
                          error={errors[`contact_${idx}_email`]}
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-[#172B3A]">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={contact.isLegalGuardian}
                            onChange={(e) =>
                              handleUpdateContact(idx, { isLegalGuardian: e.target.checked })
                            }
                            className="rounded border-slate-300 text-[#24677D]"
                          />
                          <span>Responsável legal</span>
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={contact.isFinancialResponsible}
                            onChange={(e) =>
                              handleUpdateContact(idx, { isFinancialResponsible: e.target.checked })
                            }
                            className="rounded border-slate-300 text-[#24677D]"
                          />
                          <span>Responsável financeiro</span>
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={contact.isPrimaryContact}
                            onChange={(e) =>
                              handleUpdateContact(idx, { isPrimaryContact: e.target.checked })
                            }
                            className="rounded border-slate-300 text-[#24677D]"
                          />
                          <span>Contato principal</span>
                        </label>
                      </div>
                    </div>
                  ))}
                  {errors.guardianName && (
                    <p className="text-xs text-red-700">{errors.guardianName}</p>
                  )}
                </div>
              )}
            </div>

            {/* Section 4: Administrative Info */}
            <div className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[#24677D] border-b border-slate-100 pb-1.5">
                4. Informações administrativas, origem e convênio (informativo)
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <SelectField
                  id="patient-refProf"
                  label="Profissional de referência"
                  value={form.referenceProfessionalId ?? ''}
                  onChange={(e) => setForm({ ...form, referenceProfessionalId: e.target.value })}
                >
                  <option value="">Sem profissional definido</option>
                  {(snapshot?.professionals ?? []).map((prof) => (
                    <option key={prof.id} value={prof.id}>
                      {prof.name} ({prof.specialty})
                    </option>
                  ))}
                </SelectField>

                <InputField
                  id="patient-insurance"
                  label="Convênio / Plano (informativo)"
                  placeholder="Ex.: Particular ou Convênio Demo"
                  value={form.insuranceName ?? ''}
                  onChange={(e) => setForm({ ...form, insuranceName: e.target.value })}
                />

                <InputField
                  id="patient-contactReason"
                  label="Motivo do contato (opcional)"
                  placeholder="Ex.: Avaliação inicial, urgência, retorno"
                  value={form.contactReason ?? ''}
                  onChange={(e) => setForm({ ...form, contactReason: e.target.value })}
                />

                {!backendMode && (
                  <SelectField
                    id="patient-acquisitionChannel"
                    label="Canal de aquisição CRM (opcional)"
                    value={form.acquisitionChannelId ?? ''}
                    onChange={(e) => handleAcquisitionChannelChange(e.target.value)}
                  >
                    <option value="">Não vinculado</option>
                    {activeChannels.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        {ch.name}
                      </option>
                    ))}
                  </SelectField>
                )}

                <InputField
                  id="patient-origin"
                  label="Origem do paciente (opcional)"
                  placeholder="Ex.: Indicação, Busca orgânica, Campanha"
                  value={form.origin ?? ''}
                  onChange={(e) => setForm({ ...form, origin: e.target.value })}
                />

                <InputField
                  id="patient-referral"
                  label="Indicado por (opcional)"
                  placeholder="Nome ou canal de indicação fictício"
                  value={form.referral ?? ''}
                  onChange={(e) => setForm({ ...form, referral: e.target.value })}
                />

                <div className="sm:col-span-2">
                  <TextareaField
                    id="patient-notes"
                    label="Observações administrativas"
                    rows={2}
                    placeholder="Preferências de horário ou notas administrativas fictícias..."
                    value={form.administrativeNotes}
                    onChange={(e) => setForm({ ...form, administrativeNotes: e.target.value })}
                  />
                </div>
              </div>
            </div>
          </>
        )}

        <div className="flex items-center justify-end gap-2 pt-4 border-t border-slate-200">
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={
              submitting ||
              Boolean(cpfConflict?.blocking) ||
              (requiresDuplicateConfirmation && !duplicateOverrideConfirmed)
            }
          >
            {submitting
              ? 'Salvando...'
              : editingPatient
                ? 'Salvar alterações'
                : isQuickMode
                  ? 'Salvar cadastro rápido'
                  : 'Cadastrar paciente'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
