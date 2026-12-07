import React, { useMemo, useState } from 'react';
import { BarChart3, Download, FileSpreadsheet } from 'lucide-react';
import { buildBrandExportFilename } from '@/shared/brand';
import { Button } from '@/src/components/ui/Button';
import { formatCentsBRL as formatCentsToBrl } from '@/src/domain/financialMath';
import {
  buildInventoryReport,
  computeMonthlyConsumptionAnalysis,
  type InventoryReportId,
} from '@/src/domain/inventory/inventoryCountAndReportingRules';
import { getAllInventoryCategories } from '@/src/domain/inventory/labelsAndCatalog';
import { formatQtyPtBr } from '@/src/domain/inventory/quantityAndCostRules';
import { downloadCsvFile } from '@/src/lib/csvExport';
import { addDaysToIsoDate, getTodayIsoDate } from '@/src/lib/date';
import type { ClinicDataSnapshot } from '@/src/repositories/contracts';

interface Props {
  snapshot: ClinicDataSnapshot;
}

const REPORT_OPTIONS: Array<{ id: InventoryReportId; label: string }> = [
  { id: 'saldo_produto', label: '1. Saldo por produto' },
  { id: 'saldo_local', label: '2. Saldo por local' },
  { id: 'movimentacoes', label: '3. Movimentações' },
  { id: 'lotes_validades', label: '4. Lotes e validades' },
  { id: 'consumo_procedimento', label: '5. Consumo por procedimento' },
  { id: 'consumo_profissional', label: '6. Consumo por profissional' },
  { id: 'consumo_periodo', label: '7. Consumo por período' },
  { id: 'compras_fornecedor', label: '8. Compras por fornecedor' },
  { id: 'historico_precos', label: '9. Histórico de preços' },
  { id: 'perdas', label: '10. Perdas' },
  { id: 'ajustes_inventario', label: '11. Ajustes de inventário' },
  { id: 'materiais_implantaveis', label: '12. Materiais implantáveis' },
  { id: 'rastreabilidade_lote', label: '13. Rastreabilidade por lote' },
  { id: 'valor_gerencial', label: '14. Valor gerencial de estoque' },
  { id: 'abaixo_minimo', label: '15. Produtos abaixo do estoque mínimo' },
];

