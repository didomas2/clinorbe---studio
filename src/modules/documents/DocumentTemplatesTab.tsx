import React, { useMemo, useState } from 'react';
import {
  Copy,
  FilePlus2,
  GitBranch,
  Pencil,
  Power,
  Search,
} from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { InputField, SelectField } from '@/src/components/ui/FormFields';
import { Modal } from '@/src/components/ui/Modal';
import { formatDateTimePtBr } from '@/src/lib/date';
import { documentCenterService } from '@/src/services/documentCenterService';
import {
  DOCUMENT_CATEGORY_LABELS,
  DOCUMENT_SUBTYPE_LABELS,
  type DocumentCategory,
  type DocumentSubtype,
  type DocumentTemplate,
  type Professional,
} from '@/src/types/models';
import { RichDocumentEditor } from './RichDocumentEditor';

interface DocumentTemplatesTabProps {
  templates: readonly DocumentTemplate[];
  professionals: readonly Professional[];
  organizationName: string;
  timezone: string;
  canManageTemplates: boolean;
  onRefresh: () => Promise<void>;
  onFeedback: (text: string, isError?: boolean) => void;
}

const SUBTYPES_BY_CATEGORY: Record<DocumentCategory, DocumentSubtype[]> = {
  clinical_document: [
    'atestado_odontologico',
    'atestado_medico',
    'declaracao_comparecimento',
    'relatorio_clinico',
    'relatorio_cirurgico',
    'encaminhamento',
    'solicitacao_exames',
    'prescricao',
    'orientacoes_pre_operatorias',
    'orientacoes_pos_operatorias',
    'resumo_clinico',
    'documento_personalizado',
  ],
  service_agreement: [
    'contrato_servicos_medicos',
    'contrato_tratamento_odontologico',
    'contrato_implantodontia',
    'contrato_ortodontia',
    'contrato_cirurgia',
    'contrato_multidisciplinar',
    'aditivo_contratual',
    'termo_renegociacao',
    'termo_distrato',
  ],
  informed_consent: [
    'consentimento_odontologico',
    'consentimento_implante',
    'consentimento_enxerto_osseo',
    'consentimento_extracao',
    'consentimento_terceiro_molar',
    'consentimento_bucomaxilofacial',
    'consentimento_dtm',
    'consentimento_medico',
    'consentimento_pediatrico',
    'consentimento_personalizado',
  ],
  image_use_authorization: ['autorizacao_uso_imagem'],
  administrative_authorization: ['autorizacao_administrativa'],
  communication_preference: ['preferencia_comunicacao'],
  data_processing_authorization: ['autorizacao_tratamento_dados'],
};

