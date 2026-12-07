import type {
  InventoryBuiltInCategory,
  InventoryBuiltInUnit,
  InventoryCountStatus,
  InventoryLocationType,
  InventoryLossReason,
  InventoryLotStatus,
  InventoryModuleSettings,
  InventoryMovementType,
  InventorySerialStatus,
  MaterialOwnershipType,
  PurchaseOrderStatus,
  PurchasePriority,
  PurchaseRequisitionStatus,
} from '@/src/types/inventory';

export const BUILT_IN_INVENTORY_CATEGORIES: Array<{
  key: InventoryBuiltInCategory;
  label: string;
}> = [
  { key: 'implantes_dentarios', label: 'Implantes dentários' },
  { key: 'componentes_proteticos', label: 'Componentes protéticos' },
  { key: 'biomateriais', label: 'Biomateriais' },
  { key: 'membranas', label: 'Membranas' },
  { key: 'materiais_osteossintese', label: 'Materiais de osteossíntese' },
  { key: 'materiais_odontologicos', label: 'Materiais odontológicos' },
  { key: 'materiais_cirurgicos', label: 'Materiais cirúrgicos' },
  { key: 'materiais_medicos', label: 'Materiais médicos' },
  { key: 'medicamentos', label: 'Medicamentos' },
  { key: 'anestesicos', label: 'Anestésicos' },
  { key: 'materiais_descartaveis', label: 'Materiais descartáveis' },
  { key: 'epi', label: 'Equipamentos de proteção individual' },
  { key: 'instrumentais', label: 'Instrumentais' },
  { key: 'produtos_limpeza', label: 'Produtos de limpeza' },
  { key: 'materiais_administrativos', label: 'Materiais administrativos' },
  { key: 'outros', label: 'Outros' },
];

export const BUILT_IN_INVENTORY_UNITS: Array<{
  key: InventoryBuiltInUnit;
  label: string;
  shortLabel: string;
}> = [
  { key: 'unidade', label: 'Unidade', shortLabel: 'un' },
  { key: 'caixa', label: 'Caixa', shortLabel: 'cx' },
  { key: 'pacote', label: 'Pacote', shortLabel: 'pct' },
  { key: 'frasco', label: 'Frasco', shortLabel: 'fr' },
  { key: 'ampola', label: 'Ampola', shortLabel: 'amp' },
  { key: 'par', label: 'Par', shortLabel: 'par' },
  { key: 'quilograma', label: 'Quilograma', shortLabel: 'kg' },
  { key: 'grama', label: 'Grama', shortLabel: 'g' },
  { key: 'miligrama', label: 'Miligrama', shortLabel: 'mg' },
  { key: 'litro', label: 'Litro', shortLabel: 'L' },
  { key: 'mililitro', label: 'Mililitro', shortLabel: 'mL' },
  { key: 'metro', label: 'Metro', shortLabel: 'm' },
  { key: 'centimetro', label: 'Centímetro', shortLabel: 'cm' },
];

export const INVENTORY_LOCATION_TYPE_LABELS: Record<InventoryLocationType, string> = {
  estoque_central: 'Estoque central',
  consultorio: 'Consultório',
  sala_cirurgica: 'Sala cirúrgica',
  clinica_parceira: 'Clínica parceira',
  almoxarifado: 'Almoxarifado',
  estoque_pessoal_profissional: 'Estoque pessoal do profissional',
  maleta_cirurgica: 'Maleta cirúrgica',
  estoque_movel: 'Estoque móvel',
  hospital: 'Hospital',
  outro: 'Outro',
};

export const MATERIAL_OWNERSHIP_LABELS: Record<MaterialOwnershipType, string> = {
  proprio_profissional: 'Próprio do profissional',
  clinica: 'Pertencente à clínica',
  consignado: 'Consignado',
  hospital: 'Fornecido pelo hospital',
  terceiros: 'Pertencente a terceiros',
};

