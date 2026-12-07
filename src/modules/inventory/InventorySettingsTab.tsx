import React, { useState } from 'react';
import { MapPin, Plus, Save, Sliders } from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { INVENTORY_LOCATION_TYPE_LABELS } from '@/src/domain/inventory/labelsAndCatalog';
import type { ClinicDataSnapshot } from '@/src/repositories/contracts';
import { inventoryService } from '@/src/services/inventoryService';
import type { InventoryLocationType } from '@/src/types/inventory';

interface Props {
  snapshot: ClinicDataSnapshot;
  onRefresh: () => Promise<void>;
  onFeedback: (msg: { type: 'success' | 'error'; text: string }) => void;
}

export function InventorySettingsTab({ snapshot, onRefresh, onFeedback }: Props) {
  const settings = snapshot.inventorySettings;
  const locations = snapshot.inventoryLocations ?? [];

  const [criticalDays, setCriticalDays] = useState(String(settings?.expiryAlertDays.criticalDays ?? 30));
  const [warningDays, setWarningDays] = useState(String(settings?.expiryAlertDays.warningDays ?? 60));
  const [noticeDays, setNoticeDays] = useState(String(settings?.expiryAlertDays.noticeDays ?? 90));

  const [customCatLabel, setCustomCatLabel] = useState('');
  const [customUnitLabel, setCustomUnitLabel] = useState('');

  // New location
  const [locName, setLocName] = useState('');
  const [locType, setLocType] = useState<InventoryLocationType>('consultorio');
  const [locDetail, setLocDetail] = useState('');
  const [locProfId, setLocProfId] = useState('');

  async function handleSaveAlerts(e: React.FormEvent) {
    e.preventDefault();
    const res = await inventoryService.updateInventorySettings({
      expiryAlertDays: {
        criticalDays: Number(criticalDays),
        warningDays: Number(warningDays),
        noticeDays: Number(noticeDays),
      },
    });
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao salvar alertas.' });
      return;
    }
    await onRefresh();
    onFeedback({ type: 'success', text: 'Intervalos de alerta de validade salvos.' });
  }

  async function handleAddCustomCategory() {
    if (!customCatLabel.trim()) return;
    const key = customCatLabel
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '_');
    const existing = settings?.customCategories ?? [];
    const res = await inventoryService.updateInventorySettings({
      customCategories: [...existing, { key, label: customCatLabel.trim() }],
    });
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao adicionar categoria.' });
      return;
    }
    setCustomCatLabel('');
    await onRefresh();
    onFeedback({ type: 'success', text: 'Categoria personalizada adicionada.' });
  }

  async function handleAddCustomUnit() {
    if (!customUnitLabel.trim()) return;
    const key = customUnitLabel.trim().toLowerCase().replace(/\s+/g, '_');
    const existing = settings?.customUnits ?? [];
    const res = await inventoryService.updateInventorySettings({
      customUnits: [...existing, { key, label: customUnitLabel.trim() }],
    });
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao adicionar unidade.' });
      return;
    }
    setCustomUnitLabel('');
    await onRefresh();
    onFeedback({ type: 'success', text: 'Unidade personalizada adicionada.' });
  }

  async function handleAddLocation(e: React.FormEvent) {
    e.preventDefault();
    const res = await inventoryService.createOrUpdateLocation({
      name: locName,
      type: locType,
      addressOrDetail: locDetail || undefined,
      responsibleProfessionalId: locProfId || undefined,
    });
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao cadastrar local.' });
      return;
    }
    setLocName('');
    setLocDetail('');
    await onRefresh();
    onFeedback({ type: 'success', text: 'Local de armazenamento cadastrado.' });
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {/* Locais de Armazenamento */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs space-y-4">
        <div className="flex items-center gap-2">
          <MapPin className="w-4 h-4 text-[#24677D]" />
          <div>
            <h3 className="text-sm font-semibold text-[#172B3A]">
              Locais de armazenamento ({locations.length})
            </h3>
            <p className="text-xs text-[#64748B]">
              Diferencia local físico de armazenamento, clínica/estabelecimento e profissional.
            </p>
          </div>
        </div>

        <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
          {locations.map((l) => (
            <div key={l.id} className="px-3 py-2.5 text-xs">
              <div className="font-medium text-[#172B3A]">{l.name}</div>
              <div className="text-[#64748B]">
                {INVENTORY_LOCATION_TYPE_LABELS[l.type]}
                {l.addressOrDetail ? ` · ${l.addressOrDetail}` : ''}
              </div>
            </div>
          ))}
        </div>

        <form onSubmit={(e) => void handleAddLocation(e)} className="space-y-2.5 pt-2 border-t border-slate-100">
          <div className="text-xs font-semibold text-[#172B3A]">Cadastrar novo local</div>
          <input
            required
            value={locName}
            onChange={(e) => setLocName(e.target.value)}
            placeholder="Ex.: Consultório 02 / Maleta Cirúrgica 02"
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
          />
          <div className="grid grid-cols-2 gap-2">
            <select
              value={locType}
              onChange={(e) => setLocType(e.target.value as InventoryLocationType)}
              className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
            >
              {Object.entries(INVENTORY_LOCATION_TYPE_LABELS).map(([k, lbl]) => (
                <option key={k} value={k}>
                  {lbl}
                </option>
              ))}
            </select>
            <select
              value={locProfId}
              onChange={(e) => setLocProfId(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
            >
              <option value="">Sem profissional específico</option>
              {snapshot.professionals.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <input
            value={locDetail}
            onChange={(e) => setLocDetail(e.target.value)}
            placeholder="Detalhe / endereço fictício (opcional)"
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
          />
          <Button type="submit" size="sm">
            <Plus className="w-3.5 h-3.5" />
            Adicionar local
          </Button>
        </form>
      </div>

      {/* Parâmetros de Validade, Categorias/Unidades e Metodologia */}
      <div className="space-y-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs space-y-3">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-[#24677D]" />
            <h3 className="text-sm font-semibold text-[#172B3A]">
              Intervalos configuráveis de alertas de validade (dias)
            </h3>
          </div>
          <form onSubmit={(e) => void handleSaveAlerts(e)} className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-[#64748B] mb-1">Crítico (≤ dias)</label>
              <input
                type="number"
                value={criticalDays}
                onChange={(e) => setCriticalDays(e.target.value)}
                className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs text-[#64748B] mb-1">Alerta (≤ dias)</label>
              <input
                type="number"
                value={warningDays}
                onChange={(e) => setWarningDays(e.target.value)}
                className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs text-[#64748B] mb-1">Aviso (≤ dias)</label>
              <input
                type="number"
                value={noticeDays}
                onChange={(e) => setNoticeDays(e.target.value)}
                className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div className="col-span-3 flex justify-end">
              <Button type="submit" size="sm">
                <Save className="w-3.5 h-3.5" />
                Salvar alertas
              </Button>
            </div>
          </form>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs space-y-3">
          <h3 className="text-sm font-semibold text-[#172B3A]">
            Categorias e unidades personalizadas
          </h3>
          <div className="flex gap-2">
            <input
              value={customCatLabel}
              onChange={(e) => setCustomCatLabel(e.target.value)}
              placeholder="Nova categoria personalizada..."
              className="flex-1 px-3 py-1.5 text-sm border border-slate-200 rounded-lg"
            />
            <Button size="sm" variant="secondary" onClick={() => void handleAddCustomCategory()}>
              Adicionar
            </Button>
          </div>
          <div className="flex gap-2">
            <input
              value={customUnitLabel}
              onChange={(e) => setCustomUnitLabel(e.target.value)}
              placeholder="Nova unidade personalizada (ex.: seringa)..."
              className="flex-1 px-3 py-1.5 text-sm border border-slate-200 rounded-lg"
            />
            <Button size="sm" variant="secondary" onClick={() => void handleAddCustomUnit()}>
              Adicionar
            </Button>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-[#64748B] space-y-1.5">
          <div className="font-semibold text-[#172B3A]">Metodologia e limitações demonstrativas</div>
          <p>
            • <strong>Custeio gerencial:</strong> Custo médio ponderado móvel para itens fungíveis e
            custo específico para dispositivos individualmente rastreáveis. Não constitui avaliação
            contábil oficial.
          </p>
          <p>
            • <strong>FEFO vs. Custeio:</strong> FEFO (First Expired, First Out) é utilizado apenas
            como sugestão física de organização de lotes, de forma independente da metodologia
            econômica de custo.
          </p>
          <p>
            • <strong>Persistência demonstrativa:</strong> Dados fictícios em LocalStorage sem
            integração fiscal, emissão de NF-e, envio real de pedidos a fornecedores ou garantia
            regulatória/sanitária de produção.
          </p>
        </div>
      </div>
    </div>
  );
}
