import React, { useEffect, useState } from 'react';
import { Building2, CheckCircle2, Layers, Plus, Save, Sparkles } from 'lucide-react';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { InputField, SelectField } from '@/src/components/ui/FormFields';
import {
  ONBOARDING_PRESET_DEFINITIONS,
  ORGANIZATION_BUSINESS_MODEL_LABELS,
} from '@/src/domain/organization/organizationAndTeamRules';
import { organizationService } from '@/src/services/organizationService';
import type {
  ClinicDataSnapshot,
  OnboardingProfilePreset,
  OrganizationBusinessModel,
  ServiceLocationKind,
  ServiceLocationOwnership,
} from '@/src/types/models';

const WIZARD_STEPS = [
  '1. Perfil operacional',
  '2. Identificação institucional',
  '3. Especialidades',
  '4. Primeiro local (opcional)',
  '5. Primeira sala (opcional)',
  '6. Escopo de equipe',
  '7. Política de agenda',
  '8. Locais externos',
  '9. Departamentos opcionais',
  '10. Confirmação não destrutiva',
] as const;

interface Props {
  snapshot: ClinicDataSnapshot;
  onRefresh: () => Promise<void>;
}

export function OrganizationStructureTab({ snapshot, onRefresh }: Props) {
  const { showToast } = useToast();
  const profile = snapshot.organizationProfiles?.[0];
  const departments = snapshot.departments ?? [];

  const [commercialName, setCommercialName] = useState(profile?.commercialName ?? snapshot.clinic.tradeName);
  const [legalName, setLegalName] = useState(profile?.legalName ?? snapshot.organization.name);
  const [entityKind, setEntityKind] = useState<'profissional_autonomo' | 'pessoa_juridica'>(
    profile?.entityKind ?? 'pessoa_juridica'
  );
  const [businessModel, setBusinessModel] = useState<OrganizationBusinessModel>(
    profile?.businessModel ?? 'centro_multidisciplinar'
  );
  const [requiresOwnClinic, setRequiresOwnClinic] = useState<boolean>(
    profile?.requiresOwnPhysicalClinic ?? true
  );
  const [taxIdDemo, setTaxIdDemo] = useState(profile?.taxIdDemo ?? '');
  const [specialtiesText, setSpecialtiesText] = useState(
    (profile?.specialties ?? ['Odontologia Clínica', 'Pediatria']).join(', ')
  );
  const [phone, setPhone] = useState(profile?.phone ?? snapshot.clinic.phone);
  const [email, setEmail] = useState(profile?.email ?? snapshot.clinic.email);
  const [address, setAddress] = useState(profile?.address ?? snapshot.clinic.address);
  const [adminResp, setAdminResp] = useState(profile?.administrativeResponsibleName ?? '');
  const [techResp, setTechResp] = useState(profile?.technicalResponsibleName ?? '');
  const [savingProfile, setSavingProfile] = useState(false);

  // Departamento
  const [deptName, setDeptName] = useState('');
  const [deptCoordinator, setDeptCoordinator] = useState('');
  const [deptDescription, setDeptDescription] = useState('');

  // Onboarding Wizard (10 etapas, 5 perfis, pular etapas opcionais)
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState(0);
  const [preset, setPreset] = useState<OnboardingProfilePreset>(
    profile?.onboardingPreset ?? 'dentista_autonomo'
  );
  const [wizName, setWizName] = useState(profile?.commercialName ?? 'Consultório Demo');
  const [wizLocName, setWizLocName] = useState('');
  const [wizLocOwnership, setWizLocOwnership] = useState<ServiceLocationOwnership>('local_externo');
  const [wizLocKind, setWizLocKind] = useState<ServiceLocationKind>('consultorio_alugado');
  const [wizRoomName, setWizRoomName] = useState('');
  const [applyingWizard, setApplyingWizard] = useState(false);

  useEffect(() => {
    if (!profile) return;
    setCommercialName(profile.commercialName);
    setLegalName(profile.legalName ?? '');
    setEntityKind(profile.entityKind);
    setBusinessModel(profile.businessModel);
    setRequiresOwnClinic(profile.requiresOwnPhysicalClinic);
    setTaxIdDemo(profile.taxIdDemo ?? '');
    setSpecialtiesText(profile.specialties.join(', '));
    setPhone(profile.phone ?? '');
    setEmail(profile.email ?? '');
    setAddress(profile.address ?? '');
    setAdminResp(profile.administrativeResponsibleName ?? '');
    setTechResp(profile.technicalResponsibleName ?? '');
  }, [profile]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    const res = await organizationService.saveOrganizationProfile({
      commercialName,
      legalName,
      entityKind,
      taxIdDemo,
      taxIdKind: entityKind === 'profissional_autonomo' ? 'cpf_demo' : 'cnpj_demo',
      businessModel,
      requiresOwnPhysicalClinic: entityKind === 'profissional_autonomo' ? false : requiresOwnClinic,
      specialties: specialtiesText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      phone,
      email,
      address,
      administrativeResponsibleName: adminResp,
      technicalResponsibleName: techResp,
    });
    setSavingProfile(false);
    if (!res.ok) {
      showToast({ variant: 'error', title: 'Erro ao salvar perfil organizacional', description: res.error });
      return;
    }
    await onRefresh();
    showToast({
      variant: 'success',
      title: 'Perfil organizacional salvo',
      description:
        entityKind === 'profissional_autonomo'
          ? 'Perfil autônomo configurado sem exigir clínica própria, departamentos ou colaboradores.'
          : 'Estrutura organizacional atualizada no armazenamento demonstrativo.',
    });
  };

  const handleCreateDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await organizationService.createDepartment({
      name: deptName,
      coordinatorName: deptCoordinator,
      description: deptDescription,
    });
    if (!res.ok) {
      showToast({ variant: 'error', title: 'Erro ao criar departamento', description: res.error });
      return;
    }
    setDeptName('');
    setDeptCoordinator('');
    setDeptDescription('');
    await onRefresh();
    showToast({ variant: 'success', title: 'Departamento cadastrado' });
  };

  const handleApplyWizard = async () => {
    setApplyingWizard(true);
    const res = await organizationService.applyOnboardingWizard({
      preset,
      commercialName: wizName,
      createFirstLocation: wizLocName.trim()
        ? {
            name: wizLocName.trim(),
            ownership: wizLocOwnership,
            kind: wizLocKind,
          }
        : undefined,
      createFirstRoomName: wizRoomName.trim() || undefined,
    });
    setApplyingWizard(false);
    if (!res.ok) {
      showToast({ variant: 'error', title: 'Erro no assistente', description: res.error });
      return;
    }
    setWizardOpen(false);
    setWizardStep(0);
    await onRefresh();
    showToast({
      variant: 'success',
      title: 'Configuração inicial aplicada (não destrutiva)',
      description: `Perfil "${ONBOARDING_PRESET_DEFINITIONS[preset].title}" salvo preservando todos os dados existentes.`,
    });
  };

  const presetDef = ONBOARDING_PRESET_DEFINITIONS[preset];

  return (
    <div className="space-y-6">
      {/* Banner + Atalho Onboarding */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#142D40]">
            <Sparkles className="w-4 h-4 text-[#24677D]" />
            Assistente de Configuração Inicial (10 etapas · 5 perfis)
          </div>
          <p className="text-xs text-[#64748B] max-w-2xl leading-relaxed">
            Reconfigure a estrutura para profissional autônomo (sem exigir clínica física própria,
            departamentos ou funcionários) ou clínica multidisciplinar de forma 100% não destrutiva.
          </p>
        </div>
        <Button
          variant="primary"
          size="sm"
          onClick={() => {
            setWizardOpen((prev) => !prev);
            setWizardStep(0);
          }}
        >
          {wizardOpen ? 'Fechar assistente' : 'Abrir assistente guiado'}
        </Button>
      </div>

      {/* Onboarding Wizard Panel */}
      {wizardOpen && (
        <section className="bg-white border-2 border-[#24677D]/30 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-sm font-semibold text-[#142D40]">
                {WIZARD_STEPS[wizardStep]} (Etapa {wizardStep + 1} de {WIZARD_STEPS.length})
              </h2>
              <p className="text-xs text-[#64748B]">
                Etapas opcionais podem ser puladas a qualquer momento. Nenhum registro existente é apagado.
              </p>
            </div>
            <div className="flex flex-wrap gap-1">
              {WIZARD_STEPS.map((label, idx) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => setWizardStep(idx)}
                  className={`w-6 h-6 rounded text-[11px] font-mono cursor-pointer ${
                    idx === wizardStep
                      ? 'bg-[#142D40] text-white'
                      : idx < wizardStep
                        ? 'bg-[#24677D]/15 text-[#142D40]'
                        : 'bg-slate-100 text-[#64748B]'
                  }`}
                  title={label}
                >
                  {idx + 1}
                </button>
              ))}
            </div>
          </div>

          {wizardStep === 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {(Object.keys(ONBOARDING_PRESET_DEFINITIONS) as OnboardingProfilePreset[]).map(
                (key) => {
                  const item = ONBOARDING_PRESET_DEFINITIONS[key];
                  const selected = preset === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setPreset(key);
                        setWizLocOwnership(
                          item.requiresOwnPhysicalClinic ? 'unidade_propria' : 'local_externo'
                        );
                        setWizLocKind(
                          item.requiresOwnPhysicalClinic ? 'unidade_propria' : 'consultorio_alugado'
                        );
                      }}
                      className={`text-left p-3.5 rounded-lg border transition-colors cursor-pointer ${
                        selected
                          ? 'border-[#24677D] bg-[#24677D]/5'
                          : 'border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="text-xs font-semibold text-[#142D40]">{item.title}</div>
                      <p className="text-[11px] text-[#64748B] mt-1 leading-relaxed">
                        {item.subtitle}
                      </p>
                      <div className="mt-2 text-[10px] font-medium text-[#24677D]">
                        {item.requiresOwnPhysicalClinic
                          ? 'Unidade própria recomendada'
                          : 'Sem clínica própria obrigatória'}
                      </div>
                    </button>
                  );
                }
              )}
            </div>
          )}

          {wizardStep === 1 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <InputField
                label="Nome comercial / Nome profissional"
                required
                value={wizName}
                onChange={(e) => setWizName(e.target.value)}
              />
              <div className="text-xs text-[#64748B] bg-[#F4F7FA] rounded-lg p-3">
                <div className="font-semibold text-[#172B3A]">Resumo do perfil escolhido</div>
                <p className="mt-1">{presetDef.recommendedStepsSummary}</p>
              </div>
            </div>
          )}

          {wizardStep === 2 && (
            <div className="text-xs text-[#172B3A] bg-[#F4F7FA] rounded-lg p-4 space-y-1">
              <div className="font-semibold">Especialidades iniciais sugeridas</div>
              <p className="text-[#64748B]">{presetDef.defaultSpecialties.join(' · ')}</p>
            </div>
          )}

          {wizardStep === 3 && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <InputField
                label="Nome do primeiro local (opcional)"
                placeholder="Ex.: Consultório Alugado Centro (pule se desejar)"
                value={wizLocName}
                onChange={(e) => setWizLocName(e.target.value)}
              />
              <SelectField
                label="Natureza do local"
                value={wizLocOwnership}
                onChange={(e) => setWizLocOwnership(e.target.value as ServiceLocationOwnership)}
                options={[
                  { value: 'unidade_propria', label: 'Unidade própria' },
                  { value: 'local_externo', label: 'Local externo (alugado/parceiro/hospital)' },
                ]}
              />
              <SelectField
                label="Tipo de estabelecimento"
                value={wizLocKind}
                onChange={(e) => setWizLocKind(e.target.value as ServiceLocationKind)}
                options={[
                  { value: 'unidade_propria', label: 'Unidade própria' },
                  { value: 'consultorio_alugado', label: 'Consultório alugado' },
                  { value: 'clinica_parceira', label: 'Clínica parceira' },
                  { value: 'hospital', label: 'Hospital' },
                  { value: 'atendimento_domiciliar', label: 'Atendimento domiciliar' },
                ]}
              />
            </div>
          )}

          {wizardStep === 4 && (
            <div className="max-w-md">
              <InputField
                label="Primeira sala de atendimento (opcional)"
                placeholder="Ex.: Consultório 01 (pode deixar em branco)"
                value={wizRoomName}
                onChange={(e) => setWizRoomName(e.target.value)}
              />
            </div>
          )}

          {wizardStep >= 5 && wizardStep <= 8 && (
            <div className="bg-[#F4F7FA] rounded-lg p-4 text-xs text-[#172B3A] space-y-1.5">
              <div className="font-semibold text-[#142D40]">{WIZARD_STEPS[wizardStep]}</div>
              <p className="text-[#64748B]">
                {wizardStep === 5 &&
                  (presetDef.enableTeamsModule
                    ? 'Módulo de equipes habilitado (colaboradores podem ser cadastrados com ou sem acesso ao aplicativo).'
                    : 'Modo enxuto para profissional autônomo: módulo de equipes opcional e desabilitado por padrão.')}
                {wizardStep === 6 &&
                  `Duração padrão sugerida de atendimento: ${presetDef.defaultDurationMinutes} minutos, com suporte a agenda multi-local.`}
                {wizardStep === 7 &&
                  'Locais externos (hospitais, clínicas parceiras, consultórios alugados) mantêm isolamento rigoroso dos prontuários da sua organização.'}
                {wizardStep === 8 &&
                  'Departamentos são totalmente opcionais e podem ser criados apenas quando a operação exigir.'}
              </p>
            </div>
          )}

          {wizardStep === 9 && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-4 text-xs text-emerald-900 space-y-1">
              <div className="font-semibold flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                Pronto para aplicar a configuração inicial (não destrutiva)
              </div>
              <p>
                Perfil: <strong>{presetDef.title}</strong> · Nome: <strong>{wizName}</strong> ·
                Clínica própria obrigatória:{' '}
                <strong>{presetDef.requiresOwnPhysicalClinic ? 'Sim' : 'Não (autônomo)'}</strong>.
              </p>
            </div>
          )}

          <div className="flex items-center justify-between pt-2 border-t border-slate-100">
            <Button
              variant="secondary"
              size="sm"
              disabled={wizardStep === 0}
              onClick={() => setWizardStep((s) => Math.max(0, s - 1))}
            >
              Etapa anterior
            </Button>
            <div className="flex items-center gap-2">
              {wizardStep < WIZARD_STEPS.length - 1 ? (
                <>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setWizardStep(WIZARD_STEPS.length - 1)}
                  >
                    Pular para conclusão
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => setWizardStep((s) => Math.min(WIZARD_STEPS.length - 1, s + 1))}
                  >
                    Avançar
                  </Button>
                </>
              ) : (
                <Button
                  variant="primary"
                  size="sm"
                  disabled={applyingWizard}
                  onClick={() => void handleApplyWizard()}
                >
                  {applyingWizard ? 'Aplicando...' : 'Aplicar configuração inicial'}
                </Button>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Formulário da Estrutura Organizacional */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
        <div className="flex items-center gap-2 mb-4">
          <Building2 className="w-4 h-4 text-[#24677D]" />
          <h2 className="text-sm font-semibold text-[#142D40]">
            Identidade Organizacional e Modelo Operacional
          </h2>
        </div>

        <form onSubmit={(e) => void handleSaveProfile(e)} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <InputField
              label="Nome comercial / profissional"
              required
              value={commercialName}
              onChange={(e) => setCommercialName(e.target.value)}
            />
            <InputField
              label="Razão social (opcional)"
              value={legalName}
              onChange={(e) => setLegalName(e.target.value)}
            />
            <SelectField
              label="Natureza organizacional"
              value={entityKind}
              onChange={(e) => {
                const next = e.target.value as 'profissional_autonomo' | 'pessoa_juridica';
                setEntityKind(next);
                if (next === 'profissional_autonomo') {
                  setBusinessModel('profissional_autonomo');
                  setRequiresOwnClinic(false);
                }
              }}
              options={[
                { value: 'profissional_autonomo', label: 'Profissional autônomo (PF/individual)' },
                { value: 'pessoa_juridica', label: 'Pessoa jurídica / Clínica / Rede' },
              ]}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <SelectField
              label="Modelo operacional"
              value={businessModel}
              onChange={(e) => setBusinessModel(e.target.value as OrganizationBusinessModel)}
              options={(
                Object.keys(ORGANIZATION_BUSINESS_MODEL_LABELS) as OrganizationBusinessModel[]
              ).map((k) => ({ value: k, label: ORGANIZATION_BUSINESS_MODEL_LABELS[k] }))}
            />
            <InputField
              label="CPF / CNPJ demonstrativo (opcional)"
              value={taxIdDemo}
              onChange={(e) => setTaxIdDemo(e.target.value)}
              placeholder="Apenas dado fictício"
            />
            <InputField
              label="Especialidades (separadas por vírgula)"
              value={specialtiesText}
              onChange={(e) => setSpecialtiesText(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <InputField
              label="Telefone institucional"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
            <InputField
              label="E-mail institucional (fictício)"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <InputField
              label="Responsável técnico / administrativo"
              value={techResp || adminResp}
              onChange={(e) => {
                setTechResp(e.target.value);
                setAdminResp(e.target.value);
              }}
            />
          </div>

          <InputField
            label="Endereço sede (opcional para autônomo)"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
          />

          <div className="flex items-center justify-between pt-2">
            <span className="text-xs text-[#64748B]">
              {entityKind === 'profissional_autonomo'
                ? 'Modo autônomo: não exige unidade física própria, departamentos ou funcionários.'
                : 'Diferencia explicitamente organização proprietária, unidades físicas e locais externos.'}
            </span>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={savingProfile}
              icon={<Save className="w-3.5 h-3.5" />}
            >
              {savingProfile ? 'Salvando...' : 'Salvar estrutura'}
            </Button>
          </div>
        </form>
      </section>

      {/* Departamentos Opcionais */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-[#24677D]" />
          <h2 className="text-sm font-semibold text-[#142D40]">
            Departamentos e Áreas Internas (Opcional)
          </h2>
        </div>

        <form onSubmit={(e) => void handleCreateDepartment(e)} className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          <InputField
            label="Nome do departamento"
            required
            placeholder="Ex.: Núcleo Cirúrgico"
            value={deptName}
            onChange={(e) => setDeptName(e.target.value)}
          />
          <InputField
            label="Coordenação"
            placeholder="Responsável (opcional)"
            value={deptCoordinator}
            onChange={(e) => setDeptCoordinator(e.target.value)}
          />
          <InputField
            label="Descrição breve"
            placeholder="Escopo administrativo"
            value={deptDescription}
            onChange={(e) => setDeptDescription(e.target.value)}
          />
          <Button type="submit" variant="secondary" size="sm" icon={<Plus className="w-3.5 h-3.5" />}>
            Adicionar departamento
          </Button>
        </form>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-[#64748B]">
                <th className="py-2 pr-3 font-medium">Código</th>
                <th className="py-2 pr-3 font-medium">Departamento</th>
                <th className="py-2 pr-3 font-medium">Coordenação</th>
                <th className="py-2 pr-3 font-medium">Situação</th>
                <th className="py-2 text-right font-medium">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {departments.map((d) => (
                <tr key={d.id}>
                  <td className="py-2.5 pr-3 font-mono text-[#64748B]">{d.code ?? '-'}</td>
                  <td className="py-2.5 pr-3 font-medium text-[#172B3A]">
                    <div>{d.name}</div>
                    {d.description && (
                      <div className="text-[11px] font-normal text-[#64748B]">{d.description}</div>
                    )}
                  </td>
                  <td className="py-2.5 pr-3 text-[#64748B]">{d.coordinatorName ?? '-'}</td>
                  <td className="py-2.5 pr-3">
                    <span
                      className={`text-[11px] font-medium ${
                        d.active ? 'text-emerald-700' : 'text-slate-500'
                      }`}
                    >
                      {d.active ? 'Ativo' : 'Inativo'}
                    </span>
                  </td>
                  <td className="py-2.5 text-right">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={async () => {
                        const res = await organizationService.toggleDepartmentActive(d.id);
                        if (res.ok) await onRefresh();
                      }}
                    >
                      {d.active ? 'Inativar' : 'Reativar'}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
