import React, { useEffect, useState } from 'react';
import { Info, Save } from 'lucide-react';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { InputField } from '@/src/components/ui/FormFields';
import { useClinicData } from '@/src/hooks/useClinicData';
import { pricingService } from '@/src/services/pricingService';

export function PricingSettingsTab() {
  const { snapshot, refresh } = useClinicData();
  const { showToast } = useToast();

  const settings = snapshot?.pricingSettings;

  const [taxPct, setTaxPct] = useState('6');
  const [marginPct, setMarginPct] = useState('20');
  const [lossPct, setLossPct] = useState('5');
  const [occPct, setOccPct] = useState('75');
  const [lowMarginPct, setLowMarginPct] = useState('10');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setTaxPct(String(settings.defaultTaxRateBp / 100));
    setMarginPct(String(settings.defaultTargetMarginBp / 100));
    setLossPct(String(settings.defaultLossBp / 100));
    setOccPct(String(settings.defaultOccupancyBp / 100));
    setLowMarginPct(String(settings.lowMarginAlertThresholdBp / 100));
  }, [settings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const res = await pricingService.updatePricingSettings({
      defaultTaxRateBp: Math.round((Number(taxPct.replace(',', '.')) || 0) * 100),
      defaultTargetMarginBp: Math.round((Number(marginPct.replace(',', '.')) || 0) * 100),
      defaultLossBp: Math.round((Number(lossPct.replace(',', '.')) || 0) * 100),
      defaultOccupancyBp: Math.round((Number(occPct.replace(',', '.')) || 0) * 100),
      lowMarginAlertThresholdBp: Math.round((Number(lowMarginPct.replace(',', '.')) || 0) * 100),
    });
    setSaving(false);
    if (!res.ok) {
      showToast('error', res.error ?? 'Erro ao salvar configurações de precificação.');
      return;
    }
    await refresh();
    showToast('success', 'Parâmetros padrão de precificação salvos.');
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <form
        onSubmit={handleSave}
        className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
      >
        <div>
          <h2 className="text-sm font-semibold text-[#142D40]">
            Parâmetros gerenciais padrão de precificação
          </h2>
          <p className="text-xs text-[#64748B] mt-0.5">
            Utilizados como valores iniciais para novas estruturas, fichas e alertas do painel de
            rentabilidade.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <InputField
            id="pset-tax"
            label="Tributos proporcionais padrão (%)"
            type="number"
            step="0.1"
            value={taxPct}
            onChange={(e) => setTaxPct(e.target.value)}
            hint="Parâmetro gerencial fornecido pelo usuário (não é enquadramento fiscal)."
          />
          <InputField
            id="pset-margin"
            label="Margem-alvo padrão sobre a receita (%)"
            type="number"
            step="0.5"
            value={marginPct}
            onChange={(e) => setMarginPct(e.target.value)}
          />
          <InputField
            id="pset-loss"
            label="Perda estimada padrão de materiais (%)"
            type="number"
            step="0.5"
            value={lossPct}
            onChange={(e) => setLossPct(e.target.value)}
          />
          <InputField
            id="pset-occ"
            label="Taxa de ocupação padrão (%)"
            type="number"
            step="1"
            value={occPct}
            onChange={(e) => setOccPct(e.target.value)}
          />
          <InputField
            id="pset-low"
            label="Limiar de alerta de margem insuficiente (%)"
            type="number"
            step="0.5"
            value={lowMarginPct}
            onChange={(e) => setLowMarginPct(e.target.value)}
            hint="Procedimentos com margem de resultado inferior a este valor são sinalizados."
          />
        </div>

        <div className="flex justify-end pt-2 border-t border-slate-100">
          <Button type="submit" disabled={saving}>
            <Save className="w-4 h-4" />
            {saving ? 'Salvando...' : 'Salvar configurações'}
          </Button>
        </div>
      </form>

      <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-2 text-xs text-[#64748B]">
        <div className="flex items-center gap-2 font-semibold text-[#142D40]">
          <Info className="w-4 h-4 text-[#24677D]" />
          <span>Política de arredondamento, segurança e limitações demonstrativas</span>
        </div>
        <ul className="list-disc list-inside space-y-1">
          <li>
            Todos os valores monetários são armazenados em <strong>centavos inteiros</strong>;
            preços de cobertura e preços-alvo são arredondados para cima ao centavo (
            <code>ceil</code>) via aritmética exata de alta precisão (<code>BigInt</code>).
          </li>
          <li>
            Nenhuma simulação de precificação ou negociação cria receitas, despesas, baixas de
            estoque ou alterações automáticas no catálogo ou em orçamentos existentes.
          </li>
          <li>
            Este módulo não presta consultoria contábil, financeira ou tributária oficial e não
            calcula enquadramento fiscal real.
          </li>
          <li>
            Ambiente demonstrativo local (<code>localStorage</code>) sem homologação clínica,
            financeira ou regulatória.
          </li>
        </ul>
      </div>
    </div>
  );
}
