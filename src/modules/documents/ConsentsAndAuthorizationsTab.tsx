import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertOctagon, Eye, FilePlus2, Search, ShieldCheck } from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { formatDateTimePtBr } from '@/src/lib/date';
import {
  AUTHORIZATION_SCOPE_LABELS,
  DOCUMENT_CATEGORY_LABELS,
  type ClinicalDocumentRecord,
  type DocumentCategory,
  type EntityId,
  type Patient,
  type Professional,
  type SurgicalCase,
} from '@/src/types/models';

interface ConsentsAndAuthorizationsTabProps {
  documents: readonly ClinicalDocumentRecord[];
  patientMap: ReadonlyMap<EntityId, Patient>;
  professionalMap: ReadonlyMap<EntityId, Professional>;
  surgicalCaseMap: ReadonlyMap<EntityId, SurgicalCase>;
  timezone: string;
  canManageConsents: boolean;
  canRevoke: boolean;
  onOpenNewConsent: () => void;
  onViewDocument: (docId: EntityId) => void;
  onRequestRevoke: (doc: ClinicalDocumentRecord) => void;
}

const CONSENT_SCOPE_FILTERS: Array<{ value: 'all' | DocumentCategory; label: string }> = [
  { value: 'all', label: 'Todos os escopos' },
  { value: 'informed_consent', label: 'Consentimento clínico (TCLE)' },
  { value: 'image_use_authorization', label: 'Uso de imagem (independente)' },
  { value: 'administrative_authorization', label: 'Autorização administrativa' },
  { value: 'communication_preference', label: 'Preferências de comunicação' },
  { value: 'data_processing_authorization', label: 'Tratamento de dados (demo)' },
];

export function ConsentsAndAuthorizationsTab({
  documents,
  patientMap,
  professionalMap,
  surgicalCaseMap,
  timezone,
  canManageConsents,
  canRevoke,
  onOpenNewConsent,
  onViewDocument,
  onRequestRevoke,
}: ConsentsAndAuthorizationsTabProps) {
  const [query, setQuery] = useState('');
  const [scopeFilter, setScopeFilter] = useState<'all' | DocumentCategory>('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return documents
      .filter((doc) => {
        if (scopeFilter !== 'all' && doc.category !== scopeFilter) return false;
        if (!q) return true;
        const pat = patientMap.get(doc.patientId);
        const prof = professionalMap.get(doc.professionalId);
        return (
          doc.title.toLowerCase().includes(q) ||
          (pat?.fullName ?? '').toLowerCase().includes(q) ||
          (prof?.name ?? '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [documents, scopeFilter, query, patientMap, professionalMap]);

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
              placeholder="Buscar termo por título, paciente ou profissional..."
              className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-xs text-[#172B3A]"
            />
          </div>

          <select
            aria-label="Filtrar por escopo de consentimento ou autorização"
            value={scopeFilter}
            onChange={(e) => setScopeFilter(e.target.value as 'all' | DocumentCategory)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-[#172B3A]"
          >
            {CONSENT_SCOPE_FILTERS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {canManageConsents && (
          <Button
            variant="primary"
            size="sm"
            onClick={onOpenNewConsent}
            icon={<FilePlus2 className="w-4 h-4" />}
          >
            Novo consentimento / autorização
          </Button>
        )}
      </div>

      <div className="px-4 text-xs text-[#64748B]">
        Separação rigorosa entre consentimento clínico, uso de imagem, administração, comunicação e
        dados. A disponibilidade de um termo nunca implica aptidão cirúrgica, compreensão validada
        nem assinatura eletrônica legal.
      </div>

      {filtered.length === 0 ? (
        <div className="p-6">
          <EmptyState
            icon={<FilePlus2 className="w-6 h-6" />}
            title="Nenhum consentimento ou autorização independente registrado"
            description="Crie um termo de consentimento informado clínico ou autorização independente (ex.: uso de imagem) vinculado a um paciente ou caso cirúrgico."
            action={
              canManageConsents ? (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={onOpenNewConsent}
                  icon={<FilePlus2 className="w-4 h-4" />}
                >
                  Criar consentimento / autorização
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-[#F4F7FA]/40 text-[11px] font-semibold text-[#64748B]">
                <th className="py-2.5 px-4">Termo / Escopo independente</th>
                <th className="py-2.5 px-4">Paciente</th>
                <th className="py-2.5 px-4">Vínculo clínico / cirúrgico</th>
                <th className="py-2.5 px-4">Situação</th>
                <th className="py-2.5 px-4 text-right">Atualizado em</th>
                <th className="py-2.5 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {filtered.map((doc) => {
                const pat = patientMap.get(doc.patientId);
                const sc = doc.surgicalCaseId ? surgicalCaseMap.get(doc.surgicalCaseId) : undefined;
                const scopeLabel = doc.consentSections?.authorizationScope
                  ? AUTHORIZATION_SCOPE_LABELS[doc.consentSections.authorizationScope]
                  : doc.category
                    ? DOCUMENT_CATEGORY_LABELS[doc.category]
                    : 'Termo';

                return (
                  <tr key={doc.id} className="hover:bg-[#F4F7FA]/70 transition-colors">
                    <td className="py-3 px-4 max-w-[320px]">
                      <button
                        type="button"
                        onClick={() => onViewDocument(doc.id)}
                        className="text-left group cursor-pointer block w-full"
                      >
                        <div className="font-semibold text-[#142D40] group-hover:text-[#24677D] truncate">
                          {doc.title}
                        </div>
                        <div className="text-[11px] text-[#64748B] truncate">{scopeLabel}</div>
                      </button>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {pat ? (
                        <Link
                          to={`/pacientes/${pat.id}`}
                          className="font-medium text-[#172B3A] hover:text-[#24677D] hover:underline"
                        >
                          {pat.fullName}
                        </Link>
                      ) : (
                        <span className="text-[#64748B]">Paciente</span>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-[#172B3A]">
                      {sc ? (
                        <Link
                          to={`/cirurgias/${sc.id}`}
                          className="text-[#24677D] hover:underline font-mono text-[11px]"
                        >
                          Caso {sc.code}
                        </Link>
                      ) : doc.treatmentPlanId ? (
                        <span className="text-[11px] text-[#64748B]">Plano vinculado</span>
                      ) : (
                        <span className="text-[11px] text-[#64748B]">Prontuário geral</span>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {doc.revokedAt ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-red-700">
                          <AlertOctagon className="w-3.5 h-3.5" />
                          Revogado
                        </span>
                      ) : doc.status === 'draft' ? (
                        <span className="font-medium text-amber-800">Rascunho</span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-medium text-[#24677D]">
                          <ShieldCheck className="w-3.5 h-3.5" />
                          Finalizado v{doc.versionNumber ?? 1}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-right font-mono tabular-nums text-[#64748B]">
                      {formatDateTimePtBr(doc.updatedAt, timezone)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-right">
                      <div className="inline-flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => onViewDocument(doc.id)}
                          title="Visualizar termo"
                          className="p-1.5 rounded text-[#64748B] hover:text-[#142D40] hover:bg-slate-100 cursor-pointer"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        {canRevoke && doc.status === 'finalized' && !doc.revokedAt && (
                          <button
                            type="button"
                            onClick={() => onRequestRevoke(doc)}
                            title="Registrar revogação independente"
                            className="p-1.5 rounded text-red-700 hover:bg-red-50 cursor-pointer"
                          >
                            <AlertOctagon className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
