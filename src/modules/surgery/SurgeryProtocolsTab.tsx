import React, { useState } from 'react';
import { CopyPlus, Info, Layers, Power, Trash2 } from 'lucide-react';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { Modal } from '@/src/components/ui/Modal';
import { SURGICAL_LOCATION_TYPE_LABELS } from '@/src/domain/surgery/surgicalCaseRules';
import { surgeryService } from '@/src/services/surgeryService';
import type {
  ClinicDataSnapshot,
  SurgicalLocationType,
  SurgicalProtocolTemplate,
} from '@/src/types/models';

export function SurgeryProtocolsTab({
  snapshot,
  onRefresh,
}: {
  snapshot: ClinicDataSnapshot;
  onRefresh: () => Promise<void>;
}) {
  const { showToast } = useToast();
  const [modalOpen, setModalOpen] = useState(false);
  const [versioningBase, setVersioningBase] = useState<SurgicalProtocolTemplate | null>(null);
  const [name, setName] = useState('');
  const [specialty, setSpecialty] = useState('Cirurgia Oral');
  const [locationType, setLocationType] = useState<SurgicalLocationType>('consultorio_odontologico');
  const [durationStr, setDurationStr] = useState('60');
  const [promptsText, setPromptsText] = useState('');
  const [checklistText, setChecklistText] = useState('');
  const [offsetsText, setOffsetsText] = useState('7: Retorno 7 dias');
  const [saving, setSaving] = useState(false);

  const templates = snapshot.surgicalProtocolTemplates ?? [];
  const usedIds = new Set(
    (snapshot.surgicalCases ?? []).map((c) => c.protocolTemplateId).filter(Boolean)
  );

  const openNewModal = () => {
    setVersioningBase(null);
    setName('');
    setSpecialty('Cirurgia Oral');
    setLocationType('consultorio_odontologico');
    setDurationStr('60');
    setPromptsText('Conferir região anatômica\nConferir exames de imagem prévios');
    setChecklistText(
      'Conferir identificação do paciente\nRevisar anamnese e alertas\nConferir consentimento informativo (demo)'
    );
    setOffsetsText('7: Retorno 7 dias\n14: Remoção de sutura');
    setModalOpen(true);
  };

  const openNewVersionModal = (tpl: SurgicalProtocolTemplate) => {
    setVersioningBase(tpl);
    setName(tpl.name);
    setSpecialty(tpl.specialty);
    setLocationType(tpl.defaultLocationType ?? 'consultorio_odontologico');
    setDurationStr(String(tpl.defaultEstimatedDurationMinutes ?? 60));
    setPromptsText(tpl.planningPrompts.join('\n'));
    setChecklistText(tpl.checklistTemplateItems.map((i) => i.description).join('\n'));
    setOffsetsText(tpl.followUpDayOffsets.map((o) => `${o.dayOffset}: ${o.label}`).join('\n'));
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const planningPrompts = promptsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const checklistTemplateItems = checklistText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((description) => ({
        category: 'planejamento' as const,
        description,
      }));
    const followUpDayOffsets = offsetsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [dPart, ...rest] = line.split(':');
        const dayOffset = Number.parseInt(dPart.trim(), 10);
        const label = rest.join(':').trim() || `Retorno ${dayOffset} dias`;
        return { dayOffset: Number.isFinite(dayOffset) ? dayOffset : 7, label };
      });

    setSaving(true);
    try {
      const payload = {
        name,
        specialty,
        defaultLocationType: locationType,
        defaultEstimatedDurationMinutes: Number(durationStr) || 60,
        planningPrompts,
        checklistTemplateItems,
        suggestedDocumentTitles: versioningBase?.suggestedDocumentTitles ?? [
          'Termo informativo demonstrativo',
        ],
        plannedMaterialsBlueprint: versioningBase?.plannedMaterialsBlueprint ?? [],
        operativeRecordSectionPrompts: versioningBase?.operativeRecordSectionPrompts ?? [
          'Procedimentos realizados',
          'Achados e condição ao término',
        ],
        followUpDayOffsets,
        notes: 'Modelo estrutural personalizável (sem conteúdo prescritivo).',
      };

      const res = versioningBase
        ? await surgeryService.createNewProtocolTemplateVersion(versioningBase.id, payload)
        : await surgeryService.createProtocolTemplate(payload);

      if (!res.ok) {
        showToast('error', res.error ?? 'Erro ao salvar modelo estrutural.');
        return;
      }
      setModalOpen(false);
      await onRefresh();
      showToast(
        'success',
        versioningBase
          ? `Nova versão v${res.data?.versionNumber} criada preservando a versão anterior.`
          : 'Modelo estrutural criado com sucesso.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (tpl: SurgicalProtocolTemplate) => {
    const res = await surgeryService.setProtocolTemplateActive(tpl.id, !tpl.active);
    if (!res.ok) {
      showToast('error', res.error ?? 'Erro ao atualizar status do modelo.');
      return;
    }
    await onRefresh();
    showToast('success', tpl.active ? 'Modelo inativado.' : 'Modelo reativado.');
  };

  const handleDelete = async (tpl: SurgicalProtocolTemplate) => {
    const res = await surgeryService.deleteProtocolTemplateIfUnused(tpl.id);
    if (!res.ok) {
      showToast('error', res.error ?? 'Não é possível excluir modelo já utilizado.');
      return;
    }
    await onRefresh();
    showToast('success', 'Modelo não utilizado excluído.');
  };

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-slate-200 bg-[#F4F7FA] p-3.5 text-xs text-[#172B3A] flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2 max-w-3xl">
          <Info className="w-4 h-4 text-[#24677D] shrink-0 mt-0.5" />
          <p>
            <strong>Modelos estruturais personalizáveis (não validados clinicamente):</strong> servem apenas para organizar tópicos administrativos, itens de checklist pendentes, materiais planejados e datas sugeridas de retorno. <strong>Nunca pré-preenchem diagnósticos, prescrições, doses ou condutas clínicas.</strong> Editar um modelo gera uma nova versão preservando casos históricos.
          </p>
        </div>
        <Button size="sm" onClick={openNewModal}>
          <CopyPlus className="w-3.5 h-3.5" />
          Novo modelo estrutural
        </Button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {templates.map((tpl) => {
          const isUsed = usedIds.has(tpl.id);
          return (
            <div
              key={tpl.id}
              className={`rounded-lg border p-4 space-y-2.5 ${
                tpl.active ? 'border-slate-200 bg-white' : 'border-slate-200 bg-slate-50 opacity-75'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h3 className="text-sm font-semibold text-[#142D40]">{tpl.name}</h3>
                    <span className="px-2 py-0.5 rounded bg-sky-50 text-[#142D40] text-[11px] font-mono">
                      v{tpl.versionNumber}
                    </span>
                    {!tpl.isCurrentVersion && (
                      <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-700 text-[11px]">
                        Versão anterior
                      </span>
                    )}
                    {!tpl.active && (
                      <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[11px]">
                        Inativo
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#64748B] mt-0.5">
                    {tpl.specialty} ·{' '}
                    {tpl.defaultLocationType
                      ? SURGICAL_LOCATION_TYPE_LABELS[tpl.defaultLocationType]
                      : 'Local flexível'}{' '}
                    · {tpl.defaultEstimatedDurationMinutes ?? 60} min est.
                  </p>
                </div>
              </div>

              <div className="text-[11px] text-[#64748B] flex flex-wrap gap-3">
                <span>Checklist: {tpl.checklistTemplateItems.length} itens</span>
                <span>Materiais planejados: {tpl.plannedMaterialsBlueprint.length}</span>
                <span>Retornos sugeridos: {tpl.followUpDayOffsets.length}</span>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => openNewVersionModal(tpl)}
                >
                  <Layers className="w-3.5 h-3.5" />
                  Nova versão (v{tpl.versionNumber + 1})
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => handleToggleActive(tpl)}
                >
                  <Power className="w-3.5 h-3.5" />
                  {tpl.active ? 'Inativar' : 'Reativar'}
                </Button>
                {!isUsed && (
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => handleDelete(tpl)}
                    title="Excluir modelo ainda não utilizado"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          versioningBase
            ? `Criar Versão v${versioningBase.versionNumber + 1} de "${versioningBase.name}"`
            : 'Novo Modelo Estrutural Cirúrgico'
        }
        size="lg"
      >
        <form onSubmit={handleSave} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Nome do modelo *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Especialidade *</label>
              <input
                type="text"
                required
                value={specialty}
                onChange={(e) => setSpecialty(e.target.value)}
                className="w-full rounded border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Local padrão</label>
              <select
                value={locationType}
                onChange={(e) => setLocationType(e.target.value as SurgicalLocationType)}
                className="w-full rounded border border-slate-300 bg-white px-3 py-1.5 text-sm"
              >
                {(
                  Object.keys(SURGICAL_LOCATION_TYPE_LABELS) as SurgicalLocationType[]
                ).map((lt) => (
                  <option key={lt} value={lt}>
                    {SURGICAL_LOCATION_TYPE_LABELS[lt]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">
                Duração estimada padrão (min)
              </label>
              <input
                type="number"
                min={15}
                max={720}
                value={durationStr}
                onChange={(e) => setDurationStr(e.target.value)}
                className="w-full rounded border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">
              Tópicos estruturais de planejamento (1 por linha)
            </label>
            <textarea
              rows={3}
              value={promptsText}
              onChange={(e) => setPromptsText(e.target.value)}
              className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">
              Itens do checklist pré-operatório (1 por linha — sempre iniciam pendentes)
            </label>
            <textarea
              rows={4}
              value={checklistText}
              onChange={(e) => setChecklistText(e.target.value)}
              className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">
              Sugestões de retorno pós-operatório (formato "dias: descrição", 1 por linha)
            </label>
            <textarea
              rows={2}
              value={offsetsText}
              onChange={(e) => setOffsetsText(e.target.value)}
              className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Salvando...' : versioningBase ? 'Publicar nova versão' : 'Criar modelo'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
