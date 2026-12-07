import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ClipboardList,
  Layers,
  Pencil,
  Plus,
  Power,
  Trash2,
} from 'lucide-react';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { InputField, SelectField, TextareaField } from '@/src/components/ui/FormFields';
import { Modal } from '@/src/components/ui/Modal';
import {
  ClinicalTemplateInput,
  isClinicalTemplateReferenced,
  normalizeFieldKey,
  validateClinicalTemplateInput,
} from '@/src/domain/clinicalTemplateRules';
import {
  CLINICAL_TEMPLATE_CATEGORY_LABELS,
  CLINICAL_TEMPLATE_FIELD_TYPE_LABELS,
} from '@/src/lib/locale';
import { generateUuid } from '@/src/lib/uuid';
import { ClinicDataSnapshot } from '@/src/repositories/contracts';
import { clinicService } from '@/src/services/clinicService';
import {
  ClinicalTemplate,
  ClinicalTemplateCategory,
  ClinicalTemplateField,
  ClinicalTemplateFieldType,
  ClinicalTemplateSection,
  ClinicalTemplateTargetKind,
} from '@/src/types/models';

interface ClinicalTemplatesSectionProps {
  snapshot: ClinicDataSnapshot;
  onChanged: () => Promise<void>;
}

const TARGET_KIND_LABELS: Record<ClinicalTemplateTargetKind, string> = {
  anamnese: 'Anamnese',
  exame_clinico: 'Exame clínico',
  atendimento: 'Atendimento / Ficha clínica',
};

function createBlankField(order: number): ClinicalTemplateField {
  return {
    id: generateUuid(),
    key: `campo_${order}`,
    label: '',
    type: 'short_text',
    required: false,
    placeholder: '',
    helpText: '',
    options: [],
    order,
  };
}

function createBlankSection(order: number): ClinicalTemplateSection {
  return {
    id: generateUuid(),
    title: `Seção ${order}`,
    description: '',
    order,
    fields: [createBlankField(1)],
  };
}

function createEmptyTemplateForm(): ClinicalTemplateInput {
  return {
    code: '',
    name: '',
    category: 'personalizado',
    targetKind: 'anamnese',
    specialtyHint: '',
    description: '',
    active: true,
    sections: [createBlankSection(1)],
  };
}