export const INVENTORY_MOVEMENT_TYPE_LABELS: Record<InventoryMovementType, string> = {
  entrada_compra: 'Entrada por compra',
  entrada_inicial: 'Entrada inicial',
  entrada_devolucao: 'Entrada por devolução',
  saida_consumo: 'Saída por consumo',
  saida_perda: 'Saída por perda',
  saida_vencimento: 'Saída por vencimento',
  devolucao_fornecedor: 'Devolução ao fornecedor',
  transferencia_saida: 'Transferência (saída)',
  transferencia_entrada: 'Transferência (entrada)',
  ajuste_positivo: 'Ajuste positivo de inventário',
  ajuste_negativo: 'Ajuste negativo de inventário',
  estorno: 'Estorno compensatório',
};

export const INVENTORY_LOSS_REASON_LABELS: Record<InventoryLossReason, string> = {
  vencimento: 'Vencimento',
  avaria: 'Avaria',
  contaminacao: 'Contaminação',
  extravio: 'Extravio',
  divergencia_inventario: 'Divergência de inventário',
  descarte: 'Descarte',
  outro: 'Outro motivo',
};

export const INVENTORY_LOT_STATUS_LABELS: Record<InventoryLotStatus, string> = {
  disponivel: 'Disponível',
  quarentena: 'Em quarentena',
  interditado: 'Interditado',
  em_recolhimento: 'Em recolhimento',
  esgotado: 'Esgotado',
};

export const INVENTORY_SERIAL_STATUS_LABELS: Record<InventorySerialStatus, string> = {
  disponivel: 'Disponível',
  reservado: 'Reservado',
  consumido: 'Consumido',
  quarentena: 'Em quarentena',
  interditado: 'Interditado',
  em_recolhimento: 'Em recolhimento',
  descartado: 'Descartado',
};

export const PURCHASE_REQUISITION_STATUS_LABELS: Record<PurchaseRequisitionStatus, string> = {
  rascunho: 'Rascunho',
  solicitada: 'Solicitada',
  aprovada: 'Aprovada',
  em_cotacao: 'Em cotação',
  convertida_pedido: 'Convertida em pedido',
  cancelada: 'Cancelada',
};

export const PURCHASE_PRIORITY_LABELS: Record<PurchasePriority, string> = {
  baixa: 'Baixa',
  media: 'Média',
  alta: 'Alta',
  urgente: 'Urgente',
};

export const PURCHASE_ORDER_STATUS_LABELS: Record<PurchaseOrderStatus, string> = {
  rascunho: 'Rascunho',
  confirmado: 'Confirmado',
  aguardando_entrega: 'Aguardando entrega',
  parcialmente_recebido: 'Parcialmente recebido',
  recebido: 'Recebido',
  cancelado: 'Cancelado',
};

export const INVENTORY_COUNT_STATUS_LABELS: Record<InventoryCountStatus, string> = {
  em_preparacao: 'Em preparação',
  em_contagem: 'Em contagem',
  em_revisao: 'Em revisão',
  concluido: 'Concluído',
  cancelado: 'Cancelado',
};

export function getAllInventoryCategories(
  settings?: InventoryModuleSettings
): Array<{ key: string; label: string; isCustom: boolean }> {
  const base = BUILT_IN_INVENTORY_CATEGORIES.map((c) => ({ ...c, isCustom: false }));
  const custom = (settings?.customCategories ?? []).map((c) => ({ ...c, isCustom: true }));
  return [...base, ...custom];
}

export function getAllInventoryUnits(
  settings?: InventoryModuleSettings
): Array<{ key: string; label: string; shortLabel: string; isCustom: boolean }> {
  const base = BUILT_IN_INVENTORY_UNITS.map((u) => ({ ...u, isCustom: false }));
  const custom = (settings?.customUnits ?? []).map((u) => ({
    key: u.key,
    label: u.label,
    shortLabel: u.key,
    isCustom: true,
  }));
  return [...base, ...custom];
}

export function getInventoryCategoryLabel(
  category: string,
  settings?: InventoryModuleSettings
): string {
  const found = getAllInventoryCategories(settings).find((c) => c.key === category);
  return found ? found.label : category;
}

export function getInventoryUnitLabel(unit: string, settings?: InventoryModuleSettings): string {
  const found = getAllInventoryUnits(settings).find((u) => u.key === unit);
  return found ? found.label : unit;
}

export function getInventoryUnitShortLabel(
  unit: string,
  settings?: InventoryModuleSettings
): string {
  const found = getAllInventoryUnits(settings).find((u) => u.key === unit);
  return found ? found.shortLabel : unit;
}
