import React, { useState } from 'react';
import { Plus, Save } from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import {
  CRM_CHANNEL_CATEGORY_LABELS,
  CRM_STAGE_SEMANTIC_LABELS,
} from '@/src/domain/crm/crmLabelsAndDefaults';
import type { ClinicDataSnapshot } from '@/src/repositories/contracts';
import { crmService } from '@/src/services/crmService';
import type {
  CrmAcquisitionChannelCategory,
  CrmAttributionModel,
  CrmConversionMethodology,
  CrmStageSemanticCategory,
} from '@/src/types/crm';

interface CrmSettingsTabProps {
  snapshot: ClinicDataSnapshot;
  onRefresh: () => Promise<void>;
  onFeedback: (fb: { type: 'success' | 'error'; text: string }) => void;
}

export function CrmSettingsTab({
  snapshot,
  onRefresh,
  onFeedback,
}: CrmSettingsTabProps) {
  const settings = snapshot.crmSettings;
  const channels = snapshot.crmAcquisitionChannels ?? [];
  const stages = [...(snapshot.crmPipelineStages ?? [])].sort((a, b) => a.order - b.order);

  // Methodology settings
  const [attrModel, setAttrModel] = useState<CrmAttributionModel>(
    settings?.defaultAttributionModel ?? 'primeira_origem'
  );
  const [convMethod, setConvMethod] = useState<CrmConversionMethodology>(
    settings?.conversionMethodology ?? 'orcamento_aceito_ou_contratacao'
  );
  const [expiringDays, setExpiringDays] = useState(settings?.budgetExpiringSoonDays ?? 7);
  const [noContactDays, setNoContactDays] = useState(settings?.budgetNoRecentContactDays ?? 7);
  const [inactivityDays, setInactivityDays] = useState(
    settings?.patientInactivityDefaultDays ?? 180
  );
  const [fallbackMarginPct, setFallbackMarginPct] = useState(
    settings?.fallbackContributionMarginBp
      ? String(settings.fallbackContributionMarginBp / 100)
      : ''
  );

  // New custom acquisition channel
  const [newChName, setNewChName] = useState('');
  const [newChCat, setNewChCat] = useState<CrmAcquisitionChannelCategory>('organico_digital');
  const [newChPaid, setNewChPaid] = useState(false);

  // New custom pipeline stage
  const [newStageName, setNewStageName] = useState('');
  const [newStageSemantic, setNewStageSemantic] =
    useState<CrmStageSemanticCategory>('em_atendimento');
  const [newStageColor, setNewStageColor] = useState('#24677D');

  async function handleSaveSettings() {
    const parsedMargin = fallbackMarginPct.trim()
      ? Math.round(Number(fallbackMarginPct.replace(',', '.')) * 100)
      : undefined;
    if (
      parsedMargin !== undefined &&
      (!Number.isFinite(parsedMargin) || parsedMargin <= 0 || parsedMargin > 10000)
    ) {
      onFeedback({
        type: 'error',
        text: 'Informe uma margem estimada válida entre 1% e 100% ou deixe vazio.',
      });
      return;
    }

    const res = await crmService.updateSettings({
      defaultAttributionModel: attrModel,
      conversionMethodology: convMethod,
      budgetExpiringSoonDays: expiringDays,
      budgetNoRecentContactDays: noContactDays,
      patientInactivityDefaultDays: inactivityDays,
      fallbackContributionMarginBp: parsedMargin,
    });
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao salvar configurações.' });
      return;
    }
    await onRefresh();
    onFeedback({ type: 'success', text: 'Configurações metodológicas do CRM salvas.' });
  }

  async function handleAddChannel() {
    const res = await crmService.saveAcquisitionChannel({
      name: newChName,
      category: newChCat,
      isPaidMedia: newChPaid,
    });
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao adicionar canal.' });
      return;
    }
    setNewChName('');
    await onRefresh();
    onFeedback({ type: 'success', text: `Canal "${res.data?.name}" adicionado.` });
  }

  async function handleAddStage() {
    const res = await crmService.savePipelineStage({
      name: newStageName,
      semanticCategory: newStageSemantic,
      order: stages.length + 1,
      colorHex: newStageColor,
    });
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao adicionar etapa.' });
      return;
    }
    setNewStageName('');
    await onRefresh();
    onFeedback({
      type: 'success',
      text: `Etapa "${res.data?.name}" criada preservando categoria semântica para indicadores.`,
    });
  }

  async function handleToggleStage(stageId: string, active: boolean) {
    const st = stages.find((s) => s.id === stageId);
    if (!st) return;
    const res = await crmService.savePipelineStage({
      id: st.id,
      name: st.name,
      semanticCategory: st.semanticCategory,
      order: st.order,
      colorHex: st.colorHex,
      description: st.description,
      active,
    });
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao atualizar etapa.' });
      return;
    }
    await onRefresh();
    onFeedback({ type: 'success', text: `Etapa "${st.name}" atualizada.` });
  }

  return (
    <div className="space-y-6">
      {/* Metodologia & Prazos */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <h3 className="text-sm font-semibold text-[#142D40]">
          Metodologia de Atribuição, Conversão e Alertas Comerciais
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="block font-medium text-[#172B3A] mb-1">
              Modelo padrão de atribuição
            </label>
            <select
              value={attrModel}
              onChange={(e) => setAttrModel(e.target.value as CrmAttributionModel)}
              className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white"
            >
              <option value="primeira_origem">Primeira origem (padrão)</option>
              <option value="origem_recente">Origem mais recente</option>
            </select>
          </div>
          <div>
            <label className="block font-medium text-[#172B3A] mb-1">
              Evento de conversão comercial
            </label>
            <select
              value={convMethod}
              onChange={(e) => setConvMethod(e.target.value as CrmConversionMethodology)}
              className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white"
            >
              <option value="orcamento_aceito_ou_contratacao">
                Orçamento aceito ou contratação registrada
              </option>
              <option value="recebimento_confirmado">Recebimento financeiro confirmado</option>
            </select>
          </div>
          <div>
            <label className="block font-medium text-[#172B3A] mb-1">
              Margem de contribuição estimada p/ ROI (%, opcional)
            </label>
            <input
              type="text"
              value={fallbackMarginPct}
              onChange={(e) => setFallbackMarginPct(e.target.value)}
              placeholder="Deixe vazio para usar só fichas"
              className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium text-[#172B3A] mb-1">
              Alerta de orçamento expirando (dias)
            </label>
            <input
              type="number"
              min={1}
              value={expiringDays}
              onChange={(e) => setExpiringDays(Number(e.target.value) || 7)}
              className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium text-[#172B3A] mb-1">
              Orçamento sem contato recente (dias)
            </label>
            <input
              type="number"
              min={1}
              value={noContactDays}
              onChange={(e) => setNoContactDays(Number(e.target.value) || 7)}
              className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium text-[#172B3A] mb-1">
              Janela padrão sem atendimento (dias)
            </label>
            <input
              type="number"
              min={15}
              value={inactivityDays}
              onChange={(e) => setInactivityDays(Number(e.target.value) || 180)}
              className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <Button
            size="sm"
            variant="primary"
            icon={<Save className="w-3.5 h-3.5" />}
            onClick={handleSaveSettings}
          >
            Salvar metodologia
          </Button>
        </div>
      </section>

      {/* Canais de Aquisição Personalizados */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <h3 className="text-sm font-semibold text-[#142D40]">
          Canais de Aquisição ({channels.length})
        </h3>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input
            type="text"
            value={newChName}
            onChange={(e) => setNewChName(e.target.value)}
            placeholder="Novo canal personalizado (ex.: Evento local, Podcast)"
            className="flex-1 min-w-[200px] px-3 py-1.5 border border-slate-300 rounded-lg"
          />
          <select
            value={newChCat}
            onChange={(e) => setNewChCat(e.target.value as CrmAcquisitionChannelCategory)}
            className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
          >
            {Object.entries(CRM_CHANNEL_CATEGORY_LABELS).map(([k, lbl]) => (
              <option key={k} value={k}>
                {lbl}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-1.5 text-xs text-[#172B3A]">
            <input
              type="checkbox"
              checked={newChPaid}
              onChange={(e) => setNewChPaid(e.target.checked)}
            />
            Mídia paga
          </label>
          <Button
            size="sm"
            variant="secondary"
            icon={<Plus className="w-3.5 h-3.5" />}
            onClick={handleAddChannel}
          >
            Adicionar canal
          </Button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-2">
          {channels.map((ch) => (
            <div
              key={ch.id}
              className="rounded-lg border border-slate-200 px-3 py-2 text-xs flex items-center justify-between gap-2 bg-[#F4F7FA]/60"
            >
              <div>
                <div className="font-medium text-[#172B3A]">{ch.name}</div>
                <div className="text-[10px] text-[#64748B]">
                  {CRM_CHANNEL_CATEGORY_LABELS[ch.category]} · {ch.isPaidMedia ? 'Mídia paga' : 'Orgânico/Direto'}
                </div>
              </div>
              <span className="text-[10px] font-mono text-[#64748B]">{ch.code}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Personalização de Etapas do Pipeline (preservando categoria semântica) */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div>
          <h3 className="text-sm font-semibold text-[#142D40]">
            Etapas do Pipeline Comercial ({stages.length})
          </h3>
          <p className="text-xs text-[#64748B] mt-0.5">
            Personalize nomes, cores e situação ativa/inativa. As categorias semânticas permanecem estáveis para preservar a precisão dos indicadores.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input
            type="text"
            value={newStageName}
            onChange={(e) => setNewStageName(e.target.value)}
            placeholder="Nova etapa personalizada..."
            className="flex-1 min-w-[180px] px-3 py-1.5 border border-slate-300 rounded-lg"
          />
          <select
            value={newStageSemantic}
            onChange={(e) => setNewStageSemantic(e.target.value as CrmStageSemanticCategory)}
            className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
          >
            {Object.entries(CRM_STAGE_SEMANTIC_LABELS).map(([k, lbl]) => (
              <option key={k} value={k}>
                Semântica: {lbl}
              </option>
            ))}
          </select>
          <input
            type="color"
            value={newStageColor}
            onChange={(e) => setNewStageColor(e.target.value)}
            className="w-9 h-8 border border-slate-300 rounded cursor-pointer"
          />
          <Button
            size="sm"
            variant="secondary"
            icon={<Plus className="w-3.5 h-3.5" />}
            onClick={handleAddStage}
          >
            Adicionar etapa
          </Button>
        </div>

        <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
          {stages.map((st) => (
            <div
              key={st.id}
              className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
            >
              <div className="flex items-center gap-2.5">
                <span className="font-mono text-[11px] text-[#64748B] w-5">#{st.order}</span>
                <span
                  className="w-3 h-3 rounded-full shrink-0"
                  style={{ backgroundColor: st.colorHex }}
                />
                <span className="font-medium text-[#172B3A]">{st.name}</span>
                <span className="text-[10px] text-[#64748B] bg-slate-100 px-1.5 py-0.5 rounded">
                  Semântica: {CRM_STAGE_SEMANTIC_LABELS[st.semanticCategory]}
                </span>
              </div>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => handleToggleStage(st.id, !st.active)}
              >
                {st.active ? 'Ativa' : 'Inativa'}
              </Button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