export function ClinicalTemplatesSection({
  snapshot,
  onChanged,
}: ClinicalTemplatesSectionProps) {
  const { showToast } = useToast();
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<ClinicalTemplate | null>(null);
  const [form, setForm] = useState<ClinicalTemplateInput>(createEmptyTemplateForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [deletingTarget, setDeletingTarget] = useState<ClinicalTemplate | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  const templates = useMemo(() => {
    return snapshot.clinicalTemplates
      .filter((t) => (categoryFilter === 'all' ? true : t.category === categoryFilter))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [snapshot.clinicalTemplates, categoryFilter]);

  const openCreateModal = () => {
    setEditingTemplate(null);
    setErrors({});
    setForm(createEmptyTemplateForm());
    setModalOpen(true);
  };

  const openEditModal = (tpl: ClinicalTemplate) => {
    setEditingTemplate(tpl);
    setErrors({});
    setForm({
      code: tpl.code,
      name: tpl.name,
      category: tpl.category,
      targetKind: tpl.targetKind,
      specialtyHint: tpl.specialtyHint ?? '',
      description: tpl.description ?? '',
      active: tpl.active,
      sections: tpl.sections.map((sec) => ({
        ...sec,
        fields: sec.fields.map((f) => ({
          ...f,
          options: f.options ? [...f.options] : [],
        })),
      })),
    });
    setModalOpen(true);
  };

  const addSection = () => {
    setForm((prev) => ({
      ...prev,
      sections: [...prev.sections, createBlankSection(prev.sections.length + 1)],
    }));
  };

  const removeSection = (sectionIdx: number) => {
    setForm((prev) => ({
      ...prev,
      sections: prev.sections
        .filter((_, idx) => idx !== sectionIdx)
        .map((s, idx) => ({ ...s, order: idx + 1 })),
    }));
  };

  const updateSection = (sectionIdx: number, patch: Partial<ClinicalTemplateSection>) => {
    setForm((prev) => ({
      ...prev,
      sections: prev.sections.map((sec, idx) => (idx === sectionIdx ? { ...sec, ...patch } : sec)),
    }));
  };

  const addField = (sectionIdx: number) => {
    setForm((prev) => ({
      ...prev,
      sections: prev.sections.map((sec, idx) => {
        if (idx !== sectionIdx) return sec;
        const nextField = createBlankField(sec.fields.length + 1);
        nextField.key = `campo_${sectionIdx + 1}_${sec.fields.length + 1}`;
        return { ...sec, fields: [...sec.fields, nextField] };
      }),
    }));
  };

  const removeField = (sectionIdx: number, fieldIdx: number) => {
    setForm((prev) => ({
      ...prev,
      sections: prev.sections.map((sec, idx) => {
        if (idx !== sectionIdx) return sec;
        return {
          ...sec,
          fields: sec.fields
            .filter((_, fIdx) => fIdx !== fieldIdx)
            .map((f, fIdx) => ({ ...f, order: fIdx + 1 })),
        };
      }),
    }));
  };

  const moveField = (sectionIdx: number, fieldIdx: number, dir: 'up' | 'down') => {
    setForm((prev) => ({
      ...prev,
      sections: prev.sections.map((sec, idx) => {
        if (idx !== sectionIdx) return sec;
        const targetIdx = dir === 'up' ? fieldIdx - 1 : fieldIdx + 1;
        if (targetIdx < 0 || targetIdx >= sec.fields.length) return sec;
        const copy = [...sec.fields];
        const [item] = copy.splice(fieldIdx, 1);
        copy.splice(targetIdx, 0, item);
        return {
          ...sec,
          fields: copy.map((f, i) => ({ ...f, order: i + 1 })),
        };
      }),
    }));
  };

  const updateField = (
    sectionIdx: number,
    fieldIdx: number,
    patch: Partial<ClinicalTemplateField>
  ) => {
    setForm((prev) => ({
      ...prev,
      sections: prev.sections.map((sec, sIdx) => {
        if (sIdx !== sectionIdx) return sec;
        return {
          ...sec,
          fields: sec.fields.map((f, fIdx) => (fIdx === fieldIdx ? { ...f, ...patch } : f)),
        };
      }),
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const validationErrors = validateClinicalTemplateInput(
      form,
      snapshot.clinicalTemplates,
      editingTemplate?.id
    );
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      showToast({
        variant: 'error',
        title: 'Revise os campos do modelo',
        description: Object.values(validationErrors)[0],
      });
      return;
    }

    setSaving(true);
    const res = editingTemplate
      ? await clinicService.updateClinicalTemplate(editingTemplate.id, form)
      : await clinicService.createClinicalTemplate(form);
    setSaving(false);

    if (!res.ok || !res.data) {
      showToast({
        variant: 'error',
        title: 'Erro ao salvar modelo clínico',
        description: res.error,
      });
      return;
    }

    await onChanged();
    setModalOpen(false);
    showToast({
      variant: 'success',
      title: editingTemplate
        ? `Modelo atualizado para versão v${res.data.version}`
        : 'Modelo clínico criado',
      description: editingTemplate
        ? 'Registros clínicos históricos permanecem vinculados à versão anterior sem alteração retroativa.'
        : `"${res.data.name}" já está disponível na seleção do prontuário.`,
    });
  };

  const handleToggleActive = async (tpl: ClinicalTemplate) => {
    const res = await clinicService.toggleClinicalTemplateActive(tpl.id, !tpl.active);
    if (!res.ok) {
      showToast({ variant: 'error', title: 'Erro ao alterar situação', description: res.error });
      return;
    }
    await onChanged();
    showToast({
      variant: 'info',
      title: tpl.active ? 'Modelo inativado' : 'Modelo reativado',
      description: tpl.active
        ? 'Registros antigos permanecem preservados.'
        : 'O modelo voltou a aparecer para novos preenchimentos.',
    });
  };

  const handleConfirmDelete = async () => {
    if (!deletingTarget) return;
    setDeleting(true);
    const res = await clinicService.deleteClinicalTemplate(deletingTarget.id);
    setDeleting(false);
    setDeletingTarget(null);

    if (!res.ok) {
      showToast({
        variant: 'error',
        title: 'Exclusão não permitida',
        description: res.error,
      });
      return;
    }

    await onChanged();
    showToast({
      variant: 'success',
      title: 'Modelo excluído',
      description: 'O modelo sem registros vinculados foi removido.',
    });
  };

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
        <div className="flex items-start gap-2.5">
          <ClipboardList className="w-4 h-4 text-[#24677D] mt-0.5 shrink-0" />
          <div>
            <h2 className="text-base font-semibold text-[#172B3A]">
              Modelos de Anamnese e Fichas Clínicas
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              Personalize questionários por especialidade com versionamento automático e sem efeito
              retroativo em prontuários já salvos.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            aria-label="Filtrar modelos por categoria"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#24677D]/25 focus:border-[#24677D]"
          >
            <option value="all">Todas as categorias</option>
            {Object.entries(CLINICAL_TEMPLATE_CATEGORY_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>

          <Button
            variant="primary"
            size="sm"
            onClick={openCreateModal}
            icon={<Plus className="w-3.5 h-3.5" />}
          >
            Novo modelo
          </Button>
        </div>
      </div>

      {templates.length === 0 ? (
        <EmptyState
          icon={<Layers className="w-5 h-5" />}
          title="Nenhum modelo encontrado"
          description="Ajuste o filtro de categoria ou crie um novo modelo clínico personalizado."
        />
      ) : (
        <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
          {templates.map((tpl) => {
            const totalFields = tpl.sections.reduce((sum, s) => sum + s.fields.length, 0);
            const ref = isClinicalTemplateReferenced(tpl.id, snapshot.clinicalFormRecords);
            return (
              <div
                key={tpl.id}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white hover:bg-slate-50/70"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono tabular-nums text-[11px] font-semibold text-[#24677D] bg-[#F4F7FA] border border-slate-200 px-1.5 py-0.5 rounded">
                      {tpl.code}
                    </span>
                    <span className="text-sm font-semibold text-[#142D40] truncate">
                      {tpl.name}
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-[#172B3A] bg-slate-100 px-1.5 py-0.5 rounded">
                      v{tpl.version}
                    </span>
                    <span
                      className={`text-[11px] font-medium px-2 py-0.5 rounded border ${
                        tpl.active
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : 'bg-slate-100 border-slate-200 text-[#64748B]'
                      }`}
                    >
                      {tpl.active ? 'Ativo' : 'Inativo'}
                    </span>
                  </div>

                  <p className="text-xs text-[#64748B]">
                    {CLINICAL_TEMPLATE_CATEGORY_LABELS[tpl.category]} ·{' '}
                    {TARGET_KIND_LABELS[tpl.targetKind]} · {tpl.sections.length} seção(ões) ·{' '}
                    {totalFields} campo(s)
                    {ref.referenced ? ` · ${ref.count} registro(s) vinculado(s)` : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => openEditModal(tpl)}
                    icon={<Pencil className="w-3.5 h-3.5" />}
                  >
                    Editar
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleToggleActive(tpl)}
                    icon={<Power className="w-3.5 h-3.5" />}
                  >
                    {tpl.active ? 'Inativar' : 'Ativar'}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={ref.referenced}
                    title={
                      ref.referenced
                        ? 'Modelos com registros vinculados devem ser inativados, não excluídos.'
                        : 'Excluir modelo sem registros'
                    }
                    onClick={() => setDeletingTarget(tpl)}
                    icon={<Trash2 className="w-3.5 h-3.5" />}
                  >
                    Excluir
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Template Editor Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          editingTemplate
            ? `Editar modelo: ${editingTemplate.name} (atual v${editingTemplate.version})`
            : 'Novo modelo clínico'
        }
        subtitle="Configure seções, campos, obrigatoriedade e opções. Alterações criam nova versão sem modificar fichas antigas."
      >
        <form onSubmit={handleSave} className="space-y-5">
          {editingTemplate && (
            <div className="p-3 rounded-lg bg-[#F4F7FA] border border-slate-200 text-xs text-[#172B3A]">
              Ao salvar, a versão deste modelo passará de{' '}
              <strong className="font-mono">v{editingTemplate.version}</strong> para{' '}
              <strong className="font-mono">v{editingTemplate.version + 1}</strong>. Todos os
              prontuários salvos anteriormente preservarão os rótulos e a versão original.
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <InputField
              id="tpl-code"
              label="Código do modelo"
              required
              placeholder="Ex.: ANAM-CUSTOM-01"
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
              error={errors.code}
            />
            <InputField
              id="tpl-name"
              label="Nome do modelo"
              required
              placeholder="Ex.: Ficha de Avaliação Bucomaxilo"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              error={errors.name}
            />
            <SelectField
              id="tpl-category"
              label="Categoria / Especialidade"
              value={form.category}
              onChange={(e) =>
                setForm({ ...form, category: e.target.value as ClinicalTemplateCategory })
              }
            >
              {Object.entries(CLINICAL_TEMPLATE_CATEGORY_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </SelectField>
            <SelectField
              id="tpl-targetKind"
              label="Finalidade no prontuário"
              value={form.targetKind}
              onChange={(e) =>
                setForm({ ...form, targetKind: e.target.value as ClinicalTemplateTargetKind })
              }
            >
              {Object.entries(TARGET_KIND_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </SelectField>
            <div className="sm:col-span-2">
              <TextareaField
                id="tpl-desc"
                label="Descrição"
                rows={2}
                value={form.description ?? ''}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </div>
          </div>

          {/* Sections Builder */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                Seções e campos ({form.sections.length})
              </h3>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={addSection}
                icon={<Plus className="w-3.5 h-3.5" />}
              >
                Adicionar seção
              </Button>
            </div>

            {errors.sections && <p className="text-xs text-red-700">{errors.sections}</p>}

            {form.sections.map((sec, sIdx) => (
              <div
                key={sec.id}
                className="p-4 rounded-xl border border-slate-200 bg-[#F4F7FA] space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1">
                    <InputField
                      id={`sec-title-${sIdx}`}
                      label={`Título da seção ${sIdx + 1}`}
                      required
                      value={sec.title}
                      onChange={(e) => updateSection(sIdx, { title: e.target.value })}
                      error={errors[`section_${sIdx}`]}
                    />
                  </div>
                  {form.sections.length > 1 && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => removeSection(sIdx)}
                      className="mt-6"
                    >
                      Remover seção
                    </Button>
                  )}
                </div>

                {errors[`section_fields_${sIdx}`] && (
                  <p className="text-xs text-red-700">{errors[`section_fields_${sIdx}`]}</p>
                )}

                <div className="space-y-2.5">
                  {sec.fields.map((field, fIdx) => {
                    const needsOptions =
                      field.type === 'single_select' || field.type === 'multi_select';
                    return (
                      <div
                        key={field.id}
                        className="p-3 rounded-lg bg-white border border-slate-200 space-y-2.5"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                          <div className="sm:col-span-5">
                            <InputField
                              id={`fld-lbl-${sIdx}-${fIdx}`}
                              label={`Campo ${fIdx + 1}`}
                              required
                              value={field.label}
                              onChange={(e) => {
                                const nextLabel = e.target.value;
                                updateField(sIdx, fIdx, {
                                  label: nextLabel,
                                  key: editingTemplate
                                    ? field.key
                                    : normalizeFieldKey(nextLabel) || field.key,
                                });
                              }}
                              error={errors[`field_label_${sIdx}_${fIdx}`]}
                            />
                          </div>

                          <div className="sm:col-span-4">
                            <SelectField
                              id={`fld-type-${sIdx}-${fIdx}`}
                              label="Tipo"
                              value={field.type}
                              onChange={(e) =>
                                updateField(sIdx, fIdx, {
                                  type: e.target.value as ClinicalTemplateFieldType,
                                })
                              }
                            >
                              {Object.entries(CLINICAL_TEMPLATE_FIELD_TYPE_LABELS).map(
                                ([typeKey, label]) => (
                                  <option key={typeKey} value={typeKey}>
                                    {label}
                                  </option>
                                )
                              )}
                            </SelectField>
                          </div>

                          <div className="sm:col-span-3 flex items-center justify-end gap-1 pb-0.5">
                            <button
                              type="button"
                              onClick={() => moveField(sIdx, fIdx, 'up')}
                              disabled={fIdx === 0}
                              aria-label="Subir campo"
                              className="p-1.5 rounded border border-slate-200 text-[#64748B] hover:text-[#172B3A] disabled:opacity-40 cursor-pointer"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveField(sIdx, fIdx, 'down')}
                              disabled={fIdx === sec.fields.length - 1}
                              aria-label="Descer campo"
                              className="p-1.5 rounded border border-slate-200 text-[#64748B] hover:text-[#172B3A] disabled:opacity-40 cursor-pointer"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            {sec.fields.length > 1 && (
                              <button
                                type="button"
                                onClick={() => removeField(sIdx, fIdx)}
                                aria-label="Remover campo"
                                className="p-1.5 rounded border border-slate-200 text-red-700 hover:bg-red-50 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-4 text-xs text-[#172B3A]">
                          <label className="inline-flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={field.required}
                              onChange={(e) =>
                                updateField(sIdx, fIdx, { required: e.target.checked })
                              }
                              className="rounded border-slate-300 text-[#142D40]"
                            />
                            <span>Obrigatório ao finalizar</span>
                          </label>

                          <label className="inline-flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(field.optionalByAgeGroup)}
                              onChange={(e) =>
                                updateField(sIdx, fIdx, { optionalByAgeGroup: e.target.checked })
                              }
                              className="rounded border-slate-300 text-[#142D40]"
                            />
                            <span>Opcional por faixa etária</span>
                          </label>

                          <span className="text-[11px] font-mono text-[#64748B]">
                            chave: {field.key}
                          </span>
                        </div>

                        {needsOptions && (
                          <div>
                            <InputField
                              id={`fld-opts-${sIdx}-${fIdx}`}
                              label="Opções (separadas por ponto e vírgula `;`)"
                              placeholder="Opção 1; Opção 2; Opção 3"
                              value={(field.options ?? []).join('; ')}
                              onChange={(e) =>
                                updateField(sIdx, fIdx, {
                                  options: e.target.value
                                    .split(';')
                                    .map((o) => o.trim()),
                                })
                              }
                              error={errors[`field_options_${sIdx}_${fIdx}`]}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => addField(sIdx)}
                  icon={<Plus className="w-3.5 h-3.5" />}
                >
                  Adicionar campo na seção
                </Button>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setModalOpen(false)}
              disabled={saving}
            >
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving
                ? 'Salvando...'
                : editingTemplate
                  ? `Salvar versão v${editingTemplate.version + 1}`
                  : 'Criar modelo'}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deletingTarget)}
        onClose={() => setDeletingTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
        title="Excluir modelo clínico?"
        description={
          deletingTarget
            ? `O modelo "${deletingTarget.name}" (${deletingTarget.code}) será excluído permanentemente desta base demonstrativa.`
            : ''
        }
        confirmLabel="Confirmar exclusão"
        variant="danger"
        loading={deleting}
      />
    </section>
  );
}
