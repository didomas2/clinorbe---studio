import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  Eye,
  EyeOff,
  RotateCcw,
  Save,
  X,
} from 'lucide-react';
import type { PermissionCode } from '@/shared/authContracts';
import { Button } from '@/src/components/ui/Button';
import {
  ALL_EXECUTIVE_DASHBOARD_CARD_IDS,
  PROFILE_DEFAULT_CARDS,
} from '@/src/data/analyticsSeedData';
import {
  DASHBOARD_CARD_POLICIES,
  getAllowedDashboardCardIds,
  type ExecutiveDashboardCardView,
} from '@/src/domain/analytics/executiveDashboardRules';
import type {
  ExecutiveDashboardCardId,
  ExecutiveDashboardPayerFilter,
  ExecutiveDashboardPreferences,
  ExecutiveProfileView,
} from '@/src/types/analytics';
import type { ServiceLocation } from '@/src/types/models';

export const DASHBOARD_PROFILE_VIEW_LABELS: Record<ExecutiveProfileView, string> = {
  gestor: 'Visão Gestor / Diretoria',
  profissional_autonomo: 'Visão Profissional Autônomo',
  recepcao_comercial: 'Visão Recepção & Comercial',
  financeiro: 'Visão Financeiro',
};

export interface DashboardCustomizationDraft {
  profileView: ExecutiveProfileView;
  visibleCardIds: ExecutiveDashboardCardId[];
  cardOrder: ExecutiveDashboardCardId[];
  defaultPeriodDays: 7 | 30 | 90;
  defaultServiceLocationId: string;
  defaultPayerType: ExecutiveDashboardPayerFilter;
}

interface DashboardCustomizationPanelProps {
  open: boolean;
  onClose: () => void;
  preferences: ExecutiveDashboardPreferences;
  effectivePermissions?: readonly PermissionCode[];
  cardsById: Record<ExecutiveDashboardCardId, ExecutiveDashboardCardView>;
  serviceLocations: ServiceLocation[];
  isBackendMode: boolean;
  onSavePreferences: (draft: DashboardCustomizationDraft) => Promise<boolean>;
}

function buildDraftFromPreferences(
  prefs: ExecutiveDashboardPreferences,
  allowedIds: ExecutiveDashboardCardId[]
): DashboardCustomizationDraft {
  const allowedSet = new Set(allowedIds);
  const normalizedOrder = [
    ...prefs.cardOrder.filter((id) => allowedSet.has(id)),
    ...allowedIds.filter((id) => !prefs.cardOrder.includes(id)),
  ];
  return {
    profileView: prefs.profileView,
    visibleCardIds: prefs.visibleCardIds.filter((id) => allowedSet.has(id)),
    cardOrder: normalizedOrder,
    defaultPeriodDays: prefs.defaultPeriodDays,
    defaultServiceLocationId: prefs.defaultServiceLocationId ?? 'all',
    defaultPayerType: prefs.defaultPayerType ?? 'all',
  };
}

function draftsAreEqual(a: DashboardCustomizationDraft, b: DashboardCustomizationDraft): boolean {
  if (
    a.profileView !== b.profileView ||
    a.defaultPeriodDays !== b.defaultPeriodDays ||
    a.defaultServiceLocationId !== b.defaultServiceLocationId ||
    a.defaultPayerType !== b.defaultPayerType
  ) {
    return false;
  }
  if (a.visibleCardIds.length !== b.visibleCardIds.length) return false;
  if (a.cardOrder.length !== b.cardOrder.length) return false;
  for (let i = 0; i < a.visibleCardIds.length; i += 1) {
    if (a.visibleCardIds[i] !== b.visibleCardIds[i]) return false;
  }
  for (let i = 0; i < a.cardOrder.length; i += 1) {
    if (a.cardOrder[i] !== b.cardOrder[i]) return false;
  }
  return true;
}

