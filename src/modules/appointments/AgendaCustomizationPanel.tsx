import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Eye,
  MapPin,
  Palette,
  RotateCcw,
  Save,
  SlidersHorizontal,
  User,
  X,
} from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import {
  AGENDA_COLOR_MODE_LABELS,
  AGENDA_PALETTE,
  AGENDA_PALETTE_KEYS,
  CLINIC_DEFAULT_LOCATION_COLOR_KEY,
  DEFAULT_AGENDA_VISIBLE_FIELDS,
  resolveEntityPaletteKey,
} from '@/src/domain/agendaPreferencesRules';
import {
  APPOINTMENT_STATUS_LABELS,
  APPOINTMENT_TYPE_LABELS,
} from '@/src/lib/locale';
import type {
  AgendaColorMode,
  AgendaDisplayPreferences,
  AgendaPaletteKey,
  AgendaViewPreference,
  AgendaVisibleFields,
  Clinic,
  Professional,
  ServiceLocation,
} from '@/src/types/models';

interface AgendaCustomizationPanelProps {
  defaultAgendaView: AgendaViewPreference;
  agendaPreferences: AgendaDisplayPreferences;
  authorizedLocations: ServiceLocation[];
  professionals: Professional[];
  clinic: Clinic;
  saving?: boolean;
  backendMode?: boolean;
  onSave: (
    nextDefaultView: AgendaViewPreference,
    nextPreferences: AgendaDisplayPreferences
  ) => Promise<boolean>;
  onClose: () => void;
}

function areColorOverridesEqual(
  a: Record<string, AgendaPaletteKey> | undefined,
  b: Record<string, AgendaPaletteKey> | undefined
): boolean {
  const objA = a ?? {};
  const objB = b ?? {};
  const keysA = Object.keys(objA);
  const keysB = Object.keys(objB);
  if (keysA.length !== keysB.length) return false;
  return keysA.every((key) => objA[key] === objB[key]);
}

function areVisibleFieldsEqual(a: AgendaVisibleFields, b: AgendaVisibleFields): boolean {
  return (
    a.time === b.time &&
    a.patient === b.patient &&
    a.location === b.location &&
    a.procedure === b.procedure &&
    a.professional === b.professional &&
    a.status === b.status
  );
}