export function InventoryReportsTab({ snapshot }: Props) {
  const todayIso = getTodayIsoDate(snapshot.clinic.timezone);
  const [reportId, setReportId] = useState<InventoryReportId>('saldo_produto');
  const [startDate, setStartDate] = useState(addDaysToIsoDate(todayIso, -90));
  const [endDate, setEndDate] = useState(todayIso);
  const [category, setCategory] = useState('');
  const [productId, setProductId] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [locationId, setLocationId] = useState('');

  const categories = getAllInventoryCategories(snapshot.inventorySettings);
  const products = snapshot.inventoryProducts ?? [];
  const locations = snapshot.inventoryLocations ?? [];

  const report = useMemo(
    () =>
      buildInventoryReport({
        reportId,
        organizationId: snapshot.selectedOrganizationId,
        filters: {
          startDate: startDate || undefined,
          endDate: endDate || undefined,
          category: category || undefined,
          productId: productId || undefined,
          supplierId: supplierId || undefined,
          locationId: locationId || undefined,
        },
        products,
        variants: snapshot.inventoryProductVariants ?? [],
        locations,
        lots: snapshot.inventoryLots ?? [],
        movements: snapshot.inventoryMovements ?? [],
        reservations: snapshot.inventoryReservations ?? [],
        suppliers: snapshot.suppliers,
        supplierLinks: snapshot.productSupplierLinks ?? [],
        purchaseOrders: snapshot.purchaseOrders ?? [],
        purchaseReceipts: snapshot.purchaseReceipts ?? [],
        professionals: snapshot.professionals,
        surgicalCases: snapshot.surgicalCases ?? [],
        surgicalMaterials: snapshot.surgicalMaterialItems ?? [],
        settings: snapshot.inventorySettings,
        referenceIsoDate: todayIso,
        formatCents: formatCentsToBrl,
      }),
    [reportId, startDate, endDate, category, productId, supplierId, locationId, snapshot, products, locations, todayIso]
  );

  const analysis = useMemo(
    () =>
      computeMonthlyConsumptionAnalysis({
        organizationId: snapshot.selectedOrganizationId,
        products,
        movements: snapshot.inventoryMovements ?? [],
        reservations: snapshot.inventoryReservations ?? [],
        startDate: startDate || addDaysToIsoDate(todayIso, -90),
        endDate: endDate || todayIso,
      }),
    [snapshot, products, startDate, endDate, todayIso]
  );

  function handleExportCsv() {
    downloadCsvFile(
      buildBrandExportFilename(`estoque-${report.id}-${todayIso}`, 'csv'),
      report.headers,
      report.rows
    );
  }

  return (
    <div className="space-y-5">
      {/* Relatórios Filtráveis + CSV Seguro */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-[#24677D]" />
            <h3 className="text-sm font-semibold text-[#172B3A]">
              Relatórios operacionais e gerenciais (15 modelos)
            </h3>
          </div>
          <Button size="sm" onClick={handleExportCsv}>
            <Download className="w-3.5 h-3.5" />
            Exportar CSV seguro
          </Button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <select
            value={reportId}
            onChange={(e) => setReportId(e.target.value as InventoryReportId)}
            className="sm:col-span-2 px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white font-medium text-[#172B3A]"
          >
            {REPORT_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="px-3 py-2 text-xs border border-slate-200 rounded-lg"
          />
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="px-3 py-2 text-xs border border-slate-200 rounded-lg"
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
          >
            <option value="">Todas as categorias</option>
            {categories.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
          <select
            value={productId}
            onChange={(e) => setProductId(e.target.value)}
            className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
          >
            <option value="">Todos os produtos</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select
            value={supplierId}
            onChange={(e) => setSupplierId(e.target.value)}
            className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
          >
            <option value="">Todos os fornecedores</option>
            {snapshot.suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.tradeName ?? s.name}
              </option>
            ))}
          </select>
          <select
            value={locationId}
            onChange={(e) => setLocationId(e.target.value)}
            className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
          >
            <option value="">Todos os locais</option>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </div>

        <div className="overflow-x-auto border border-slate-200 rounded-lg">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-[#64748B] border-b border-slate-200">
              <tr>
                {report.headers.map((h) => (
                  <th key={h} className="text-left px-3 py-2 font-medium whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {report.rows.map((row, idx) => (
                <tr key={idx} className="hover:bg-slate-50">
                  {row.map((cell, cIdx) => (
                    <td key={cIdx} className="px-3 py-2 text-[#172B3A]">
                      {typeof cell === 'number' ? formatQtyPtBr(cell) : cell}
                    </td>
                  ))}
                </tr>
              ))}
              {report.rows.length === 0 && (
                <tr>
                  <td colSpan={report.headers.length} className="px-3 py-6 text-center text-[#64748B]">
                    Nenhum registro encontrado para os filtros selecionados.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Análise de Consumo Mensal (Descritiva — Sem IA) */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs space-y-3">
        <div className="flex items-center gap-2">
          <BarChart3 className="w-4 h-4 text-[#24677D]" />
          <h3 className="text-sm font-semibold text-[#172B3A]">
            Análise descritiva de consumo mensal, cobertura e giro
          </h3>
        </div>
        <p className="text-xs text-[#64748B] bg-slate-50 p-2.5 rounded-lg border border-slate-200">
          {analysis.hypothesesNote}
        </p>

        <div className="overflow-x-auto border border-slate-200 rounded-lg">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-[#64748B] border-b border-slate-200">
              <tr>
                <th className="text-left px-3 py-2 font-medium">Produto</th>
                <th className="text-right px-3 py-2 font-medium">Consumido período</th>
                <th className="text-right px-3 py-2 font-medium">Média mensal</th>
                <th className="text-right px-3 py-2 font-medium">Saldo próprio disp.</th>
                <th className="text-right px-3 py-2 font-medium">Cobertura est. (meses)</th>
                <th className="text-right px-3 py-2 font-medium">Reposições</th>
                <th className="text-right px-3 py-2 font-medium">Valor econômico</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {analysis.topByEconomicValue.map((r) => (
                <tr key={r.productId}>
                  <td className="px-3 py-2 font-medium text-[#172B3A]">
                    {r.productName}{' '}
                    <span className="text-[#64748B] font-normal">({r.internalCode})</span>
                  </td>
                  <td className="px-3 py-2 text-right">
                    {formatQtyPtBr(r.totalConsumedQty)} {r.unit}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {formatQtyPtBr(r.averageMonthlyConsumptionQty)} {r.unit}/mês
                  </td>
                  <td className="px-3 py-2 text-right">
                    {formatQtyPtBr(r.currentAvailableOwnQty)} {r.unit}
                  </td>
                  <td className="px-3 py-2 text-right font-medium text-[#24677D]">
                    {r.estimatedCoverageMonths !== null ? `${r.estimatedCoverageMonths} m` : 'N/A'}
                  </td>
                  <td className="px-3 py-2 text-right">{r.replenishmentEntriesCount}</td>
                  <td className="px-3 py-2 text-right font-semibold text-[#172B3A]">
                    {formatCentsToBrl(r.totalConsumedCostCents)}
                  </td>
                </tr>
              ))}
              {analysis.topByEconomicValue.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-3 py-6 text-center text-[#64748B]">
                    Ainda não há dados de consumo no período selecionado para calcular médias.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