export function DashboardCustomizationPanel({
  open,
  onClose,
  preferences,
  effectivePermissions,
  cardsById,
  serviceLocations,
  isBackendMode,
  onSavePreferences,
}: DashboardCustomizationPanelProps) {
  const allowedCardIds = useMemo(
    () => getAllowedDashboardCardIds(effectivePermissions),
    [effectivePermissions]
  );

  const initialDraft = useMemo(
    () => buildDraftFromPreferences(preferences, allowedCardIds),
    [preferences, allowedCardIds]
  );

  const [draft, setDraft] = useState<DashboardCustomizationDraft>(initialDraft);
  const [saving, setSaving] = useState(false);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);

  useEffect(() => {
    if (open) {
      setDraft(initialDraft);
      setConfirmDiscardOpen(false);
    }
  }, [open, initialDraft]);

  const isDirty = useMemo(() => !draftsAreEqual(draft, initialDraft), [draft, initialDraft]);

  if (!open) return null;

  const restrictedCount = ALL_EXECUTIVE_DASHBOARD_CARD_IDS.length - allowedCardIds.length;

  const handleToggleCard = (cardId: ExecutiveDashboardCardId) => {
    setDraft((prev) => {
      const exists = prev.visibleCardIds.includes(cardId);
      const nextVisible = exists
        ? prev.visibleCardIds.filter((id) => id !== cardId)
        : [...prev.visibleCardIds, cardId];
      return { ...prev, visibleCardIds: nextVisible };
    });
  };

  const handleMoveCard = (cardId: ExecutiveDashboardCardId, direction: -1 | 1) => {
    setDraft((prev) => {
      const order = [...prev.cardOrder];
      const idx = order.indexOf(cardId);
      const target = idx + direction;
      if (idx < 0 || target < 0 || target >= order.length) return prev;
      [order[idx], order[target]] = [order[target], order[idx]];
      return { ...prev, cardOrder: order };
    });
  };

  const handleApplyProfilePreset = (profileView: ExecutiveProfileView) => {
    const allowedSet = new Set(allowedCardIds);
    const presetVisible = PROFILE_DEFAULT_CARDS[profileView].filter((id) => allowedSet.has(id));
    setDraft((prev) => ({
      ...prev,
      profileView,
      visibleCardIds: presetVisible,
    }));
  };

  const handleRestoreDefaults = () => {
    const allowedSet = new Set(allowedCardIds);
    setDraft({
      profileView: 'gestor',
      visibleCardIds: PROFILE_DEFAULT_CARDS.gestor.filter((id) => allowedSet.has(id)),
      cardOrder: [...allowedCardIds],
      defaultPeriodDays: 30,
      defaultServiceLocationId: 'all',
      defaultPayerType: 'all',
    });
  };

  const handleCancelClick = () => {
    if (isDirty) {
      setConfirmDiscardOpen(true);
      return;
    }
    onClose();
  };

  const handleConfirmDiscard = () => {
    setDraft(initialDraft);
    setConfirmDiscardOpen(false);
    onClose();
  };

  const handleSave = async () => {
    if (isBackendMode || saving) return;
    setSaving(true);
    const ok = await onSavePreferences(draft);
    setSaving(false);
    if (ok) {
      setConfirmDiscardOpen(false);
      onClose();
    }
  };

  const previewCards = draft.cardOrder.filter((id) => draft.visibleCardIds.includes(id));

  return (
    <section
      aria-label="Personalização do Dashboard Executivo"
      className="bg-white border border-[#24677D]/30 rounded-xl p-4 sm:p-5 space-y-4 shadow-sm"
    >
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-3 border-b border-slate-100">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-[#172B3A]">
              Personalizar indicadores do Dashboard Executivo
            </h2>
            {isDirty && (
              <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-200">
                Alterações não salvas
              </span>
            )}
          </div>
          <p className="text-xs text-[#64748B] mt-0.5">
            Ajuste os cards visíveis, a ordem e a janela padrão. As preferências ficam isoladas
            exclusivamente para o seu usuário na organização ativa e só são gravadas ao clicar em{' '}
            <strong>Salvar personalização</strong>.
          </p>
        </div>

        <button
          type="button"
          onClick={handleCancelClick}
          aria-label="Fechar personalização do dashboard"
          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer self-end sm:self-start"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {isBackendMode && (
        <div className="p-3 rounded-lg border border-amber-300 bg-amber-50 text-xs text-amber-950 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <strong>Persistência desabilitada no modo backend atual:</strong> a gravação de
            preferências do dashboard executivo ainda não foi migrada para a API REST v1 e não faz
            fallback silencioso para armazenamento local.
          </div>
        </div>
      )}

      {restrictedCount > 0 && (
        <p className="text-[11px] text-[#64748B] bg-[#F4F7FA] border border-slate-200 rounded-lg px-3 py-2">
          {restrictedCount} indicador(es) restrito(s) por permissão do seu perfil não são exibidos
          nesta lista (proteção de dados clínicos e financeiros).
        </p>
      )}

      {/* Profile Preset & Default Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div>
          <label
            htmlFor="dash-custom-profile"
            className="block text-[11px] font-medium text-[#64748B] mb-1"
          >
            Perfil pré-configurado
          </label>
          <select
            id="dash-custom-profile"
            value={draft.profileView}
            onChange={(e) => handleApplyProfilePreset(e.target.value as ExecutiveProfileView)}
            disabled={isBackendMode}
            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-[#142D40]"
          >
            {Object.entries(DASHBOARD_PROFILE_VIEW_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="dash-custom-period"
            className="block text-[11px] font-medium text-[#64748B] mb-1"
          >
            Janela padrão
          </label>
          <select
            id="dash-custom-period"
            value={draft.defaultPeriodDays}
            onChange={(e) =>
              setDraft((prev) => ({
                ...prev,
                defaultPeriodDays: Number(e.target.value) as 7 | 30 | 90,
              }))
            }
            disabled={isBackendMode}
            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-[#142D40]"
          >
            <option value={7}>Últimos 7 dias</option>
            <option value={30}>Últimos 30 dias</option>
            <option value={90}>Últimos 90 dias</option>
          </select>
        </div>

        <div>
          <label
            htmlFor="dash-custom-location"
            className="block text-[11px] font-medium text-[#64748B] mb-1"
          >
            Local padrão
          </label>
          <select
            id="dash-custom-location"
            value={draft.defaultServiceLocationId}
            onChange={(e) =>
              setDraft((prev) => ({ ...prev, defaultServiceLocationId: e.target.value }))
            }
            disabled={isBackendMode}
            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-[#142D40]"
          >
            <option value="all">Todos os locais autorizados</option>
            {serviceLocations.map((loc) => (
              <option key={loc.id} value={loc.id}>
                {loc.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="dash-custom-payer"
            className="block text-[11px] font-medium text-[#64748B] mb-1"
          >
            Pagador padrão
          </label>
          <select
            id="dash-custom-payer"
            value={draft.defaultPayerType}
            onChange={(e) =>
              setDraft((prev) => ({
                ...prev,
                defaultPayerType: e.target.value as ExecutiveDashboardPayerFilter,
              }))
            }
            disabled={isBackendMode}
            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-[#142D40]"
          >
            <option value="all">Todos (Particular + Convênio)</option>
            <option value="particular">Particular</option>
            <option value="convenio">Convênio</option>
          </select>
        </div>
      </div>

      {/* Indicator toggles & ordering */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-[#172B3A]">
            Indicadores autorizados ({draft.visibleCardIds.length} de {allowedCardIds.length}{' '}
            visíveis)
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {draft.cardOrder.map((cardId, idx) => {
            const isVisible = draft.visibleCardIds.includes(cardId);
            const policy = DASHBOARD_CARD_POLICIES[cardId];
            return (
              <div
                key={cardId}
                className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-xs ${
                  isVisible
                    ? 'bg-[#F4F7FA] border-[#24677D]/40 text-[#172B3A]'
                    : 'bg-white border-slate-200 text-[#64748B]'
                }`}
              >
                <button
                  type="button"
                  disabled={isBackendMode}
                  onClick={() => handleToggleCard(cardId)}
                  className="flex items-center gap-2 text-left flex-1 min-w-0 cursor-pointer disabled:cursor-not-allowed"
                >
                  {isVisible ? (
                    <Eye className="w-3.5 h-3.5 text-[#24677D] shrink-0" />
                  ) : (
                    <EyeOff className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  )}
                  <span className="truncate font-medium">{policy.label}</span>
                </button>
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    disabled={isBackendMode || idx === 0}
                    onClick={() => handleMoveCard(cardId, -1)}
                    aria-label={`Mover ${policy.label} para cima`}
                    className="p-1 rounded hover:bg-slate-200 disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    disabled={isBackendMode || idx === draft.cardOrder.length - 1}
                    onClick={() => handleMoveCard(cardId, 1)}
                    aria-label={`Mover ${policy.label} para baixo`}
                    className="p-1 rounded hover:bg-slate-200 disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowDown className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Live Preview Strip */}
      <div className="p-3.5 rounded-lg border border-slate-200 bg-[#F8FAFC] space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-[#142D40]">
            Pré-visualização dos indicadores selecionados ({previewCards.length})
          </span>
          <span className="text-[11px] text-[#64748B]">
            Janela padrão: {draft.defaultPeriodDays}d
          </span>
        </div>
        {previewCards.length === 0 ? (
          <p className="text-xs text-amber-800">
            Nenhum card selecionado. Selecione ao menos um indicador antes de salvar.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            {previewCards.slice(0, 8).map((cardId) => {
              const c = cardsById[cardId];
              return (
                <div
                  key={cardId}
                  className="bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] text-[#64748B] truncate">{c.label}</span>
                    <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 shrink-0">
                      {c.dataBasis === 'estimado'
                        ? 'Estimado'
                        : c.dataBasis === 'indisponivel'
                          ? 'Indisp.'
                          : 'Apurado'}
                    </span>
                  </div>
                  <div className="font-mono font-semibold text-sm text-[#142D40] mt-1 truncate">
                    {c.value}
                  </div>
                </div>
              );
            })}
            {previewCards.length > 8 && (
              <div className="flex items-center justify-center bg-slate-100/70 border border-dashed border-slate-300 rounded-lg px-3 py-2 text-xs text-[#64748B]">
                +{previewCards.length - 8} card(s) selecionado(s)
              </div>
            )}
          </div>
        )}
      </div>

      {/* Inline unsaved discard confirmation (no window.confirm) */}
      {confirmDiscardOpen && (
        <div className="p-3 rounded-lg border border-amber-300 bg-amber-50 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-950">
          <span>
            Existem alterações não salvas na personalização do dashboard. Deseja descartá-las?
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setConfirmDiscardOpen(false)}
            >
              Continuar editando
            </Button>
            <Button variant="danger" size="sm" onClick={handleConfirmDiscard}>
              Descartar alterações
            </Button>
          </div>
        </div>
      )}

      {/* Explicit Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
        <Button
          variant="ghost"
          size="sm"
          disabled={isBackendMode || saving}
          onClick={handleRestoreDefaults}
          icon={<RotateCcw className="w-3.5 h-3.5" />}
        >
          Restaurar padrão
        </Button>

        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={handleCancelClick} disabled={saving}>
            Cancelar
          </Button>
          <Button
            variant="primary"
            size="sm"
            disabled={isBackendMode || saving || draft.visibleCardIds.length === 0}
            onClick={() => void handleSave()}
            icon={saving ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
          >
            {saving ? 'Salvando...' : 'Salvar personalização'}
          </Button>
        </div>
      </div>
    </section>
  );
}