export function DocumentTemplatesTab({
  templates,
  professionals,
  organizationName,
  timezone,
  canManageTemplates,
  onRefresh,
  onFeedback,
}: DocumentTemplatesTabProps) {
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | DocumentCategory>('all');
  const [specialtyFilter, setSpecialtyFilter] = useState<string>('all');
  const [professionalFilter, setProfessionalFilter] = useState<string>('all');
  const [showInactive, setShowInactive] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<'create' | 'edit' | 'version'>('create');
  const [editingTemplate, setEditingTemplate] = useState<DocumentTemplate | null>(null);
  const [saving, setSaving] = useState(false);

  // Form fields
  const [name, setName] = useState('');
  const [category, setCategory] = useState<DocumentCategory>('clinical_document');
  const [subtype, setSubtype] = useState<DocumentSubtype>('relatorio_clinico');
  const [specialty, setSpecialty] = useState('Odontologia');
  const [professionalId, setProfessionalId] = useState('');
  const [description, setDescription] = useState('');
  const [headerHtml, setHeaderHtml] = useState(
    '<p data-align="center"><strong>{{clinica.nome}}</strong> — {{organizacao.nome}}</p><hr />'
  );
  const [bodyHtml, setBodyHtml] = useState(
    '<h1>Novo Modelo Demonstrativo</h1><p>Paciente: {{paciente.nome}} | Data: {{data.hoje}}</p>'
  );
  const [footerHtml, setFooterHtml] = useState(
    '<hr /><p data-align="center"><em>Documento demonstrativo sem validade jurídica ou clínica homologada.</em></p>'
  );
  const [showLogo, setShowLogo] = useState(true);
  const [logoLabel, setLogoLabel] = useState(organizationName);

  const specialties = useMemo(() => {
    const set = new Set<string>(['Odontologia', 'Implantodontia', 'Cirurgia Bucomaxilofacial', 'Pediatria', 'Clínica Geral']);
    for (const prof of professionals) {
      if (prof.specialty) set.add(prof.specialty);
    }
    for (const tpl of templates) {
      if (tpl.specialty) set.add(tpl.specialty);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [professionals, templates]);

  const professionalNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const prof of professionals) {
      map.set(prof.id, prof.name);
    }
    return map;
  }, [professionals]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return templates
      .filter((t) => {
        if (!showInactive && !t.active) return false;
        if (categoryFilter !== 'all' && t.category !== categoryFilter) return false;
        if (specialtyFilter !== 'all' && (t.specialty ?? '') !== specialtyFilter) return false;
        if (professionalFilter !== 'all') {
          if (professionalFilter === 'shared') {
            if (t.professionalId) return false;
          } else if (t.professionalId && t.professionalId !== professionalFilter) {
            return false;
          }
        }
        if (!q) return true;
        return (
          t.name.toLowerCase().includes(q) ||
          (t.description ?? '').toLowerCase().includes(q) ||
          (t.specialty ?? '').toLowerCase().includes(q) ||
          (DOCUMENT_SUBTYPE_LABELS[t.subtype] ?? '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [templates, showInactive, categoryFilter, specialtyFilter, professionalFilter, query]);

  const openCreateModal = () => {
    setModalMode('create');
    setEditingTemplate(null);
    setName('');
    setCategory('clinical_document');
    setSubtype('relatorio_clinico');
    setSpecialty(specialties[0] ?? 'Odontologia');
    setProfessionalId('');
    setDescription('');
    setHeaderHtml('<p data-align="center"><strong>{{clinica.nome}}</strong> — {{organizacao.nome}}</p><hr />');
    setBodyHtml('<h1>Documento Personalizado (Demo)</h1><p>Paciente: {{paciente.nome}} | Profissional: {{profissional.nome}} | Data: {{data.hoje}}</p>');
    setFooterHtml('<hr /><p data-align="center"><em>Documento demonstrativo sem validade jurídica ou clínica homologada.</em></p>');
    setShowLogo(true);
    setLogoLabel(organizationName);
    setModalOpen(true);
  };

  const openEditOrVersionModal = (tpl: DocumentTemplate, mode: 'edit' | 'version') => {
    setModalMode(mode);
    setEditingTemplate(tpl);
    setName(tpl.name);
    setCategory(tpl.category);
    setSubtype(tpl.subtype);
    setSpecialty(tpl.specialty ?? '');
    setProfessionalId(tpl.professionalId ?? '');
    setDescription(tpl.description ?? '');
    setHeaderHtml(tpl.headerHtml);
    setBodyHtml(tpl.bodyHtml);
    setFooterHtml(tpl.footerHtml);
    setShowLogo(tpl.showOrganizationLogo);
    setLogoLabel(tpl.logoLabel ?? organizationName);
    setModalOpen(true);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      let res;
      if (modalMode === 'create') {
        res = await documentCenterService.createTemplate({
          name,
          category,
          subtype,
          specialty: specialty || undefined,
          professionalId: professionalId || undefined,
          description: description || undefined,
          headerHtml,
          bodyHtml,
          footerHtml,
          showOrganizationLogo: showLogo,
          logoLabel,
        });
      } else if (modalMode === 'edit' && editingTemplate) {
        res = await documentCenterService.updateTemplate(editingTemplate.id, {
          name,
          specialty: specialty || undefined,
          professionalId: professionalId || undefined,
          description: description || undefined,
          headerHtml,
          bodyHtml,
          footerHtml,
          showOrganizationLogo: showLogo,
          logoLabel,
        });
      } else if (modalMode === 'version' && editingTemplate) {
        res = await documentCenterService.createNewTemplateVersion(editingTemplate.id, {
          name,
          specialty: specialty || undefined,
          professionalId: professionalId || undefined,
          description: description || undefined,
          headerHtml,
          bodyHtml,
          footerHtml,
          showOrganizationLogo: showLogo,
          logoLabel,
        });
      }

      if (!res?.ok) {
        onFeedback(res?.error ?? 'Não foi possível salvar o modelo.', true);
        return;
      }
      await onRefresh();
      setModalOpen(false);
      onFeedback(
        modalMode === 'version'
          ? `Nova versão v${res.data?.versionNumber} criada preservando o histórico de documentos já finalizados.`
          : modalMode === 'edit'
            ? 'Modelo atualizado (documentos finalizados preservam seu conteúdo original).'
            : 'Novo modelo de documento criado com sucesso.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDuplicate = async (tpl: DocumentTemplate) => {
    const res = await documentCenterService.duplicateTemplate(tpl.id);
    if (!res.ok) {
      onFeedback(res.error ?? 'Erro ao duplicar modelo.', true);
      return;
    }
    await onRefresh();
    onFeedback(`Modelo "${tpl.name}" duplicado como nova família independente.`);
  };

  const handleToggleActive = async (tpl: DocumentTemplate) => {
    const res = await documentCenterService.toggleTemplateActive(tpl.id, !tpl.active);
    if (!res.ok) {
      onFeedback(res.error ?? 'Erro ao alterar situação do modelo.', true);
      return;
    }
    await onRefresh();
    onFeedback(
      tpl.active
        ? `Modelo "${tpl.name}" desativado para novos documentos (documentos existentes preservados).`
        : `Modelo "${tpl.name}" reativado.`
    );
  };

  return (
    <div className="space-y-4">
      <div className="p-4 border-b border-slate-200 bg-[#F4F7FA]/60 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative min-w-[220px] flex-1 max-w-sm">
            <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar modelo por nome ou especialidade..."
              className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-xs text-[#172B3A]"
            />
          </div>

          <select
            aria-label="Filtrar modelos por categoria"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'all' | DocumentCategory)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-[#172B3A]"
          >
            <option value="all">Todas as categorias</option>
            {(Object.entries(DOCUMENT_CATEGORY_LABELS) as Array<[DocumentCategory, string]>).map(
              ([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              )
            )}
          </select>

          <select
            aria-label="Filtrar modelos por especialidade"
            value={specialtyFilter}
            onChange={(e) => setSpecialtyFilter(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-[#172B3A]"
          >
            <option value="all">Todas as especialidades</option>
            {specialties.map((sp) => (
              <option key={sp} value={sp}>
                {sp}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar modelos por profissional"
            value={professionalFilter}
            onChange={(e) => setProfessionalFilter(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-[#172B3A]"
          >
            <option value="all">Todos os profissionais</option>
            <option value="shared">Somente modelos compartilhados</option>
            {professionals.map((prof) => (
              <option key={prof.id} value={prof.id}>
                {prof.name}
              </option>
            ))}
          </select>

          <label className="inline-flex items-center gap-1.5 text-xs text-[#64748B] cursor-pointer">
            <input
              type="checkbox"
              checked={showInactive}
              onChange={(e) => setShowInactive(e.target.checked)}
              className="rounded border-slate-300"
            />
            Exibir inativos
          </label>
        </div>

        {canManageTemplates && (
          <Button
            variant="primary"
            size="sm"
            onClick={openCreateModal}
            icon={<FilePlus2 className="w-4 h-4" />}
          >
            Novo modelo
          </Button>
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="p-6">
          <EmptyState
            icon={<FilePlus2 className="w-6 h-6" />}
            title="Nenhum modelo encontrado"
            description="Ajuste os filtros ou crie um novo modelo personalizado para sua organização ou especialidade."
          />
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-[#F4F7FA]/40 text-[11px] font-semibold text-[#64748B]">
                <th className="py-2.5 px-4">Modelo</th>
                <th className="py-2.5 px-4">Categoria / Subtipo</th>
                <th className="py-2.5 px-4">Especialidade</th>
                <th className="py-2.5 px-4">Versão / Situação</th>
                <th className="py-2.5 px-4 text-right">Atualizado em</th>
                {canManageTemplates && <th className="py-2.5 px-4 text-right">Ações</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {filtered.map((tpl) => (
                <tr key={tpl.id} className="hover:bg-[#F4F7FA]/70 transition-colors">
                  <td className="py-3 px-4 max-w-[320px]">
                    <div className="font-semibold text-[#142D40]">{tpl.name}</div>
                    {tpl.description && (
                      <div className="text-[11px] text-[#64748B] line-clamp-2 mt-0.5">
                        {tpl.description}
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-4">
                    <div className="font-medium text-[#172B3A]">
                      {DOCUMENT_CATEGORY_LABELS[tpl.category]}
                    </div>
                    <div className="text-[11px] text-[#64748B]">
                      {DOCUMENT_SUBTYPE_LABELS[tpl.subtype]}
                    </div>
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap text-[#172B3A]">
                    <div>{tpl.specialty || 'Geral'}</div>
                    <div className="text-[11px] text-[#64748B]">
                      {tpl.professionalId
                        ? `Exclusivo: ${professionalNameMap.get(tpl.professionalId) ?? 'Profissional'}`
                        : 'Toda a unidade'}
                    </div>
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <span className="font-mono tabular-nums font-semibold text-[#142D40]">
                      v{tpl.versionNumber}
                    </span>
                    <span
                      className={`ml-2 font-medium ${
                        tpl.active ? 'text-emerald-700' : 'text-[#64748B]'
                      }`}
                    >
                      {tpl.active ? 'Ativo' : 'Desativado'}
                    </span>
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap text-right font-mono tabular-nums text-[#64748B]">
                    {formatDateTimePtBr(tpl.updatedAt, timezone)}
                  </td>
                  {canManageTemplates && (
                    <td className="py-3 px-4 whitespace-nowrap text-right">
                      <div className="inline-flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => openEditOrVersionModal(tpl, 'edit')}
                          title="Editar modelo"
                          className="p-1.5 rounded text-[#64748B] hover:text-[#142D40] hover:bg-slate-100 cursor-pointer"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditOrVersionModal(tpl, 'version')}
                          title="Criar nova versão (v+1)"
                          className="p-1.5 rounded text-[#24677D] hover:text-[#142D40] hover:bg-slate-100 cursor-pointer"
                        >
                          <GitBranch className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDuplicate(tpl)}
                          title="Duplicar modelo"
                          className="p-1.5 rounded text-[#64748B] hover:text-[#142D40] hover:bg-slate-100 cursor-pointer"
                        >
                          <Copy className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleActive(tpl)}
                          title={tpl.active ? 'Desativar modelo' : 'Reativar modelo'}
                          className={`p-1.5 rounded cursor-pointer ${
                            tpl.active
                              ? 'text-amber-700 hover:bg-amber-50'
                              : 'text-emerald-700 hover:bg-emerald-50'
                          }`}
                        >
                          <Power className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Create / Edit / New Version Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        size="xl"
        title={
          modalMode === 'create'
            ? 'Novo modelo de documento'
            : modalMode === 'version'
              ? `Nova versão do modelo (v${(editingTemplate?.versionNumber ?? 1) + 1})`
              : 'Editar modelo de documento'
        }
        subtitle="Alterações e novas versões de modelos nunca modificam documentos já finalizados."
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <InputField
              label="Nome do modelo"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex.: Relatório Pós-Operatório Implantodontia"
            />
            <InputField
              label="Especialidade"
              value={specialty}
              onChange={(e) => setSpecialty(e.target.value)}
              placeholder="Ex.: Odontologia, Implantodontia, Pediatria..."
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <SelectField
              label="Categoria"
              value={category}
              disabled={modalMode !== 'create'}
              onChange={(e) => {
                const nextCat = e.target.value as DocumentCategory;
                setCategory(nextCat);
                setSubtype(SUBTYPES_BY_CATEGORY[nextCat][0]);
              }}
            >
              {(Object.entries(DOCUMENT_CATEGORY_LABELS) as Array<[DocumentCategory, string]>).map(
                ([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                )
              )}
            </SelectField>

            <SelectField
              label="Subtipo"
              value={subtype}
              disabled={modalMode !== 'create'}
              onChange={(e) => setSubtype(e.target.value as DocumentSubtype)}
            >
              {SUBTYPES_BY_CATEGORY[category].map((st) => (
                <option key={st} value={st}>
                  {DOCUMENT_SUBTYPE_LABELS[st]}
                </option>
              ))}
            </SelectField>

            <SelectField
              label="Profissional específico (opcional)"
              value={professionalId}
              onChange={(e) => setProfessionalId(e.target.value)}
            >
              <option value="">Todos os profissionais da unidade</option>
              {professionals.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.specialty})
                </option>
              ))}
            </SelectField>
          </div>

          <InputField
            label="Descrição breve"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Orientação sobre o uso deste modelo ilustrativo..."
          />

          <RichDocumentEditor
            headerHtml={headerHtml}
            bodyHtml={bodyHtml}
            footerHtml={footerHtml}
            showOrganizationLogo={showLogo}
            logoLabel={logoLabel}
            organizationName={organizationName}
            onChangeHeaderHtml={setHeaderHtml}
            onChangeBodyHtml={setBodyHtml}
            onChangeFooterHtml={setFooterHtml}
            onChangeShowLogo={setShowLogo}
            onChangeLogoLabel={setLogoLabel}
          />

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
            <Button variant="secondary" onClick={() => setModalOpen(false)} disabled={saving}>
              Cancelar
            </Button>
            <Button variant="primary" onClick={() => void handleSave()} disabled={saving}>
              {modalMode === 'version' ? 'Publicar nova versão' : 'Salvar modelo'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
