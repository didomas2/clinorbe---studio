import React, { useMemo, useState } from 'react';
import { Building2, Edit2, Plus, Power } from 'lucide-react';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { InputField, SelectField, TextareaField } from '@/src/components/ui/FormFields';
import { Modal } from '@/src/components/ui/Modal';
import {
  centsToInputValue,
  formatBasisPointsPercent,
  formatCentsBRL,
  parseOptionalCurrencyInputToCents,
} from '@/src/domain/financialMath';
import {
  CARE_STRUCTURE_MODEL_LABELS,
  createDefaultDeductionsForModel,
  createDefaultExpenseResponsibilities,
  EXPENSE_RESPONSIBILITY_LABELS,
  PROPORTIONAL_BASE_LABELS,
  REMUNERATION_MODE_LABELS,
} from '@/src/domain/pricing/careStructureRules';
import { useClinicData } from '@/src/hooks/useClinicData';
import { pricingService } from '@/src/services/pricingService';
import {
  CareStructureExpenseResponsibilities,
  CareStructureModelType,
  CareStructureProfile,
  ExpenseResponsibilityParty,
  ProportionalDeductionBase,
  RemunerationContractMode,
} from '@/src/types/models';

const RESPONSIBILITY_FIELDS: Array<{
  key: keyof CareStructureExpenseResponsibilities;
  label: string;
}> = [
  { key: 'structureRent', label: 'Aluguel / sala' },
  { key: 'utilitiesAndOps', label: 'Utilidades / operação' },
  { key: 'adminTeam', label: 'Equipe administrativa' },
  { key: 'clinicalMaterials', label: 'Materiais clínicos' },
  { key: 'surgicalMaterials', label: 'Materiais cirúrgicos / OPME' },
  { key: 'labServices', label: 'Laboratório externo' },
  { key: 'hospitalFees', label: 'Taxas hospitalares' },
  { key: 'cardFees', label: 'Taxas de cartão' },
  { key: 'taxes', label: 'Tributos proporcionais' },
  { key: 'equipmentDepreciation', label: 'Depreciação equipamentos' },
];

