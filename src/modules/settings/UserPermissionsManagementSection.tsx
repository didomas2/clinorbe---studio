import React, { useState } from 'react';
import {
  Plus,
  Shield,
  ShieldAlert,
  UserCheck,
  UserX,
  Users,
} from 'lucide-react';
import type { PermissionCode, RoleCode } from '@/shared/authContracts';
import {
  PERMISSION_CATALOG,
  ROLE_CATALOG,
} from '@/shared/rbacCatalog';
import { useSession } from '@/src/app/SessionContext';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { InputField, SelectField } from '@/src/components/ui/FormFields';
import { Modal } from '@/src/components/ui/Modal';
import { generateUuid } from '@/src/lib/uuid';

interface Props {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  snapshot: any;
  onRefresh: () => Promise<void>;
}

export function UserPermissionsManagementSection({ snapshot, onRefresh }: Props) {
  const { effectivePermissions, customRoles, createCustomRole } = useSession();
  const { showToast } = useToast();

  const canManageUsers =
    effectivePermissions.includes('users.manage') ||
    effectivePermissions.includes('organization.manage') ||
    effectivePermissions.includes('permissions.manage');

  const [activeSubTab, setActiveSubTab] = useState<'usuarios' | 'papeis'>('usuarios');

  // Local state for adding/editing users in clinic
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [userName, setUserName] = useState('');
  const [userEmail, setUserEmail] = useState('');
  const [userRoleCode, setUserRoleCode] = useState<RoleCode>('receptionist');
  const [userStatus] = useState<'active' | 'inactive'>('active');

  // Local state for custom roles
  const [roleModalOpen, setRoleModalOpen] = useState(false);
  const [roleName, setRoleName] = useState('');
  const [roleDesc, setRoleDesc] = useState('');
  const [baseRole, setBaseRole] = useState<RoleCode>('receptionist');
  const [selectedPerms, setSelectedPerms] = useState<PermissionCode[]>(
    ROLE_CATALOG.receptionist.basePermissions as PermissionCode[]
  );

  // Clinic users stored in local state
  const [clinicUsers, setClinicUsers] = useState<
    Array<{
      id: string;
      name: string;
      email: string;
      roleCode: RoleCode;
      status: 'active' | 'inactive';
      clinicId: string;
    }>
  >([
    {
      id: 'usr-1',
      name: 'Dr. Carlos Mendes (Administrador)',
      email: 'carlos.mendes@clinorbe-demo.example.com',
      roleCode: 'org_admin',
      status: 'active',
      clinicId: snapshot.clinic.id,
    },
    {
      id: 'usr-2',
      name: 'Dra. Ana Souza (Profissional)',
      email: 'ana.souza@clinorbe-demo.example.com',
      roleCode: 'health_professional',
      status: 'active',
      clinicId: snapshot.clinic.id,
    },
    {
      id: 'usr-3',
      name: 'Mariana Lima (Recepção)',
      email: 'mariana.lima@clinorbe-demo.example.com',
      roleCode: 'receptionist',
      status: 'active',
      clinicId: snapshot.clinic.id,
    },
    {
      id: 'usr-4',
      name: 'Roberto Alves (Financeiro)',
      email: 'roberto.alves@clinorbe-demo.example.com',
      roleCode: 'financial',
      status: 'active',
      clinicId: snapshot.clinic.id,
    },
  ]);

  const handleCreateUser = (e: React.FormEvent) => {
    e.preventDefault();
    if (!userName.trim()) return;

    const newUser = {
      id: generateUuid(),
      name: userName.trim(),
      email: userEmail.trim() || `${userName.toLowerCase().replace(/\s+/g, '.')}@clinorbe.example.com`,
      roleCode: userRoleCode,
      status: userStatus,
      clinicId: snapshot.clinic.id,
    };

    setClinicUsers((prev) => [newUser, ...prev]);
    setUserModalOpen(false);
    setUserName('');
    setUserEmail('');
    showToast({
      variant: 'success',
      title: 'Usuário cadastrado na clínica',
      description: `${newUser.name} adicionado com o papel ${ROLE_CATALOG[userRoleCode]?.label ?? userRoleCode}.`,
    });
  };

  const toggleUserStatus = (id: string) => {
    setClinicUsers((prev) =>
      prev.map((u) => (u.id === id ? { ...u, status: u.status === 'active' ? 'inactive' : 'active' } : u))
    );
    showToast({
      variant: 'info',
      title: 'Status do usuário alterado',
    });
  };

  const handleCreateCustomRoleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roleName.trim()) return;

    const res = await createCustomRole({
      name: roleName.trim(),
      description: roleDesc.trim(),
      baseRoleCode: baseRole,
      permissions: selectedPerms,
    });

    if (res.ok) {
      setRoleModalOpen(false);
      setRoleName('');
      setRoleDesc('');
      showToast({
        variant: 'success',
        title: 'Papel customizado criado',
        description: `O papel "${roleName}" foi configurado com sucesso e já está disponível para atribuição.`,
      });
      await onRefresh();
    } else {
      showToast({
        variant: 'error',
        title: 'Erro ao criar papel',
        description: res.error,
      });
    }
  };

  const togglePerm = (code: PermissionCode) => {
    setSelectedPerms((prev) =>
      prev.includes(code) ? prev.filter((p) => p !== code) : [...prev, code]
    );
  };

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
        <div className="flex items-center gap-2.5">
          <Users className="w-5 h-5 text-[#24677D]" />
          <div>
            <h2 className="text-base font-semibold text-[#172B3A]">
              Usuários e Permissões por Clínica
            </h2>
            <p className="text-xs text-[#64748B]">
              Gerencie os colaboradores da unidade, atribua papéis e defina permissões granulares por módulo.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg text-xs font-medium">
          <button
            type="button"
            onClick={() => setActiveSubTab('usuarios')}
            className={`px-3 py-1.5 rounded-md transition-colors ${
              activeSubTab === 'usuarios'
                ? 'bg-white text-[#172B3A] shadow-sm font-semibold'
                : 'text-[#64748B] hover:text-[#172B3A]'
            }`}
          >
            Usuários da Unidade
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('papeis')}
            className={`px-3 py-1.5 rounded-md transition-colors ${
              activeSubTab === 'papeis'
                ? 'bg-white text-[#172B3A] shadow-sm font-semibold'
                : 'text-[#64748B] hover:text-[#172B3A]'
            }`}
          >
            Papéis e Matriz de Permissões
          </button>
        </div>
      </div>

      {!canManageUsers && (
        <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
          <ShieldAlert className="w-4 h-4 shrink-0 text-amber-700 mt-0.5" />
          <span>
            Seu perfil atual possui visualização restrita para gestão de usuários. Apenas administradores
            da organização ou usuários com permissão de gestão (`users.manage`) podem cadastrar novos membros ou alterar papéis.
          </span>
        </div>
      )}

      {activeSubTab === 'usuarios' ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-[#172B3A]">Colaboradores com acesso à unidade</h3>
              <p className="text-xs text-[#64748B]">
                Unidade atual: <strong className="text-[#172B3A]">{snapshot.clinic.name}</strong>
              </p>
            </div>
            {canManageUsers && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => setUserModalOpen(true)}
                icon={<Plus className="w-3.5 h-3.5" />}
              >
                Novo usuário
              </Button>
            )}
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-700 border-b border-slate-200 font-semibold">
                <tr>
                  <th className="px-3.5 py-2.5">Nome / Colaborador</th>
                  <th className="px-3.5 py-2.5">E-mail</th>
                  <th className="px-3.5 py-2.5">Papel / Função</th>
                  <th className="px-3.5 py-2.5">Situação</th>
                  <th className="px-3.5 py-2.5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white text-[#172B3A]">
                {clinicUsers.map((user) => {
                  const roleDef = ROLE_CATALOG[user.roleCode];
                  return (
                    <tr key={user.id} className="hover:bg-slate-50/50">
                      <td className="px-3.5 py-3 font-medium">{user.name}</td>
                      <td className="px-3.5 py-3 text-slate-500">{user.email}</td>
                      <td className="px-3.5 py-3">
                        <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                          <Shield className="w-3 h-3 text-[#24677D]" />
                          {roleDef?.label ?? user.roleCode}
                        </span>
                      </td>
                      <td className="px-3.5 py-3">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-medium ${
                            user.status === 'active'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-rose-50 text-rose-700 border border-rose-200'
                          }`}
                        >
                          {user.status === 'active' ? 'Ativo' : 'Inativo'}
                        </span>
                      </td>
                      <td className="px-3.5 py-3 text-right">
                        {canManageUsers && (
                          <button
                            type="button"
                            onClick={() => toggleUserStatus(user.id)}
                            className="text-slate-500 hover:text-[#142D40] p-1 rounded transition-colors"
                            title={user.status === 'active' ? 'Inativar usuário' : 'Ativar usuário'}
                          >
                            {user.status === 'active' ? (
                              <UserX className="w-4 h-4 text-rose-600" />
                            ) : (
                              <UserCheck className="w-4 h-4 text-emerald-600" />
                            )}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="flex items-center justify-between">
            <div>
                <h3 className="text-sm font-semibold text-[#172B3A]">Papéis e Permissões Granulares</h3>
                <p className="text-xs text-[#64748B]">
                  Visualize os papéis padrão do sistema e crie perfis customizados com permissões sob medida.
                </p>
            </div>
            {canManageUsers && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => setRoleModalOpen(true)}
                icon={<Plus className="w-3.5 h-3.5" />}
              >
                Criar papel customizado
              </Button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {Object.values(ROLE_CATALOG).map((role) => (
              <div key={role.code} className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 shadow-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-semibold text-[#172B3A]">{role.label}</h4>
                    <p className="text-xs text-[#64748B] mt-0.5">{role.description}</p>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded bg-[#142D40]/5 px-2 py-0.5 text-[11px] font-medium text-[#142D40]">
                    {role.code}
                  </span>
                </div>

                <div className="text-[11px] text-slate-600 space-y-1">
                  <p className="font-medium text-slate-700">Permissões base ({role.basePermissions.length}):</p>
                  <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto p-1 bg-slate-50 rounded border border-slate-100">
                    {role.basePermissions.map((perm) => (
                      <span key={perm} className="rounded bg-white px-1.5 py-0.5 border border-slate-200 text-slate-700 text-[10px]">
                        {perm}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            ))}

            {customRoles.map((role) => (
              <div key={role.id} className="rounded-xl border border-[#24677D]/30 bg-[#24677D]/5 p-4 space-y-3 shadow-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-semibold text-[#172B3A]">{role.name} (Customizado)</h4>
                    <p className="text-xs text-[#64748B] mt-0.5">{role.description || 'Papel criado pelo gestor da clínica.'}</p>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded bg-[#24677D] px-2 py-0.5 text-[11px] font-medium text-white">
                    Custom
                  </span>
                </div>

                <div className="text-[11px] text-slate-600 space-y-1">
                  <p className="font-medium text-slate-700">Permissões atribuídas ({role.permissions.length}):</p>
                  <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto p-1 bg-white rounded border border-slate-200">
                    {role.permissions.map((perm) => (
                      <span key={perm} className="rounded bg-slate-100 px-1.5 py-0.5 border border-slate-200 text-slate-700 text-[10px]">
                        {perm}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Modal: Novo Usuário */}
      <Modal
        open={userModalOpen}
        onClose={() => setUserModalOpen(false)}
        title="Cadastrar novo usuário na clínica"
        subtitle={`Vincular novo colaborador à unidade ${snapshot.clinic.name}`}
      >
        <form onSubmit={handleCreateUser} className="space-y-4">
          <InputField
            id="new-user-name"
            label="Nome completo"
            required
            value={userName}
            onChange={(e) => setUserName(e.target.value)}
            placeholder="Ex: Dr. Roberto Dias"
          />
          <InputField
            id="new-user-email"
            label="E-mail profissional"
            type="email"
            value={userEmail}
            onChange={(e) => setUserEmail(e.target.value)}
            placeholder="roberto.dias@clinorbe.example.com"
          />
          <SelectField
            id="new-user-role"
            label="Papel / Função"
            value={userRoleCode}
            onChange={(e) => setUserRoleCode(e.target.value as RoleCode)}
          >
            {Object.values(ROLE_CATALOG).map((r) => (
              <option key={r.code} value={r.code}>
                {r.label} — {r.description}
              </option>
            ))}
          </SelectField>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <Button variant="secondary" size="sm" onClick={() => setUserModalOpen(false)}>
              Cancelar
            </Button>
            <Button variant="primary" size="sm" type="submit">
              Cadastrar usuário
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal: Criar Papel Customizado */}
      <Modal
        open={roleModalOpen}
        onClose={() => setRoleModalOpen(false)}
        title="Criar papel customizado com permissões granulares"
        subtitle="Defina um novo perfil operacional e selecione as permissões exatas permitidas."
        size="lg"
      >
        <form onSubmit={(e) => void handleCreateCustomRoleSubmit(e)} className="space-y-4 max-h-[70vh] overflow-y-auto pr-2">
          <InputField
            id="custom-role-name"
            label="Nome do papel"
            required
            value={roleName}
            onChange={(e) => setRoleName(e.target.value)}
            placeholder="Ex: Recepcionista Sênior com Faturamento"
          />
          <InputField
            id="custom-role-desc"
            label="Descrição"
            value={roleDesc}
            onChange={(e) => setRoleDesc(e.target.value)}
            placeholder="Explique o escopo de atuação deste papel."
          />
          <SelectField
            id="custom-role-base"
            label="Base inicial"
            value={baseRole}
            onChange={(e) => {
              const code = e.target.value as RoleCode;
              setBaseRole(code);
              setSelectedPerms(ROLE_CATALOG[code].basePermissions as PermissionCode[]);
            }}
          >
            {Object.values(ROLE_CATALOG).map((r) => (
              <option key={r.code} value={r.code}>
                {r.label}
              </option>
            ))}
          </SelectField>

          <div>
            <p className="text-xs font-semibold text-[#172B3A] mb-2">
              Selecione as permissões granulares ({selectedPerms.length} selecionadas):
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-60 overflow-y-auto p-2 border border-slate-200 rounded-lg bg-slate-50">
              {PERMISSION_CATALOG.map((p) => {
                const checked = selectedPerms.includes(p.code);
                return (
                  <label
                    key={p.code}
                    className={`flex items-start gap-2 p-2 rounded border text-xs cursor-pointer transition-colors ${
                      checked ? 'bg-white border-[#24677D] text-[#172B3A]' : 'bg-white/50 border-slate-200 text-slate-600 hover:bg-white'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => togglePerm(p.code)}
                      className="mt-0.5 rounded border-slate-300"
                    />
                    <div>
                      <p className="font-semibold">{p.code}</p>
                      <p className="text-[11px] text-slate-500">{p.operation}</p>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 sticky bottom-0 bg-white py-2">
            <Button variant="secondary" size="sm" onClick={() => setRoleModalOpen(false)}>
              Cancelar
            </Button>
            <Button variant="primary" size="sm" type="submit">
              Salvar papel customizado
            </Button>
          </div>
        </form>
      </Modal>
    </section>
  );
}