export function AgendaCustomizationPanel({
  defaultAgendaView,
  agendaPreferences,
  authorizedLocations,
  professionals,
  clinic,
  saving = false,
  backendMode = false,
  onSave,
  onClose,
}: AgendaCustomizationPanelProps) {
  const [draftDefaultView, setDraftDefaultView] =
    useState<AgendaViewPreference>(defaultAgendaView);
  const [draftPreferences, setDraftPreferences] = useState<AgendaDisplayPreferences>({
    ...agendaPreferences,
    colorOverrides: { ...(agendaPreferences.colorOverrides ?? {}) },
    visibleFields: { ...agendaPreferences.visibleFields },
  });
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);

  const isDirty = useMemo(() => {
    if (draftDefaultView !== defaultAgendaView) return true;
    if (draftPreferences.colorBy !== agendaPreferences.colorBy) return true;
    if (!areVisibleFieldsEqual(draftPreferences.visibleFields, agendaPreferences.visibleFields)) {
      return true;
    }
    if (!areColorOverridesEqual(draftPreferences.colorOverrides, agendaPreferences.colorOverrides)) {
      return true;
    }
    return false;
  }, [draftDefaultView, draftPreferences, defaultAgendaView, agendaPreferences]);

  useEffect(() => {
    if (!isDirty) {
      setDraftDefaultView(defaultAgendaView);
      setDraftPreferences({
        ...agendaPreferences,
        colorOverrides: { ...(agendaPreferences.colorOverrides ?? {}) },
        visibleFields: { ...agendaPreferences.visibleFields },
      });
    }
  }, [defaultAgendaView, agendaPreferences, isDirty]);

  const colorItems = useMemo(() => {
    if (draftPreferences.colorBy === 'location') {
      const items = authorizedLocations.map((loc) => ({
        key: loc.id,
        label: loc.name,
      }));
      items.push({
        key: CLINIC_DEFAULT_LOCATION_COLOR_KEY,
        label: `${clinic.tradeName || clinic.name} (padrão)`,
      });
      return items;
    }
    if (draftPreferences.colorBy === 'type') {
      return Object.entries(APPOINTMENT_TYPE_LABELS).map(([key, label]) => ({
        key,
        label,
      }));
    }
    if (draftPreferences.colorBy === 'professional') {
      return professionals.map((prof) => ({
        key: prof.id,
        label: prof.name,
      }));
    }
    return Object.entries(APPOINTMENT_STATUS_LABELS).map(([key, label]) => ({
      key,
      label,
    }));
  }, [draftPreferences.colorBy, authorizedLocations, professionals, clinic]);

  const orderedIds = useMemo(() => colorItems.map((i) => i.key), [colorItems]);

  const previewSample = useMemo(() => {
    const firstLocation = authorizedLocations[0];
    const firstProf = professionals[0];
    const sampleEntityKey =
      draftPreferences.colorBy === 'location'
        ? firstLocation?.id ?? CLINIC_DEFAULT_LOCATION_COLOR_KEY
        : draftPreferences.colorBy === 'type'
          ? 'consulta'
          : draftPreferences.colorBy === 'professional'
            ? firstProf?.id ?? 'prof-sample'
            : 'confirmed';

    const paletteKey = resolveEntityPaletteKey({
      colorBy: draftPreferences.colorBy,
      entityKey: sampleEntityKey,
      orderedIds,
      colorOverrides: draftPreferences.colorOverrides,
    });
    const palette = AGENDA_PALETTE[paletteKey];
    return {
      palette,
      locationName: firstLocation?.name ?? `${clinic.tradeName || clinic.name} (padrão)`,
      professionalName: firstProf?.name ?? 'Dra. Profissional Demo',
    };
  }, [draftPreferences, authorizedLocations, professionals, clinic, orderedIds]);

  const fieldDefinitions: Array<{
    key: keyof AgendaVisibleFields;
    label: string;
    essential?: boolean;
  }> = [
    { key: 'time', label: 'Horário', essential: true },
    { key: 'patient', label: 'Paciente', essential: true },
    { key: 'location', label: 'Local de atendimento' },
    { key: 'procedure', label: 'Procedimento / Tipo' },
    { key: 'professional', label: 'Profissional' },
    { key: 'status', label: 'Situação (texto)' },
  ];

  const handleToggleDraftField = (field: keyof AgendaVisibleFields, visible: boolean) => {
    if (field === 'time' || field === 'patient') return;
    setConfirmDiscardOpen(false);
    setDraftPreferences((prev) => ({
      ...prev,
      visibleFields: {
        ...prev.visibleFields,
        [field]: visible,
        time: true,
        patient: true,
      },
    }));
  };

  const handleChangeDraftColorOverride = (entityKey: string, paletteKey: AgendaPaletteKey) => {
    setConfirmDiscardOpen(false);
    const overrideKey = `${draftPreferences.colorBy}:${entityKey}`;
    setDraftPreferences((prev) => ({
      ...prev,
      colorOverrides: {
        ...(prev.colorOverrides ?? {}),
        [overrideKey]: paletteKey,
      },
    }));
  };

  const handleRestoreDraftDefaults = () => {
    setConfirmDiscardOpen(false);
    setDraftDefaultView('week');
    setDraftPreferences((prev) => ({
      ...prev,
      selectedLocationId: prev.selectedLocationId ?? 'all',
      colorBy: 'status',
      colorOverrides: {},
      visibleFields: { ...DEFAULT_AGENDA_VISIBLE_FIELDS },
    }));
  };

  const handleRequestClose = () => {
    if (saving) return;
    if (isDirty) {
      setConfirmDiscardOpen(true);
      return;
    }
    onClose();
  };

  const handleDiscardAndClose = () => {
    setConfirmDiscardOpen(false);
    setDraftDefaultView(defaultAgendaView);
    setDraftPreferences({
      ...agendaPreferences,
      colorOverrides: { ...(agendaPreferences.colorOverrides ?? {}) },
      visibleFields: { ...agendaPreferences.visibleFields },
    });
    onClose();
  };

  const handleSubmitSave = async () => {
    if (saving || backendMode) return;
    const saved = await onSave(draftDefaultView, {
      ...draftPreferences,
      visibleFields: {
        ...draftPreferences.visibleFields,
        time: true,
        patient: true,
      },
    });
    if (saved) {
      setConfirmDiscardOpen(false);
    }
  };

  return (
    <section
      aria-label="Personalização da visualização da agenda"
      className="bg-white border border-slate-200 rounded-xl p-4 space-y-4 shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="w-4 h-4 text-[#24677D]" aria-hidden="true" />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-[#142D40]">
                Personalização da Agenda
              </h2>
              {isDirty ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-900 border border-amber-300">
                  Alterações não salvas
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-emerald-50 text-emerald-800 border border-emerald-200">
                  <Check className="w-3 h-3" />
                  Salvo
                </span>
              )}
            </div>
            <p className="text-[11px] text-[#64748B]">
              Ajuste os campos e cores abaixo, confira a pré-visualização e clique em Salvar personalização.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={saving || backendMode}
            onClick={handleRestoreDraftDefaults}
            icon={<RotateCcw className="w-3.5 h-3.5" />}
          >
            Restaurar padrão
          </Button>
          <button
            type="button"
            onClick={handleRequestClose}
            aria-label="Fechar painel de personalização da agenda"
            className="p-1.5 rounded-lg text-[#64748B] hover:text-[#142D40] hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {backendMode && (
        <div className="p-3 rounded-lg border border-amber-300 bg-amber-50 text-xs text-amber-950 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" />
          <p>
            A persistência remota das preferências visuais da agenda ainda não está habilitada no
            modo <strong>backend_dev</strong> (operação desabilitada sem fallback silencioso para
            LocalStorage).
          </p>
        </div>
      )}

      {confirmDiscardOpen && (
        <div
          role="alertdialog"
          aria-label="Confirmar descarte de alterações não salvas"
          className="p-3 rounded-lg border border-amber-300 bg-amber-50 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">Existem alterações não salvas na personalização da agenda.</p>
              <p className="text-amber-900">
                Deseja descartar as alterações em rascunho e fechar este painel?
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setConfirmDiscardOpen(false)}
            >
              Continuar editando
            </Button>
            <Button
              type="button"
              variant="danger"
              size="sm"
              onClick={handleDiscardAndClose}
            >
              Descartar e fechar
            </Button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Column 1: Default View & Color Criterion */}
        <div className="space-y-3">
          <div>
            <label
              htmlFor="agenda-pref-default-view"
              className="block text-xs font-semibold text-[#142D40] mb-1"
            >
              Visualização inicial da agenda
            </label>
            <select
              id="agenda-pref-default-view"
              value={draftDefaultView}
              disabled={saving || backendMode}
              onChange={(e) => {
                setConfirmDiscardOpen(false);
                setDraftDefaultView(e.target.value as AgendaViewPreference);
              }}
              className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#24677D]/25 focus:border-[#24677D] disabled:bg-slate-100"
            >
              <option value="week">Semanal (padrão)</option>
              <option value="day">Diária</option>
              <option value="month">Mensal</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="agenda-pref-color-by"
              className="block text-xs font-semibold text-[#142D40] mb-1"
            >
              Codificação de cores dos cartões
            </label>
            <select
              id="agenda-pref-color-by"
              value={draftPreferences.colorBy}
              disabled={saving || backendMode}
              onChange={(e) => {
                setConfirmDiscardOpen(false);
                setDraftPreferences((prev) => ({
                  ...prev,
                  colorBy: e.target.value as AgendaColorMode,
                }));
              }}
              className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#24677D]/25 focus:border-[#24677D] disabled:bg-slate-100"
            >
              {Object.entries(AGENDA_COLOR_MODE_LABELS).map(([mode, label]) => (
                <option key={mode} value={mode}>
                  {label}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-[#64748B] mt-1">
              O indicador simbólico da situação permanece visível em todos os modos para não depender apenas de cor.
            </p>
          </div>
        </div>

        {/* Column 2: Visible Fields */}
        <div className="space-y-2">
          <div className="text-xs font-semibold text-[#142D40]">
            Campos visíveis nos cartões
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {fieldDefinitions.map((field) => {
              const checked = draftPreferences.visibleFields[field.key];
              return (
                <label
                  key={field.key}
                  className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-xs ${
                    field.essential
                      ? 'bg-[#F4F7FA] border-slate-200 text-[#142D40]'
                      : 'bg-white border-slate-200 text-[#172B3A] cursor-pointer hover:border-[#24677D]/50'
                  }`}
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={saving || backendMode || field.essential}
                      onChange={(e) => handleToggleDraftField(field.key, e.target.checked)}
                      className="rounded border-slate-300 text-[#142D40] focus:ring-[#24677D]"
                    />
                    <span className="truncate">{field.label}</span>
                  </span>
                  {field.essential && (
                    <span className="text-[10px] font-medium text-[#24677D] shrink-0">
                      Essencial
                    </span>
                  )}
                </label>
              );
            })}
          </div>
        </div>

        {/* Column 3: Configurable Palette Overrides */}
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#142D40]">
            <Palette className="w-3.5 h-3.5 text-[#24677D]" aria-hidden="true" />
            <span>Cores por {AGENDA_COLOR_MODE_LABELS[draftPreferences.colorBy].toLowerCase()}</span>
          </div>
          <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
            {colorItems.map((item) => {
              const activeKey = resolveEntityPaletteKey({
                colorBy: draftPreferences.colorBy,
                entityKey: item.key,
                orderedIds,
                colorOverrides: draftPreferences.colorOverrides,
              });
              return (
                <div
                  key={item.key}
                  className="flex items-center justify-between gap-2 px-2 py-1 rounded-md border border-slate-100 bg-[#F4F7FA]/60"
                >
                  <span className="text-[11px] text-[#172B3A] truncate" title={item.label}>
                    {item.label}
                  </span>
                  <div className="flex items-center gap-1 shrink-0" role="group" aria-label={`Cor de ${item.label}`}>
                    {AGENDA_PALETTE_KEYS.map((paletteKey) => {
                      const pal = AGENDA_PALETTE[paletteKey];
                      const selected = paletteKey === activeKey;
                      return (
                        <button
                          key={paletteKey}
                          type="button"
                          disabled={saving || backendMode}
                          title={`${item.label}: ${pal.label}`}
                          aria-label={`Definir cor ${pal.label} para ${item.label}`}
                          aria-pressed={selected}
                          onClick={() => handleChangeDraftColorOverride(item.key, paletteKey)}
                          className={`w-4 h-4 rounded-full cursor-pointer transition-transform ${pal.swatchClass} ${
                            selected
                              ? 'ring-2 ring-offset-1 ring-[#142D40] scale-110'
                              : 'opacity-55 hover:opacity-100'
                          }`}
                        />
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Live Appointment Card Preview */}
      <div className="pt-3 border-t border-slate-100 grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
        <div className="md:col-span-5 space-y-1.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#142D40]">
            <Eye className="w-3.5 h-3.5 text-[#24677D]" aria-hidden="true" />
            <span>Pré-visualização do cartão de agendamento</span>
          </div>
          <p className="text-[11px] text-[#64748B]">
            Exemplo imediato de como os cartões serão exibidos ao salvar esta personalização.
          </p>
        </div>
        <div className="md:col-span-7">
          <div
            aria-label="Pré-visualização do cartão de agendamento"
            className={`rounded-lg border border-l-4 px-3 py-2 text-xs transition-colors ${previewSample.palette.cardClass}`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 font-semibold">
                <Clock className="w-3 h-3 shrink-0" />
                <span>09:00 – 09:45</span>
              </span>
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold">
                <span aria-hidden="true">●</span>
                {draftPreferences.visibleFields.status && (
                  <span>{APPOINTMENT_STATUS_LABELS.confirmed}</span>
                )}
              </span>
            </div>
            <div className="font-semibold text-[13px] mt-1 truncate">
              Paciente Exemplo Demo
            </div>
            {draftPreferences.visibleFields.location && (
              <div className="inline-flex items-center gap-1 text-[11px] opacity-90 mt-0.5 truncate">
                <MapPin className="w-3 h-3 shrink-0" />
                <span className="truncate">{previewSample.locationName}</span>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 text-[11px] opacity-85">
              {draftPreferences.visibleFields.procedure && (
                <span>{APPOINTMENT_TYPE_LABELS.consulta} · Avaliação inicial</span>
              )}
              {draftPreferences.visibleFields.professional && (
                <span className="inline-flex items-center gap-1">
                  <User className="w-3 h-3 shrink-0" />
                  <span>{previewSample.professionalName}</span>
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Explicit Save / Cancel Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200">
        <span className="text-[11px] text-[#64748B]">
          {isDirty
            ? 'Clique em "Salvar personalização" para aplicar e gravar as alterações.'
            : 'Nenhuma alteração pendente.'}
        </span>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={saving}
            onClick={handleRequestClose}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={saving || backendMode || !isDirty}
            onClick={() => void handleSubmitSave()}
            icon={<Save className="w-3.5 h-3.5" />}
          >
            {saving ? 'Salvando...' : 'Salvar personalização'}
          </Button>
        </div>
      </div>
    </section>
  );
}