export function CareStructuresTab() {
  const { snapshot, refresh } = useClinicData();
  const { showToast } = useToast();

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CareStructureProfile | null>(null);
  const [saving, setSaving] = useState(false);

  // Form state
  const [name, setName] = useState('');
  const [locationName, setLocationName] = useState('');
  const [clinicId, setClinicId] = useState('');
  const [professionalId, setProfessionalId] = useState('');
  const [modelType, setModelType] = useState<CareStructureModelType>('clinica_propria');
  const [description, setDescription] = useState('');
  const [remMode, setRemMode] = useState<RemunerationContractMode>('receita_integral_propria');
  const [isOwnRevenue, setIsOwnRevenue] = useState(true);
  const [rentalFixedInput, setRentalFixedInput] = useState('');
  const [rentalHourlyInput, setRentalHourlyInput] = useState('');
  const [rentalShiftInput, setRentalShiftInput] = useState('');
  const [shiftDurationHours, setShiftDurationHours] = useState('4');
  const [perProcHonorariumInput, setPerProcHonorariumInput] = useState('');
  const [fixedHonorariumInput, setFixedHonorariumInput] = useState('');

  // Default deductions
  const [taxPercent, setTaxPercent] = useState('6');
  const [taxBase, setTaxBase] = useState<ProportionalDeductionBase>('gross_revenue');
  const [cardPercent, setCardPercent] = useState('3.5');
  const [cardBase, setCardBase] = useState<ProportionalDeductionBase>('gross_revenue');
  const [clinicSharePercent, setClinicSharePercent] = useState('0');
  const [clinicShareBase, setClinicShareBase] = useState<ProportionalDeductionBase>('gross_revenue');
  const [commissionPercent, setCommissionPercent] = useState('0');
  const [commissionBase, setCommissionBase] = useState<ProportionalDeductionBase>('net_after_card_fees');
  const [otherPercent, setOtherPercent] = useState('0');
  const [targetMarginPercent, setTargetMarginPercent] = useState('20');
  const [responsibilities, setResponsibilities] = useState<CareStructureExpenseResponsibilities>(
    createDefaultExpenseResponsibilities('clinica_propria')
  );
  const [notes, setNotes] = useState('');

  const profiles = snapshot?.careStructureProfiles ?? [];
  const professionals = snapshot?.professionals ?? [];
  const profMap = useMemo(() => new Map(professionals.map((p) => [p.id, p])), [professionals]);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setLocationName(snapshot?.clinic.tradeName ?? '');
    setClinicId(snapshot?.clinic.id ?? '');
    setProfessionalId('');
    setModelType('clinica_propria');
    setDescription('');
    setRemMode('receita_integral_propria');
    setIsOwnRevenue(true);
    setRentalFixedInput('');
    setRentalHourlyInput('');
    setRentalShiftInput('');
    setShiftDurationHours('4');
    setPerProcHonorariumInput('');
    setFixedHonorariumInput('');
    const defDed = createDefaultDeductionsForModel('clinica_propria');
    setTaxPercent((defDed.taxRateBp / 100).toString());
    setTaxBase(defDed.taxBase);
    setCardPercent((defDed.cardFeeRateBp / 100).toString());
    setCardBase(defDed.cardFeeBase);
    setClinicSharePercent((defDed.clinicRepasseRateBp / 100).toString());
    setClinicShareBase(defDed.clinicRepasseBase);
    setCommissionPercent((defDed.commissionRateBp / 100).toString());
    setCommissionBase(defDed.commissionBase);
    setOtherPercent('0');
    setTargetMarginPercent((defDed.targetMarginBp / 100).toString());
    setResponsibilities(createDefaultExpenseResponsibilities('clinica_propria'));
    setNotes('');
    setModalOpen(true);
  };

  const openEdit = (profile: CareStructureProfile) => {
    setEditing(profile);
    setName(profile.name);
    setLocationName(profile.locationName);
    setClinicId(profile.clinicId ?? '');
    setProfessionalId(profile.professionalId ?? '');
    setModelType(profile.modelType);
    setDescription(profile.description ?? '');
    setRemMode(profile.remuneration.mode);
    setIsOwnRevenue(profile.remuneration.isOwnRevenue);
    setRentalFixedInput(
      profile.remuneration.rentalFixedMonthlyCents
        ? centsToInputValue(profile.remuneration.rentalFixedMonthlyCents)
        : ''
    );
    setRentalHourlyInput(
      profile.remuneration.rentalHourlyCents
        ? centsToInputValue(profile.remuneration.rentalHourlyCents)
        : ''
    );
    setRentalShiftInput(
      profile.remuneration.rentalShiftCents
        ? centsToInputValue(profile.remuneration.rentalShiftCents)
        : ''
    );
    setShiftDurationHours(String(profile.remuneration.shiftDurationHours ?? 4));
    setPerProcHonorariumInput(
      profile.remuneration.perProcedureHonorariumCents
        ? centsToInputValue(profile.remuneration.perProcedureHonorariumCents)
        : ''
    );
    setFixedHonorariumInput(
      profile.remuneration.fixedHonorariumMonthlyCents
        ? centsToInputValue(profile.remuneration.fixedHonorariumMonthlyCents)
        : ''
    );
    setTaxPercent((profile.defaultDeductions.taxRateBp / 100).toString());
    setTaxBase(profile.defaultDeductions.taxBase);
    setCardPercent((profile.defaultDeductions.cardFeeRateBp / 100).toString());
    setCardBase(profile.defaultDeductions.cardFeeBase);
    setClinicSharePercent((profile.defaultDeductions.clinicRepasseRateBp / 100).toString());
    setClinicShareBase(profile.defaultDeductions.clinicRepasseBase);
    setCommissionPercent((profile.defaultDeductions.commissionRateBp / 100).toString());
    setCommissionBase(profile.defaultDeductions.commissionBase);
    setOtherPercent((profile.defaultDeductions.otherProportionalRateBp / 100).toString());
    setTargetMarginPercent((profile.defaultDeductions.targetMarginBp / 100).toString());
    setResponsibilities({ ...profile.responsibilities });
    setNotes(profile.notes ?? '');
    setModalOpen(true);
  };

  const handleModelTypeChange = (nextType: CareStructureModelType) => {
    setModelType(nextType);
    if (!editing) {
      setResponsibilities(createDefaultExpenseResponsibilities(nextType));
      const def = createDefaultDeductionsForModel(nextType);
      setTaxPercent((def.taxRateBp / 100).toString());
      setTaxBase(def.taxBase);
      setCardPercent((def.cardFeeRateBp / 100).toString());
      setClinicSharePercent((def.clinicRepasseRateBp / 100).toString());
      setTargetMarginPercent((def.targetMarginBp / 100).toString());
      if (nextType === 'hospital') {
        setRemMode('honorario_por_procedimento');
        setIsOwnRevenue(false);
        setClinicId('');
      } else if (nextType === 'clinica_parceira') {
        setRemMode('repasse_percentual_clinica');
        setIsOwnRevenue(true);
        setClinicId('');
      } else if (nextType === 'consultorio_alugado_hora') {
        setRemMode('aluguel_por_hora');
        setIsOwnRevenue(true);
        setClinicId('');
      } else {
        setRemMode('receita_integral_propria');
        setIsOwnRevenue(true);
      }
    }
  };

  const parsePercentToBp = (raw: string): number | null => {
    const cleaned = raw.trim().replace(',', '.');
    if (cleaned === '') return 0;
    const num = Number(cleaned);
    if (!Number.isFinite(num) || num < 0 || num > 100) return null;
    return Math.round(num * 100);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const rentalFixed = parseOptionalCurrencyInputToCents(rentalFixedInput);
    const rentalHourly = parseOptionalCurrencyInputToCents(rentalHourlyInput);
    const rentalShift = parseOptionalCurrencyInputToCents(rentalShiftInput);
    const perProcHon = parseOptionalCurrencyInputToCents(perProcHonorariumInput);
    const fixedHon = parseOptionalCurrencyInputToCents(fixedHonorariumInput);

    if (
      rentalFixed === null ||
      rentalHourly === null ||
      rentalShift === null ||
      perProcHon === null ||
      fixedHon === null
    ) {
      showToast('error', 'Informe valores monetários válidos no formato pt-BR (ex.: 1.250,00).');
      return;
    }

    const taxBp = parsePercentToBp(taxPercent);
    const cardBp = parsePercentToBp(cardPercent);
    const clinicShareBp = parsePercentToBp(clinicSharePercent);
    const commBp = parsePercentToBp(commissionPercent);
    const otherBp = parsePercentToBp(otherPercent);
    const marginBp = parsePercentToBp(targetMarginPercent);

    if (
      taxBp === null ||
      cardBp === null ||
      clinicShareBp === null ||
      commBp === null ||
      otherBp === null ||
      marginBp === null
    ) {
      showToast('error', 'Informe percentuais válidos entre 0% e 100%.');
      return;
    }

    setSaving(true);
    const payload = {
      name,
      locationName,
      clinicId: clinicId || undefined,
      professionalId: professionalId || undefined,
      modelType,
      description,
      active: editing ? editing.active : true,
      remuneration: {
        mode: remMode,
        isOwnRevenue:
          remMode === 'honorario_por_procedimento' || remMode === 'honorario_fixo_recebido'
            ? false
            : isOwnRevenue,
        rentalFixedMonthlyCents: rentalFixed || undefined,
        rentalHourlyCents: rentalHourly || undefined,
        rentalShiftCents: rentalShift || undefined,
        shiftDurationHours: Number(shiftDurationHours.replace(',', '.')) || undefined,
        clinicShareRateBp: clinicShareBp || undefined,
        clinicShareBase,
        perProcedureHonorariumCents: perProcHon || undefined,
        fixedHonorariumMonthlyCents: fixedHon || undefined,
      },
      responsibilities,
      defaultDeductions: {
        taxRateBp: taxBp,
        taxBase,
        cardFeeRateBp: cardBp,
        cardFeeBase: cardBase,
        commissionRateBp: commBp,
        commissionBase,
        clinicRepasseRateBp: clinicShareBp,
        clinicRepasseBase: clinicShareBase,
        otherProportionalRateBp: otherBp,
        otherProportionalBase: 'gross_revenue' as ProportionalDeductionBase,
        targetMarginBp: marginBp,
      },
      notes,
    };

    const res = editing
      ? await pricingService.updateCareStructure(editing.id, payload)
      : await pricingService.createCareStructure(payload);

    setSaving(false);
    if (!res.ok) {
      showToast('error', res.error ?? 'Erro ao salvar estrutura de atendimento.');
      return;
    }
    await refresh();
    setModalOpen(false);
    showToast(
      'success',
      editing ? 'Estrutura de atendimento atualizada.' : 'Estrutura de atendimento criada.'
    );
  };

  const handleToggleActive = async (profile: CareStructureProfile) => {
    const res = await pricingService.toggleCareStructureActive(profile.id, !profile.active);
    if (!res.ok) {
      showToast('error', res.error ?? 'Erro ao alterar situação.');
      return;
    }
    await refresh();
    showToast(
      'success',
      profile.active ? 'Estrutura inativada.' : 'Estrutura reativada.'
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[#142D40]">
            Estruturas de atendimento e modelos econômicos
          </h2>
          <p className="text-xs text-[#64748B] mt-0.5">
            Configure clínica própria, consultório alugado, clínica parceira ou hospital. Um mesmo
            profissional pode possuir múltiplos perfis econômicos.
          </p>
        </div>
        <Button onClick={openCreate}>
          <Plus className="w-4 h-4" />
          Nova estrutura
        </Button>
      </div>

      {profiles.length === 0 ? (
        <EmptyState
          icon={<Building2 className="w-6 h-6" />}
          title="Nenhuma estrutura econômica cadastrada"
          description="Crie ao menos um perfil econômico para calcular custos fixos, hora clínica e precificação."
          action={<Button onClick={openCreate}>Criar primeira estrutura</Button>}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {profiles.map((profile) => {
            const prof = profile.professionalId ? profMap.get(profile.professionalId) : undefined;
            return (
              <div
                key={profile.id}
                className={`bg-white border rounded-xl p-5 space-y-3 ${
                  profile.active ? 'border-slate-200' : 'border-slate-200 opacity-70'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-sm font-semibold text-[#142D40]">{profile.name}</h3>
                      <span
                        className={`text-[11px] font-medium ${
                          profile.active ? 'text-emerald-700' : 'text-slate-500'
                        }`}
                      >
                        · {profile.active ? 'Ativo' : 'Inativo'}
                      </span>
                    </div>
                    <p className="text-xs text-[#64748B] mt-0.5">
                      Local físico: <strong className="text-[#172B3A]">{profile.locationName}</strong>
                      {prof && ` · Profissional: ${prof.name}`}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button size="sm" variant="secondary" onClick={() => openEdit(profile)}>
                      <Edit2 className="w-3.5 h-3.5" />
                      Editar
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => handleToggleActive(profile)}
                      title={profile.active ? 'Inativar perfil' : 'Reativar perfil'}
                    >
                      <Power className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs bg-[#F4F7FA] rounded-lg p-3">
                  <div>
                    <span className="text-[11px] text-[#64748B] block">Tipo de atuação</span>
                    <span className="font-medium text-[#172B3A]">
                      {CARE_STRUCTURE_MODEL_LABELS[profile.modelType]}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] text-[#64748B] block">Modelo de remuneração</span>
                    <span className="font-medium text-[#172B3A]">
                      {REMUNERATION_MODE_LABELS[profile.remuneration.mode]}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] text-[#64748B] block">Reconhecimento de receita</span>
                    <span className="font-medium text-[#172B3A]">
                      {profile.remuneration.isOwnRevenue
                        ? 'Receita própria'
                        : 'Honorário próprio (não fatura bruto)'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] text-[#64748B] block">Parâmetros padrão</span>
                    <span className="font-medium text-[#172B3A] tabular-nums">
                      Trib. {formatBasisPointsPercent(profile.defaultDeductions.taxRateBp)} · Margem{' '}
                      {formatBasisPointsPercent(profile.defaultDeductions.targetMarginBp)}
                    </span>
                  </div>
                </div>

                {(profile.remuneration.rentalHourlyCents ||
                  profile.remuneration.perProcedureHonorariumCents ||
                  profile.defaultDeductions.clinicRepasseRateBp > 0) && (
                  <div className="text-xs text-[#64748B] flex flex-wrap gap-x-4 gap-y-1">
                    {profile.remuneration.rentalHourlyCents ? (
                      <span>
                        Aluguel/hora:{' '}
                        <strong className="text-[#172B3A]">
                          {formatCentsBRL(profile.remuneration.rentalHourlyCents)}
                        </strong>
                      </span>
                    ) : null}
                    {profile.remuneration.perProcedureHonorariumCents ? (
                      <span>
                        Honorário padrão/proc.:{' '}
                        <strong className="text-[#172B3A]">
                          {formatCentsBRL(profile.remuneration.perProcedureHonorariumCents)}
                        </strong>
                      </span>
                    ) : null}
                    {profile.defaultDeductions.clinicRepasseRateBp > 0 ? (
                      <span>
                        Repasse à clínica:{' '}
                        <strong className="text-[#172B3A]">
                          {formatBasisPointsPercent(profile.defaultDeductions.clinicRepasseRateBp)}
                        </strong>{' '}
                        ({PROPORTIONAL_BASE_LABELS[profile.defaultDeductions.clinicRepasseBase]})
                      </span>
                    ) : null}
                  </div>
                )}

                <div className="text-[11px] text-[#64748B] border-t border-slate-100 pt-2">
                  Responsabilidade de despesas: Sala (
                  {EXPENSE_RESPONSIBILITY_LABELS[profile.responsibilities.structureRent]}),
                  Materiais cirúrgicos (
                  {EXPENSE_RESPONSIBILITY_LABELS[profile.responsibilities.surgicalMaterials]}),
                  Taxas hospitalares (
                  {EXPENSE_RESPONSIBILITY_LABELS[profile.responsibilities.hospitalFees]}).
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Form */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Editar estrutura de atendimento' : 'Nova estrutura de atendimento'}
        size="lg"
      >
        <form onSubmit={handleSave} className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <InputField
              id="cs-name"
              label="Nome do perfil econômico"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex.: Consultório Alugado por Hora — Centro"
            />
            <InputField
              id="cs-location"
              label="Estabelecimento / local físico"
              required
              value={locationName}
              onChange={(e) => setLocationName(e.target.value)}
              placeholder="Ex.: Hospital Santa Clara Demo"
              hint="Diferencia o local físico da organização detentora dos dados."
            />
            <SelectField
              id="cs-model-type"
              label="Tipo de atuação"
              value={modelType}
              onChange={(e) => handleModelTypeChange(e.target.value as CareStructureModelType)}
            >
              {(Object.keys(CARE_STRUCTURE_MODEL_LABELS) as CareStructureModelType[]).map((k) => (
                <option key={k} value={k}>
                  {CARE_STRUCTURE_MODEL_LABELS[k]}
                </option>
              ))}
            </SelectField>
            <SelectField
              id="cs-prof"
              label="Profissional vinculado (opcional)"
              value={professionalId}
              onChange={(e) => setProfessionalId(e.target.value)}
            >
              <option value="">Compartilhado pela equipe / clínica</option>
              {professionals.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — {p.specialty}
                </option>
              ))}
            </SelectField>
            <SelectField
              id="cs-clinic"
              label="Vincular à clínica cadastrada (se aplicável)"
              value={clinicId}
              onChange={(e) => setClinicId(e.target.value)}
            >
              <option value="">Local externo (não é a sede cadastrada)</option>
              {snapshot && (
                <option value={snapshot.clinic.id}>{snapshot.clinic.tradeName}</option>
              )}
            </SelectField>
            <SelectField
              id="cs-rem-mode"
              label="Modelo de remuneração e contratação"
              value={remMode}
              onChange={(e) => {
                const next = e.target.value as RemunerationContractMode;
                setRemMode(next);
                if (next === 'honorario_por_procedimento' || next === 'honorario_fixo_recebido') {
                  setIsOwnRevenue(false);
                } else {
                  setIsOwnRevenue(true);
                }
              }}
            >
              {(Object.keys(REMUNERATION_MODE_LABELS) as RemunerationContractMode[]).map((k) => (
                <option key={k} value={k}>
                  {REMUNERATION_MODE_LABELS[k]}
                </option>
              ))}
            </SelectField>
          </div>

          <div className="bg-[#F4F7FA] border border-slate-200 rounded-lg p-3.5 space-y-3">
            <div className="text-xs font-semibold text-[#142D40]">
              Parâmetros contratuais e de receita
            </div>
            <label className="flex items-start gap-2 text-xs text-[#172B3A] cursor-pointer">
              <input
                type="checkbox"
                checked={isOwnRevenue}
                onChange={(e) => setIsOwnRevenue(e.target.checked)}
                className="mt-0.5 rounded border-slate-300"
              />
              <span>
                A receita bruta cobrada do paciente pertence a este perfil (desmarque quando
                receber apenas honorário em clínica parceira ou hospital, evitando somar o
                faturamento de terceiros como receita própria).
              </span>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <InputField
                id="cs-rent-fixed"
                label="Aluguel fixo mensal (R$)"
                value={rentalFixedInput}
                onChange={(e) => setRentalFixedInput(e.target.value)}
                placeholder="0,00"
              />
              <InputField
                id="cs-rent-hour"
                label="Aluguel por hora (R$)"
                value={rentalHourlyInput}
                onChange={(e) => setRentalHourlyInput(e.target.value)}
                placeholder="0,00"
              />
              <InputField
                id="cs-per-proc"
                label="Honorário padrão/proc. (R$)"
                value={perProcHonorariumInput}
                onChange={(e) => setPerProcHonorariumInput(e.target.value)}
                placeholder="0,00"
              />
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-3">
            <div className="text-xs font-semibold text-[#142D40]">
              Deduções proporcionais padrão e bases de cálculo (parâmetros gerenciais)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <InputField
                id="cs-tax"
                label="Tributos proporcionais (%)"
                value={taxPercent}
                onChange={(e) => setTaxPercent(e.target.value)}
              />
              <SelectField
                id="cs-tax-base"
                label="Base dos tributos"
                value={taxBase}
                onChange={(e) => setTaxBase(e.target.value as ProportionalDeductionBase)}
              >
                {(Object.keys(PROPORTIONAL_BASE_LABELS) as ProportionalDeductionBase[]).map((b) => (
                  <option key={b} value={b}>
                    {PROPORTIONAL_BASE_LABELS[b]}
                  </option>
                ))}
              </SelectField>

              <InputField
                id="cs-card"
                label="Taxa de cartão padrão (%)"
                value={cardPercent}
                onChange={(e) => setCardPercent(e.target.value)}
              />
              <SelectField
                id="cs-card-base"
                label="Base da taxa de cartão"
                value={cardBase}
                onChange={(e) => setCardBase(e.target.value as ProportionalDeductionBase)}
              >
                {(Object.keys(PROPORTIONAL_BASE_LABELS) as ProportionalDeductionBase[]).map((b) => (
                  <option key={b} value={b}>
                    {PROPORTIONAL_BASE_LABELS[b]}
                  </option>
                ))}
              </SelectField>

              <InputField
                id="cs-share"
                label="Repasse percentual à clínica (%)"
                value={clinicSharePercent}
                onChange={(e) => setClinicSharePercent(e.target.value)}
              />
              <SelectField
                id="cs-share-base"
                label="Base do repasse à clínica"
                value={clinicShareBase}
                onChange={(e) => setClinicShareBase(e.target.value as ProportionalDeductionBase)}
              >
                {(Object.keys(PROPORTIONAL_BASE_LABELS) as ProportionalDeductionBase[]).map((b) => (
                  <option key={b} value={b}>
                    {PROPORTIONAL_BASE_LABELS[b]}
                  </option>
                ))}
              </SelectField>

              <InputField
                id="cs-comm"
                label="Comissão padrão (%)"
                value={commissionPercent}
                onChange={(e) => setCommissionPercent(e.target.value)}
              />
              <InputField
                id="cs-margin"
                label="Margem desejada sobre receita (%)"
                value={targetMarginPercent}
                onChange={(e) => setTargetMarginPercent(e.target.value)}
              />
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-3">
            <div className="text-xs font-semibold text-[#142D40]">
              Responsabilidade pelas despesas (despesas de terceiros não entram no custo próprio)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {RESPONSIBILITY_FIELDS.map((field) => (
                <SelectField
                  key={field.key}
                  id={`resp-${field.key}`}
                  label={field.label}
                  value={responsibilities[field.key]}
                  onChange={(e) =>
                    setResponsibilities((prev) => ({
                      ...prev,
                      [field.key]: e.target.value as ExpenseResponsibilityParty,
                    }))
                  }
                >
                  {(Object.keys(EXPENSE_RESPONSIBILITY_LABELS) as ExpenseResponsibilityParty[]).map(
                    (p) => (
                      <option key={p} value={p}>
                        {EXPENSE_RESPONSIBILITY_LABELS[p]}
                      </option>
                    )
                  )}
                </SelectField>
              ))}
            </div>
          </div>

          <TextareaField
            id="cs-notes"
            label="Descrição / observações"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
          />

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Salvando...' : editing ? 'Salvar alterações' : 'Criar estrutura'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
