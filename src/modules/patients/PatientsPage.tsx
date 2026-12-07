import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Search,
  UserPlus,
  Pencil,
  UserX,
  UserCheck,
  Eye,
  Users,
  ArrowUpDown,
  Zap,
} from 'lucide-react';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import { EmptyState } from '@/src/components/ui/EmptyState';
import {
  PatientCompletenessIndicator,
  PatientStatusIndicator,
} from '@/src/components/ui/StatusText';
import {
  PatientRegistrationMode,
  classifyPatientAge,
  evaluatePatientRegistrationCompleteness,
  matchesPatientSearch,
} from '@/src/domain/patientValidation';
import { useClinicData } from '@/src/hooks/useClinicData';
import { formatIsoDatePtBr } from '@/src/lib/date';
import { isBackendPersistenceMode } from '@/src/lib/persistenceMode';
import { clinicService } from '@/src/services/clinicService';
import { Patient } from '@/src/types/models';
import { PatientFormModal } from './PatientFormModal';

type StatusFilter = 'all' | 'active' | 'inactive';
type CompletenessFilter = 'all' | 'incomplete' | 'complete';
type SortOption = 'name_asc' | 'name_desc' | 'created_desc' | 'created_asc';

export function PatientsPage() {
  const navigate = useNavigate();
  const { snapshot, refresh } = useClinicData();
  const { showToast } = useToast();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [completenessFilter, setCompletenessFilter] = useState<CompletenessFilter>('all');
  const [sortBy, setSortBy] = useState<SortOption>('name_asc');
  const [page, setPage] = useState(1);
  const [backendRows, setBackendRows] = useState<Patient[] | null>(null);
  const [backendTotal, setBackendTotal] = useState<number>(0);
  const [backendTotalPages, setBackendTotalPages] = useState<number>(1);
  const [backendQueryError, setBackendQueryError] = useState<string | null>(null);
  const [backendLoading, setBackendLoading] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [formMode, setFormMode] = useState<PatientRegistrationMode>('full');
  const [editingPatient, setEditingPatient] = useState<Patient | null>(null);
  const [statusTarget, setStatusTarget] = useState<Patient | null>(null);
  const [toggling, setToggling] = useState(false);

  const backendMode = isBackendPersistenceMode();
  const timezone = snapshot?.clinic.timezone ?? 'America/Maceio';

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, completenessFilter, sortBy]);

  useEffect(() => {
    if (!backendMode || !snapshot) return;
    let active = true;
    const apiSortBy = sortBy.startsWith('created_') ? 'created_at' : 'full_name';
    const apiSortOrder = sortBy.endsWith('_desc') ? 'desc' : 'asc';
    setBackendLoading(true);
    void clinicService
      .queryPatients({
        page,
        pageSize: 20,
        search,
        status: statusFilter,
        completeness: completenessFilter,
        sortBy: apiSortBy,
        sortOrder: apiSortOrder,
      })
      .then((res) => {
        if (!active) return;
        setBackendLoading(false);
        if (res.ok && res.data) {
          setBackendRows(res.data.items);
          setBackendTotal(res.data.total);
          setBackendTotalPages(res.data.totalPages);
          setBackendQueryError(null);
        } else {
          setBackendRows([]);
          setBackendQueryError(res.error ?? 'Erro ao consultar pacientes no backend.');
        }
      });
    return () => {
      active = false;
    };
  }, [backendMode, snapshot, page, search, statusFilter, completenessFilter, sortBy]);

  const incompleteCount = useMemo(() => {
    if (!snapshot) return 0;
    return snapshot.patients.filter((p) => evaluatePatientRegistrationCompleteness(p).isIncomplete)
      .length;
  }, [snapshot]);

  const filteredPatients = useMemo(() => {
    if (!snapshot) return [];
    if (backendMode && backendRows !== null) {
      return backendRows;
    }

    return snapshot.patients
      .filter((p) => {
        if (statusFilter !== 'all' && p.status !== statusFilter) return false;
        if (completenessFilter !== 'all') {
          const comp = evaluatePatientRegistrationCompleteness(p).status;
          if (comp !== completenessFilter) return false;
        }
        return matchesPatientSearch(p, search);
      })
      .sort((a, b) => {
        if (sortBy === 'name_asc') return a.fullName.localeCompare(b.fullName, 'pt-BR');
        if (sortBy === 'name_desc') return b.fullName.localeCompare(a.fullName, 'pt-BR');
        if (sortBy === 'created_desc') return b.createdAt.localeCompare(a.createdAt);
        return a.createdAt.localeCompare(b.createdAt);
      });
  }, [snapshot, backendMode, backendRows, search, statusFilter, completenessFilter, sortBy]);

  if (!snapshot) return null;

  const handleConfirmToggleStatus = async () => {
    if (!statusTarget) return;
    const nextStatus = statusTarget.status === 'active' ? 'inactive' : 'active';
    setToggling(true);
    const res = await clinicService.togglePatientStatus(
      statusTarget.id,
      nextStatus,
      statusTarget.rowVersion
    );
    setToggling(false);
    setStatusTarget(null);

    if (!res.ok) {
      showToast({
        variant: 'error',
        title: 'Erro ao alterar situação',
        description: res.error,
      });
      return;
    }

    await refresh();
    showToast({
      variant: 'success',
      title: nextStatus === 'inactive' ? 'Paciente inativado' : 'Paciente reativado',
      description: `${statusTarget.fullName} agora está ${nextStatus === 'inactive' ? 'inativo' : 'ativo'}.`,
    });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold text-[#142D40] tracking-tight">
            Pacientes
          </h1>
          <p className="text-xs sm:text-sm text-[#64748B] mt-0.5">
            Cadastro demonstrativo ·{' '}
            <span className="font-mono tabular-nums">{snapshot.patients.length}</span> registros
            no total
            {incompleteCount > 0 && (
              <>
                {' '}
                ·{' '}
                <span className="text-amber-800 font-medium">
                  {incompleteCount} incompleto{incompleteCount === 1 ? '' : 's'}
                </span>
              </>
            )}{' '}
            (exclusão definitiva desabilitada)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            onClick={() => {
              setEditingPatient(null);
              setFormMode('quick');
              setFormOpen(true);
            }}
            icon={<Zap className="w-4 h-4 text-[#24677D]" />}
          >
            Cadastro rápido
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              setEditingPatient(null);
              setFormMode('full');
              setFormOpen(true);
            }}
            icon={<UserPlus className="w-4 h-4" />}
          >
            Novo paciente
          </Button>
        </div>
      </div>

      {/* Filters & Search Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            aria-label="Pesquisar pacientes por nome, nome social, telefone, CPF, código ou responsável"
            placeholder="Buscar por nome, nome social, telefone, CPF, código ou responsável..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-10 w-full pl-9 pr-3 rounded-lg border border-slate-300 bg-white text-sm text-[#172B3A] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#24677D]/25 focus:border-[#24677D]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Status Filter Tabs (Active/Inactive) */}
          <div
            role="group"
            aria-label="Filtrar por situação cadastral"
            className="inline-flex items-center p-1 bg-[#F4F7FA] border border-slate-200 rounded-lg"
          >
            {(
              [
                ['all', 'Todos'],
                ['active', 'Ativos'],
                ['inactive', 'Inativos'],
              ] as Array<[StatusFilter, string]>
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setStatusFilter(val)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  statusFilter === val
                    ? 'bg-white text-[#142D40] shadow-xs'
                    : 'text-[#64748B] hover:text-[#172B3A]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Completeness Filter (Separate from active/inactive) */}
          <select
            aria-label="Filtrar por completude do cadastro"
            value={completenessFilter}
            disabled={backendMode}
            title={
              backendMode
                ? 'Filtro de completude no servidor indisponível no modo backend atual'
                : 'Filtrar por completude demográfica (independente de ativo/inativo)'
            }
            onChange={(e) => setCompletenessFilter(e.target.value as CompletenessFilter)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#24677D]/25 focus:border-[#24677D] disabled:bg-slate-100 disabled:text-[#64748B] disabled:cursor-not-allowed"
          >
            <option value="all">Completude: Todos</option>
            <option value="incomplete">Cadastro incompleto</option>
            <option value="complete">Cadastro completo</option>
          </select>

          {/* Sort Select */}
          <div className="flex items-center gap-2">
            <ArrowUpDown className="w-4 h-4 text-[#64748B] shrink-0" aria-hidden="true" />
            <select
              aria-label="Ordenar pacientes"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#24677D]/25 focus:border-[#24677D]"
            >
              <option value="name_asc">Nome (A–Z)</option>
              <option value="name_desc">Nome (Z–A)</option>
              <option value="created_desc">Cadastro (mais recentes)</option>
              <option value="created_asc">Cadastro (mais antigos)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Backend communication error banner (no silent LocalStorage fallback) */}
      {backendMode && backendQueryError && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-start gap-3 text-sm text-red-900"
        >
          <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Erro ao consultar pacientes no servidor backend</p>
            <p className="text-xs text-red-800 mt-0.5">{backendQueryError}</p>
          </div>
        </div>
      )}

      {/* Patients Table */}
      {filteredPatients.length === 0 ? (
        <EmptyState
          icon={<Users className="w-5 h-5" />}
          title="Nenhum paciente encontrado"
          description="Ajuste os filtros ou termos de busca, ou cadastre um novo paciente demonstrativo."
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setEditingPatient(null);
                  setFormMode('quick');
                  setFormOpen(true);
                }}
              >
                Cadastro rápido
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setEditingPatient(null);
                  setFormMode('full');
                  setFormOpen(true);
                }}
              >
                Cadastrar paciente
              </Button>
            </div>
          }
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-[#F4F7FA] text-[11px] font-semibold text-[#64748B]">
                  <th className="py-3 px-4 whitespace-nowrap">Código</th>
                  <th className="py-3 px-4">Paciente</th>
                  <th className="py-3 px-4 whitespace-nowrap">Idade</th>
                  <th className="py-3 px-4 whitespace-nowrap">Contato</th>
                  <th className="py-3 px-4 whitespace-nowrap">Cadastro</th>
                  <th className="py-3 px-4 whitespace-nowrap">Situação</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredPatients.map((patient) => {
                  const ageInfo = classifyPatientAge(patient.birthDate);
                  const completeness = evaluatePatientRegistrationCompleteness(patient);
                  return (
                    <tr key={patient.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4 font-mono tabular-nums text-xs font-medium text-[#24677D] whitespace-nowrap">
                        {patient.internalCode}
                      </td>
                      <td className="py-3 px-4 min-w-[200px]">
                        <Link
                          to={`/pacientes/${patient.id}`}
                          className="font-semibold text-[#172B3A] hover:text-[#24677D] hover:underline block"
                        >
                          {patient.fullName}
                        </Link>
                        {patient.socialName && (
                          <span className="text-xs text-[#24677D] block">
                            Nome social: {patient.socialName}
                          </span>
                        )}
                        {patient.contactReason && (
                          <span className="text-[11px] text-[#64748B] block truncate max-w-[260px]">
                            Motivo: {patient.contactReason}
                          </span>
                        )}
                        {patient.guardianName && (
                          <span className="text-xs text-[#64748B] block">
                            Resp.: {patient.guardianName}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-[#172B3A] whitespace-nowrap">
                        <span
                          className={
                            ageInfo.isAgeUnknown ? 'text-[#64748B] italic' : 'font-medium'
                          }
                        >
                          {ageInfo.label}
                        </span>
                        <span className="block text-[11px] text-[#64748B] font-mono tabular-nums">
                          {patient.birthDate
                            ? formatIsoDatePtBr(patient.birthDate)
                            : 'Nasc. não informada'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap">
                        <div className="font-mono tabular-nums text-[#172B3A]">
                          {patient.phone}
                        </div>
                        {patient.email && (
                          <div className="text-[#64748B] truncate max-w-[190px]">
                            {patient.email}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs font-mono tabular-nums text-[#64748B] whitespace-nowrap">
                        {formatIsoDatePtBr(patient.createdAt.slice(0, 10))}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="flex flex-col items-start gap-1">
                          <PatientStatusIndicator status={patient.status} />
                          <PatientCompletenessIndicator completeness={completeness.status} />
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          {completeness.isIncomplete && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingPatient(patient);
                                setFormMode('full');
                                setFormOpen(true);
                              }}
                              title="Completar cadastro preservando histórico"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-amber-900 bg-amber-50 border border-amber-200 hover:bg-amber-100/70 transition-colors cursor-pointer"
                            >
                              <span>Completar</span>
                            </button>
                          )}
                          <Link
                            to={`/pacientes/${patient.id}`}
                            title="Abrir perfil do paciente"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium text-[#24677D] hover:bg-[#24677D]/10 transition-colors"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Perfil</span>
                          </Link>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPatient(patient);
                              setFormMode('full');
                              setFormOpen(true);
                            }}
                            title="Editar cadastro"
                            className="p-1.5 rounded-md text-[#64748B] hover:text-[#172B3A] hover:bg-slate-100 cursor-pointer"
                            aria-label={`Editar ${patient.fullName}`}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setStatusTarget(patient)}
                            title={patient.status === 'active' ? 'Inativar paciente' : 'Reativar paciente'}
                            className={`p-1.5 rounded-md cursor-pointer ${
                              patient.status === 'active'
                                ? 'text-amber-700 hover:bg-amber-50'
                                : 'text-emerald-700 hover:bg-emerald-50'
                            }`}
                            aria-label={
                              patient.status === 'active'
                                ? `Inativar ${patient.fullName}`
                                : `Reativar ${patient.fullName}`
                            }
                          >
                            {patient.status === 'active' ? (
                              <UserX className="w-3.5 h-3.5" />
                            ) : (
                              <UserCheck className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-2.5 bg-[#F4F7FA] border-t border-slate-200 text-xs text-[#64748B] flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono tabular-nums">
              {backendMode
                ? `Página ${page} de ${backendTotalPages} · Exibindo ${filteredPatients.length} de ${backendTotal} pacientes (API v1${backendLoading ? ' · atualizando...' : ''})`
                : `Exibindo ${filteredPatients.length} de ${snapshot.patients.length} pacientes`}
            </span>
            {backendMode && backendTotalPages > 1 ? (
              <div className="inline-flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={page <= 1 || backendLoading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Anterior
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={page >= backendTotalPages || backendLoading}
                  onClick={() => setPage((p) => Math.min(backendTotalPages, p + 1))}
                >
                  Próxima
                </Button>
              </div>
            ) : (
              <span className="hidden sm:inline">Fuso horário: {timezone}</span>
            )}
          </div>
        </div>
      )}

      {/* Modals */}
      <PatientFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        editingPatient={editingPatient}
        initialMode={formMode}
        onSelectExistingPatient={(patient) => {
          setFormOpen(false);
          navigate(`/pacientes/${patient.id}`);
        }}
      />

      <ConfirmDialog
        open={Boolean(statusTarget)}
        onClose={() => setStatusTarget(null)}
        onConfirm={() => void handleConfirmToggleStatus()}
        title={
          statusTarget?.status === 'active'
            ? 'Inativar paciente?'
            : 'Reativar cadastro de paciente?'
        }
        description={
          statusTarget?.status === 'active'
            ? `O paciente "${statusTarget.fullName}" (${statusTarget.internalCode}) será marcado como inativo, preservando seu histórico clínico e agendamentos. Não há exclusão definitiva.`
            : `O paciente "${statusTarget?.fullName}" voltará para a situação ativo no cadastro.`
        }
        confirmLabel={statusTarget?.status === 'active' ? 'Confirmar inativação' : 'Reativar paciente'}
        variant={statusTarget?.status === 'active' ? 'danger' : 'primary'}
        loading={toggling}
      />
    </div>
  );
}
