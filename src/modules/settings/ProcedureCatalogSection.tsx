import React, { useMemo, useState } from 'react';
import {
  ClipboardList,
  Pencil,
  Plus,
  Power,
  Search,
  Trash2,
} from 'lucide-react';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { InputField, SelectField, TextareaField } from '@/src/components/ui/FormFields';
import { Modal } from '@/src/components/ui/Modal';
import {
  ProcedureCatalogItemInput,
  isProcedureReferenced,
  validateProcedureInput,
} from '@/src/domain/procedureRules';
import { PROCEDURE_CLASSIFICATION_LABELS } from '@/src/lib/locale';
import { ClinicDataSnapshot } from '@/src/repositories/contracts';
import { clinicService } from '@/src/services/clinicService';
import { ProcedureCatalogItem, ProcedureClassification } from '@/src/types/models';

interface ProcedureCatalogSectionProps {
  snapshot: ClinicDataSnapshot;
  onChanged: () => Promise<void>;
}

const EMPTY_FORM: ProcedureCatalogItemInput = {
  code: '',
  name: '',
  category: '',
  specialty: '',
  classification: 'procedimento',
  defaultDurationMinutes: 45,
  description: '',
  observations: '',
  active: true,
  financialPrep: {
    eligibleForInsuranceFuture: false,
    referenceNote: '',
  },
};

