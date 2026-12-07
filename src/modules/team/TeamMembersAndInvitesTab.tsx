import React, { useState } from 'react';
import { MailPlus, ShieldAlert, Stethoscope, UserCheck, Users } from 'lucide-react';
import type { RoleCode } from '@/shared/authContracts';
import { ROLE_CATALOG } from '@/shared/rbacCatalog';
import { useSession } from '@/src/app/SessionContext';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import { InputField, SelectField } from '@/src/components/ui/FormFields';
import { getTodayIsoDate } from '@/src/lib/date';
import { teamService } from '@/src/services/teamService';
import {
  STANDARD_PROFESSIONS,
  type ClinicDataSnapshot,
  type ProfessionalLinkType,
} from '@/src/types/models';

interface Props {
  snapshot: ClinicDataSnapshot;
  onRefresh: () => Promise<void>;
}

export function TeamMembersAndInvitesTab({ snapshot, onRefresh }: Props) {
  const { session, activeRoleCode, effectivePermissions, activeProfessional } = useSession();
  const { showToast } = useToast();
  const todayIso = getTodayIsoDate(snapshot.clinic.timezone);

  const locations = snapshot.serviceLocations ?? [];
  const extProfiles = snapshot.professionalExtendedProfiles ?? [];
  const orgLinks = snapshot.professionalOrgLinks ?? [];
  const employees = snapshot.employeeProfiles ?? [];
  const teams = snapshot.organizationTeams ?? [];
  const invitations = snapshot.accessInvitations ?? [];

  const extByProf = new Map(extProfiles.map((e) => [e.professionalId, e]));
  const linkByProf = new Map(orgLinks.map((l) => [l.professionalId, l]));

  // Novo profissional avançado
  const [profName, setProfName] = useState('');
  const [profCategory, setProfCategory] = useState<string>('Cirurgião-dentista');
  const [customProfLabel, setCustomProfLabel] = useState('');
  const [profSpecialties, setProfSpecialties] = useState('Odontologia Clínica');
  const [profCouncil, setProfCouncil] = useState('CRO-AL');
  const [profReg, setProfReg] = useState('');
  const [profPhone, setProfPhone] = useState('(82) 99000-0000');
  const [profEmail, setProfEmail] = useState('');
  const [profLinkType, setProfLinkType] = useState<ProfessionalLinkType>('parceiro');

  // Confirmação de desligamento seguro
  const [terminateTargetId, setTerminateTargetId] = useState<string | null>(null);

  // Novo colaborador (com ou sem acesso)
  const [empName, setEmpName] = useState('');
  const [empTitle, setEmpTitle] = useState('');
  const [empPhone, setEmpPhone] = useState('(82) 99000-0200');
  const [empEmail, setEmpEmail] = useState('');
  const [empLinkType, setEmpLinkType] = useState('CLT (declarado)');
  const [empHasAccess, setEmpHasAccess] = useState(false);

  // Nova equipe
  const [teamName, setTeamName] = useState('');
  const [teamCategory, setTeamCategory] = useState('Assistencial');
  const [teamCoord, setTeamCoord] = useState('');

  // Novo convite demonstrativo
  const [invName, setInvName] = useState('');
  const [invEmail, setInvEmail] = useState('');
  const [invRole, setInvRole] = useState<RoleCode>('receptionist');
  const [invClinical, setInvClinical] = useState(false);

  const handleCreateProfessional = async (e: React.FormEvent) => {
    e.preventDefault();
    const finalProfession =
      profCategory === 'Outro' && customProfLabel.trim() ? customProfLabel.trim() : profCategory;
    const res = await teamService.createExtendedProfessional({
      name: profName,
      profession: finalProfession,
      isCustomProfession: profCategory === 'Outro',
      specialties: profSpecialties
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      council: profCouncil,
      registrationNumber: profReg,
      phone: profPhone,
      email: profEmail || 'profissional.demo@example.com',
      linkType: profLinkType,
      startDate: todayIso,
      serviceLocationIds: locations[0] ? [locations[0].id] : [],
    });
    if (!res.ok) {
      showToast({ variant: 'error', title: 'Erro ao cadastrar profissional', description: res.error });
      return;
    }
    setProfName('');
    setProfReg('');
    setProfEmail('');
    setCustomProfLabel('');
    await onRefresh();
    showToast({
      variant: 'success',
      title: 'Profissional cadastrado',
      description: 'Registro profissional salvo como não verificado externamente (ambiente demo).',
    });
  };

  const handleConfirmTerminate = async () => {
    if (!terminateTargetId) return;
    const res = await teamService.terminateOrSuspendProfessionalLink({
      professionalId: terminateTargetId,
      nextStatus: 'encerrado',
      endDate: todayIso,
      reason: 'Encerramento administrativo demonstrativo.',
    });
    setTerminateTargetId(null);
    if (!res.ok || !res.data) {
      showToast({ variant: 'error', title: 'Erro no desligamento', description: res.error });
      return;
    }
    await onRefresh();
    showToast({
      variant: 'info',
      title: 'Vínculo encerrado com preservação integral de histórico',
      description: `${res.data.pendingReviewAppointmentIds.length} agendamento(s) futuro(s) sinalizado(s) para revisão manual.`,
    });
  };

  const handleCreateEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await teamService.createEmployee({
      fullName: empName,
      jobTitle: empTitle,
      phone: empPhone,
      email: empEmail || 'colaborador.demo@example.com',
      startDate: todayIso,
      declaredLinkType: empLinkType,
      serviceLocationId: locations[0]?.id,
      hasAppAccess: empHasAccess,
    });
    if (!res.ok) {
      showToast({ variant: 'error', title: 'Erro ao cadastrar colaborador', description: res.error });
      return;
    }
    setEmpName('');
    setEmpTitle('');
    setEmpEmail('');
    await onRefresh();
    showToast({
      variant: 'success',
      title: 'Colaborador cadastrado',
      description: empHasAccess
        ? 'Marcado com necessidade de acesso (vincule via convite demonstrativo).'
        : 'Cadastrado sem conta de acesso ao aplicativo.',
    });
  };

  const handleCreateTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await teamService.createTeam({
      name: teamName,
      category: teamCategory,
      coordinatorName: teamCoord,
      serviceLocationId: locations[0]?.id,
      members: [],
    });
    if (!res.ok) {
      showToast({ variant: 'error', title: 'Erro ao criar equipe', description: res.error });
      return;
    }
    setTeamName('');
    setTeamCoord('');
    await onRefresh();
    showToast({ variant: 'success', title: 'Equipe criada' });
  };

  const handleCreateInvitation = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await teamService.createAccessInvitation({
      inviteeName: invName,
      inviteeEmail: invEmail,
      targetKind: 'employee',
      roleCode: invRole,
      hasClinicalCareLink: invClinical,
      actorRoleCode: activeRoleCode,
      actorPermissions: effectivePermissions,
      actorUserId: session?.userId ?? 'demo-user',
      actorName: activeProfessional?.name ?? 'Administrador Demo',
    });
    if (!res.ok) {
      showToast({
        variant: 'error',
        title: 'Convite bloqueado pela política de segurança',
        description: res.error,
      });
      return;
    }
    setInvName('');
    setInvEmail('');
    await onRefresh();
    showToast({
      variant: 'success',
      title: 'Convite demonstrativo registrado',
      description: 'Nenhum e-mail real foi enviado (fluxo demonstrativo local).',
    });
  };

  return (
    <div className="space-y-6">
      {/* Profissionais de Saúde e Vínculos */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Stethoscope className="w-4 h-4 text-[#24677D]" />
            <h2 className="text-sm font-semibold text-[#142D40]">
              Profissionais de Saúde e Vínculos Organizacionais
            </h2>
          </div>
          <span className="text-[11px] text-[#64748B]">
            Conselhos informados não são consultados em bases externas · Desligamento preserva todo histórico.
          </span>
        </div>

        <form onSubmit={(e) => void handleCreateProfessional(e)} className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          <InputField
            label="Nome completo"
            required
            placeholder="Ex.: Dra. Demo Almeida"
            value={profName}
            onChange={(e) => setProfName(e.target.value)}
          />
          <SelectField
            label="Profissão"
            value={profCategory}
            onChange={(e) => setProfCategory(e.target.value)}
            options={STANDARD_PROFESSIONS.map((p) => ({ value: p, label: p }))}
          />
          {profCategory === 'Outro' ? (
            <InputField
              label="Profissão personalizada"
              required
              placeholder="Ex.: Biomédico"
              value={customProfLabel}
              onChange={(e) => setCustomProfLabel(e.target.value)}
            />
          ) : (
            <InputField
              label="Especialidades (vírgula)"
              value={profSpecialties}
              onChange={(e) => setProfSpecialties(e.target.value)}
            />
          )}
          <SelectField
            label="Tipo de vínculo"
            value={profLinkType}
            onChange={(e) => setProfLinkType(e.target.value as ProfessionalLinkType)}
            options={[
              { value: 'proprietario', label: 'Proprietário' },
              { value: 'socio', label: 'Sócio' },
              { value: 'contratado', label: 'Contratado' },
              { value: 'prestador_servicos', label: 'Prestador de serviços' },
              { value: 'parceiro', label: 'Parceiro' },
              { value: 'associado', label: 'Associado' },
              { value: 'temporario', label: 'Temporário' },
            ]}
          />
          <InputField label="Conselho" required value={profCouncil} onChange={(e) => setProfCouncil(e.target.value)} />
          <InputField
            label="Registro (fictício)"
            required
            placeholder="00099-DEMO"
            value={profReg}
            onChange={(e) => setProfReg(e.target.value)}
          />
          <InputField
            label="E-mail (fictício)"
            placeholder="prof.demo@example.com"
            value={profEmail}
            onChange={(e) => setProfEmail(e.target.value)}
          />
          <Button type="submit" variant="primary" size="sm">
            Cadastrar profissional
          </Button>
        </form>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-[#64748B]">
                <th className="py-2 pr-3 font-medium">Profissional</th>
                <th className="py-2 pr-3 font-medium">Profissão / Especialidades</th>
                <th className="py-2 pr-3 font-medium">Registro (não verificado)</th>
                <th className="py-2 pr-3 font-medium">Vínculo</th>
                <th className="py-2 pr-3 font-medium">Situação</th>
                <th className="py-2 text-right font-medium">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {snapshot.professionals.map((p) => {
                const ext = extByProf.get(p.id);
                const link = linkByProf.get(p.id);
                return (
                  <tr key={p.id}>
                    <td className="py-2.5 pr-3 font-medium text-[#172B3A]">{p.name}</td>
                    <td className="py-2.5 pr-3 text-[#64748B]">
                      {ext?.profession ?? p.category} ·{' '}
                      {(ext?.specialties ?? [p.specialty]).join(', ')}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[#64748B]">
                      {p.council} {p.registrationNumber}
                    </td>
                    <td className="py-2.5 pr-3 text-[#64748B]">
                      {link ? `${link.linkType.replace(/_/g, ' ')} (${link.status})` : 'ativo'}
                    </td>
                    <td className="py-2.5 pr-3">
                      <span className={p.active ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}>
                        {p.active ? 'Ativo' : 'Encerrado (histórico preservado)'}
                      </span>
                    </td>
                    <td className="py-2.5 text-right">
                      {p.active && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setTerminateTargetId(p.id)}
                        >
                          Encerrar vínculo
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Colaboradores (com e sem acesso ao sistema) + Equipes */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-[#24677D]" />
            <h2 className="text-sm font-semibold text-[#142D40]">
              Colaboradores Administrativos e Operacionais
            </h2>
          </div>

          <form onSubmit={(e) => void handleCreateEmployee(e)} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <InputField
              label="Nome completo"
              required
              placeholder="Ex.: Colaborador Demo 004"
              value={empName}
              onChange={(e) => setEmpName(e.target.value)}
            />
            <InputField
              label="Cargo / Função"
              required
              placeholder="Ex.: Auxiliar administrativo"
              value={empTitle}
              onChange={(e) => setEmpTitle(e.target.value)}
            />
            <InputField
              label="Vínculo declarado"
              value={empLinkType}
              onChange={(e) => setEmpLinkType(e.target.value)}
            />
            <InputField
              label="E-mail (fictício)"
              placeholder="colab.demo@example.com"
              value={empEmail}
              onChange={(e) => setEmpEmail(e.target.value)}
            />
            <div className="sm:col-span-2 flex items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-xs text-[#172B3A]">
                <input
                  type="checkbox"
                  checked={empHasAccess}
                  onChange={(e) => setEmpHasAccess(e.target.checked)}
                />
                Possui conta de acesso ao aplicativo (desmarque se sem acesso)
              </label>
              <Button type="submit" variant="secondary" size="sm">
                Cadastrar
              </Button>
            </div>
          </form>

          <div className="divide-y divide-slate-100 text-xs">
            {employees.map((e) => (
              <div key={e.id} className="py-2.5 flex items-center justify-between gap-2">
                <div>
                  <div className="font-medium text-[#172B3A]">
                    {e.fullName} · <span className="font-normal text-[#64748B]">{e.jobTitle}</span>
                  </div>
                  <div className="text-[11px] text-[#64748B]">
                    {e.hasAppAccess ? 'Com acesso ao aplicativo' : 'Sem conta de acesso (somente cadastro)'}{' '}
                    · {e.declaredLinkType}
                  </div>
                </div>
                <span className={e.status === 'ativo' ? 'text-emerald-700 font-medium' : 'text-slate-500'}>
                  {e.status}
                </span>
              </div>
            ))}
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[#24677D]" />
              <h2 className="text-sm font-semibold text-[#142D40]">Equipes Personalizadas</h2>
            </div>
            <span className="text-[11px] text-[#64748B]">
              Equipe não concede acesso clínico entre membros
            </span>
          </div>

          <form onSubmit={(e) => void handleCreateTeam(e)} className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-end">
            <InputField
              label="Nome da equipe"
              required
              placeholder="Ex.: Equipe Implantodontia"
              value={teamName}
              onChange={(e) => setTeamName(e.target.value)}
            />
            <InputField
              label="Coordenação"
              placeholder="Nome (opcional)"
              value={teamCoord}
              onChange={(e) => setTeamCoord(e.target.value)}
            />
            <Button type="submit" variant="secondary" size="sm">
              Criar equipe
            </Button>
          </form>

          <div className="divide-y divide-slate-100 text-xs">
            {teams.map((t) => (
              <div key={t.id} className="py-2.5 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-[#172B3A]">{t.name}</span>
                  <span className="text-[11px] text-[#64748B]">
                    {t.members.length} integrante(s)
                  </span>
                </div>
                <div className="text-[11px] text-[#64748B]">
                  Coord.: {t.coordinatorName ?? 'Não definida'} ·{' '}
                  {t.members.map((m) => m.personNameSnapshot).join(', ') || 'Sem membros vinculados'}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Convites Demonstrativos de Acesso (RBAC Anti-Escalonamento) */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <MailPlus className="w-4 h-4 text-[#24677D]" />
            <h2 className="text-sm font-semibold text-[#142D40]">
              Convites Demonstrativos de Acesso (Sem Envio Real de E-mail)
            </h2>
          </div>
          <span className="text-[11px] text-amber-800 flex items-center gap-1">
            <ShieldAlert className="w-3.5 h-3.5" />
            Proteção anti-escalonamento ativa · Papel atual: {ROLE_CATALOG[activeRoleCode].label}
          </span>
        </div>

        <form onSubmit={(e) => void handleCreateInvitation(e)} className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
          <InputField
            label="Nome do convidado"
            required
            value={invName}
            onChange={(e) => setInvName(e.target.value)}
          />
          <InputField
            label="E-mail (fictício)"
            required
            placeholder="convite.demo@example.com"
            value={invEmail}
            onChange={(e) => setInvEmail(e.target.value)}
          />
          <SelectField
            label="Papel proposto"
            value={invRole}
            onChange={(e) => setInvRole(e.target.value as RoleCode)}
            options={(Object.keys(ROLE_CATALOG) as RoleCode[]).map((r) => ({
              value: r,
              label: ROLE_CATALOG[r].label,
            }))}
          />
          <label className="flex items-center gap-2 text-xs text-[#172B3A] pb-2">
            <input
              type="checkbox"
              checked={invClinical}
              onChange={(e) => setInvClinical(e.target.checked)}
            />
            Vínculo assistencial
          </label>
          <Button type="submit" variant="primary" size="sm">
            Registrar convite demo
          </Button>
        </form>

        <div className="divide-y divide-slate-100 text-xs">
          {invitations.map((inv) => (
            <div key={inv.id} className="py-2.5 flex items-center justify-between gap-2 flex-wrap">
              <div>
                <div className="font-medium text-[#172B3A]">
                  {inv.inviteeName} ({inv.inviteeEmail})
                </div>
                <div className="text-[11px] text-[#64748B]">
                  Papel: {ROLE_CATALOG[inv.roleCode]?.label ?? inv.roleCode} · Validade:{' '}
                  {inv.expiresAt} · {inv.demoOnlyNotice}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-medium text-[#24677D]">{inv.status}</span>
                {inv.status === 'pendente' && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={async () => {
                      const res = await teamService.updateAccessInvitationStatus(inv.id, 'revogado');
                      if (res.ok) await onRefresh();
                    }}
                  >
                    Revogar
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      <ConfirmDialog
        open={Boolean(terminateTargetId)}
        onClose={() => setTerminateTargetId(null)}
        onConfirm={() => void handleConfirmTerminate()}
        title="Encerrar vínculo do profissional?"
        description="O vínculo será marcado como encerrado sem apagar prontuários, evoluções, autoria clínica ou histórico financeiro. Eventuais agendamentos futuros serão sinalizados para revisão manual sem transferência automática."
        confirmLabel="Confirmar encerramento seguro"
        variant="danger"
      />
    </div>
  );
}