export function ProcedureCatalogSection({
  snapshot,
  onChanged,
}: ProcedureCatalogSectionProps) {
  const { showToast } = useToast();

  const [search, setSearch] = useState('');
  const [classificationFilter, setClassificationFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'active' | 'all' | 'inactive'>('active');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<ProcedureCatalogItem | null>(null);
  const [form, setForm] = useState<ProcedureCatalogItemInput>(EMPTY_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<ProcedureCatalogItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const filteredProcedures = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...snapshot.procedures]
      .filter((proc) => {
        if (statusFilter === 'active' && !proc.active) return false;
        if (statusFilter === 'inactive' && proc.active) return false;
        if (classificationFilter !== 'all' && proc.classification !== classificationFilter) {
          return false;
        }
        if (q) {
          const hay = [proc.code ?? '', proc.name, proc.category, proc.specialty]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [snapshot.procedures, search, classificationFilter, statusFilter]);

  const openCreate = () => {
    setEditingItem(null);
    setForm(EMPTY_FORM);
    setErrors({});
    setModalOpen(true);
  };

  const openEdit = (item: ProcedureCatalogItem) => {
    setEditingItem(item);
    setForm({
      code: item.code ?? '',
      name: item.name,
      category: item.category,
      specialty: item.specialty,
      classification: item.classification,
      defaultDurationMinutes: item.defaultDurationMinutes,
      description: item.description ?? '',
      observations: item.observations ?? '',
      active: item.active,
      financialPrep: {
        eligibleForInsuranceFuture: item.financialPrep?.eligibleForInsuranceFuture ?? false,
        referenceNote: item.financialPrep?.referenceNote ?? '',
      },
    });
    setErrors({});
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateProcedureInput(
      form,
      snapshot.procedures,
      editingItem?.id,
      snapshot.selectedOrganizationId,
      snapshot.selectedClinicId
    );
    if (Object.keys(validation).length > 0) {
      setErrors(validation);
      return;
    }

    setSubmitting(true);
    const res = editingItem
      ? await clinicService.updateProcedure(editingItem.id, form)
      : await clinicService.createProcedure(form);
    setSubmitting(false);

    if (!res.ok) {
      showToast({
        variant: 'error',
        title: 'Não foi possível salvar procedimento',
        description: res.error,
      });
      return;
    }

    await onChanged();
    setModalOpen(false);
    showToast({
      variant: 'success',
      title: editingItem ? 'Procedimento atualizado' : 'Procedimento cadastrado',
      description:
        'Alterações no catálogo não modificam os registros históricos de agendamentos já realizados.',
    });
  };

  const handleToggleActive = async (item: ProcedureCatalogItem) => {
    const res = await clinicService.toggleProcedureActive(item.id, !item.active);
    if (!res.ok) {
      showToast({
        variant: 'error',
        title: 'Erro ao alterar situação',
        description: res.error,
      });
      return;
    }
    await onChanged();
    showToast({
      variant: 'info',
      title: item.active ? 'Procedimento inativado' : 'Procedimento reativado',
      description: `${item.name} foi marcado como ${item.active ? 'inativo' : 'ativo'}.`,
    });
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    const res = await clinicService.deleteProcedure(deleteTarget.id);
    setDeleting(false);
    setDeleteTarget(null);

    if (!res.ok) {
      showToast({
        variant: 'error',
        title: 'Exclusão bloqueada',
        description: res.error,
      });
      return;
    }

    await onChanged();
    showToast({
      variant: 'info',
      title: 'Procedimento removido',
      description: `${deleteTarget.name} foi excluído do catálogo.`,
    });
  };

  return (
    <>
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div className="flex items-start gap-2.5">
            <ClipboardList className="w-4 h-4 text-[#24677D] mt-0.5 shrink-0" />
            <div>
              <h2 className="text-base font-semibold text-[#172B3A]">
                Catálogo de procedimentos
              </h2>
              <p className="text-xs text-[#64748B]">
                Procedimentos e durações padrão sugeridas (editáveis) para agilizar agendamentos.
                Sem tabela de preços ou faturamento nesta versão.
              </p>
            </div>
          </div>

          <Button
            variant="primary"
            size="sm"
            onClick={openCreate}
            icon={<Plus className="w-3.5 h-3.5" />}
          >
            Novo procedimento
          </Button>
        </div>

        {/* Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <div className="sm:col-span-2 relative">
            <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              aria-label="Pesquisar procedimento no catálogo"
              placeholder="Buscar por nome, código, categoria ou especialidade..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-300 bg-white text-xs text-[#172B3A] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#24677D]/25 focus:border-[#24677D]"
            />
          </div>

          <select
            aria-label="Filtrar por classificação"
            value={classificationFilter}
            onChange={(e) => setClassificationFilter(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#24677D]/25 focus:border-[#24677D]"
          >
            <option value="all">Todas as classificações</option>
            {Object.entries(PROCEDURE_CLASSIFICATION_LABELS).map(([val, label]) => (
              <option key={val} value={val}>
                {label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por situação no catálogo"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'active' | 'all' | 'inactive')}
            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#24677D]/25 focus:border-[#24677D]"
          >
            <option value="active">Somente ativos</option>
            <option value="all">Todos ({snapshot.procedures.length})</option>
            <option value="inactive">Somente inativos</option>
          </select>
        </div>

        {/* Table */}
        {filteredProcedures.length === 0 ? (
          <EmptyState
            icon={<ClipboardList className="w-5 h-5" />}
            title="Nenhum procedimento encontrado"
            description="Ajuste os filtros aplicados ou cadastre um novo item no catálogo demonstrativo."
          />
        ) : (
          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F4F7FA] border-b border-slate-200 text-[#64748B]">
                  <th className="py-2.5 px-3 font-semibold">Código</th>
                  <th className="py-2.5 px-3 font-semibold">Procedimento</th>
                  <th className="py-2.5 px-3 font-semibold">Classificação</th>
                  <th className="py-2.5 px-3 font-semibold">Categoria / Especialidade</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Duração sugerida</th>
                  <th className="py-2.5 px-3 font-semibold">Situação</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredProcedures.map((proc) => {
                  const ref = isProcedureReferenced(
                    proc.id,
                    snapshot.appointments,
                    snapshot.treatmentPlans
                  );
                  return (
                    <tr
                      key={proc.id}
                      className={`hover:bg-slate-50/70 ${!proc.active ? 'opacity-65' : ''}`}
                    >
                      <td className="py-2.5 px-3 font-mono tabular-nums text-[#64748B] whitespace-nowrap">
                        {proc.code || '—'}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-[#172B3A]">{proc.name}</div>
                        {proc.description && (
                          <div className="text-[11px] text-[#64748B] line-clamp-1">
                            {proc.description}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-[#172B3A] whitespace-nowrap">
                        {PROCEDURE_CLASSIFICATION_LABELS[proc.classification] ?? proc.classification}
                      </td>
                      <td className="py-2.5 px-3 text-[#64748B]">
                        <div className="text-[#172B3A]">{proc.category}</div>
                        <div className="text-[11px]">{proc.specialty}</div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-[#142D40] whitespace-nowrap">
                        {proc.defaultDurationMinutes} min
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 text-[11px] font-medium ${
                            proc.active ? 'text-emerald-700' : 'text-slate-500'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              proc.active ? 'bg-emerald-600' : 'bg-slate-400'
                            }`}
                          />
                          {proc.active ? 'Ativo' : 'Inativo'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEdit(proc)}
                            title="Editar procedimento"
                            aria-label={`Editar ${proc.name}`}
                            className="p-1.5 rounded-md text-[#24677D] hover:bg-slate-100 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleActive(proc)}
                            title={proc.active ? 'Inativar procedimento' : 'Reativar procedimento'}
                            aria-label={
                              proc.active ? `Inativar ${proc.name}` : `Reativar ${proc.name}`
                            }
                            className="p-1.5 rounded-md text-[#64748B] hover:text-[#142D40] hover:bg-slate-100 cursor-pointer"
                          >
                            <Power className="w-3.5 h-3.5" />
                          </button>
                          {!ref.referenced && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(proc)}
                              title="Excluir procedimento não utilizado"
                              aria-label={`Excluir ${proc.name}`}
                              className="p-1.5 rounded-md text-red-600 hover:bg-red-50 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingItem ? 'Editar procedimento' : 'Novo procedimento no catálogo'}
        subtitle="Duração padrão sugerida (editável) aplicada como referência inicial na agenda."
      >
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <InputField
              id="proc-code"
              label="Código interno (opcional)"
              placeholder="Ex.: OD-010"
              value={form.code ?? ''}
              onChange={(e) => {
                setForm({ ...form, code: e.target.value });
                setErrors((p) => ({ ...p, code: '' }));
              }}
              error={errors.code}
            />

            <SelectField
              id="proc-classification"
              label="Classificação"
              required
              value={form.classification}
              onChange={(e) =>
                setForm({ ...form, classification: e.target.value as ProcedureClassification })
              }
              error={errors.classification}
            >
              {Object.entries(PROCEDURE_CLASSIFICATION_LABELS).map(([val, label]) => (
                <option key={val} value={val}>
                  {label}
                </option>
              ))}
            </SelectField>

            <div className="sm:col-span-2">
              <InputField
                id="proc-name"
                label="Nome do procedimento"
                required
                placeholder="Ex.: Restauração em Resina Composta"
                value={form.name}
                onChange={(e) => {
                  setForm({ ...form, name: e.target.value });
                  setErrors((p) => ({ ...p, name: '' }));
                }}
                error={errors.name}
              />
            </div>

            <InputField
              id="proc-category"
              label="Categoria"
              required
              placeholder="Ex.: Dentística, Cirurgia Oral, Prevenção"
              value={form.category}
              onChange={(e) => {
                setForm({ ...form, category: e.target.value });
                setErrors((p) => ({ ...p, category: '' }));
              }}
              error={errors.category}
            />

            <InputField
              id="proc-specialty"
              label="Especialidade relacionada"
              required
              placeholder="Ex.: Odontologia Clínica, Pediatria"
              value={form.specialty}
              onChange={(e) => {
                setForm({ ...form, specialty: e.target.value });
                setErrors((p) => ({ ...p, specialty: '' }));
              }}
              error={errors.specialty}
            />

            <InputField
              id="proc-duration"
              label="Duração padrão sugerida (min)"
              type="number"
              min={5}
              max={480}
              step={5}
              required
              value={String(form.defaultDurationMinutes)}
              onChange={(e) => {
                setForm({ ...form, defaultDurationMinutes: Number(e.target.value) });
                setErrors((p) => ({ ...p, defaultDurationMinutes: '' }));
              }}
              error={errors.defaultDurationMinutes}
              hint="Editável no agendamento; entre 5 e 480 minutos."
            />

            <div className="flex items-end pb-2">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-[#172B3A] cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.active}
                  onChange={(e) => setForm({ ...form, active: e.target.checked })}
                  className="rounded border-slate-300 text-[#24677D] focus:ring-[#24677D]"
                />
                <span>Procedimento ativo para novos agendamentos</span>
              </label>
            </div>

            <div className="sm:col-span-2">
              <TextareaField
                id="proc-description"
                label="Descrição resumida (opcional)"
                rows={2}
                value={form.description ?? ''}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </div>

            <div className="sm:col-span-2">
              <TextareaField
                id="proc-observations"
                label="Observações operacionais (opcional)"
                rows={2}
                value={form.observations ?? ''}
                onChange={(e) => setForm({ ...form, observations: e.target.value })}
              />
            </div>
          </div>

          <p className="text-[11px] text-[#64748B] bg-[#F4F7FA] border border-slate-200 rounded-lg px-3 py-2">
            Estrutura preparada para futura integração com tabelas de honorários e convênios.
            Nenhum valor financeiro é cobrado ou calculado nesta versão demonstrativa.
          </p>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
            <Button variant="secondary" onClick={() => setModalOpen(false)} disabled={submitting}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={submitting}>
              {submitting ? 'Salvando...' : editingItem ? 'Salvar alterações' : 'Cadastrar procedimento'}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
        title="Excluir procedimento do catálogo?"
        description={`O procedimento "${deleteTarget?.name ?? ''}" não possui agendamentos vinculados e será removido permanentemente do catálogo demonstrativo.`}
        confirmLabel="Confirmar exclusão"
        variant="danger"
        loading={deleting}
      />
    </>
  );
}
