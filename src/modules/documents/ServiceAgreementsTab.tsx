import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Eye, FilePlus2, GitBranchPlus, Lock, Search } from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { formatCentsBRL } from '@/src/domain/financialMath';
import { formatDateTimePtBr } from '@/src/lib/date';
import {
  DOCUMENT_SUBTYPE_LABELS,
  type ClinicalDocumentRecord,
  type EntityId,
  type Patient,
  type Professional,
} from '@/src/types/models';

interface ServiceAgreementsTabProps {
  agreements: readonly ClinicalDocumentRecord[];
  patientMap: ReadonlyMap<EntityId, Patient>;
  professionalMap: ReadonlyMap<EntityId, Professional>;
  timezone: string;
  canManageContracts: boolean;
  onOpenNewAgreement: () => void;
  onViewDocument: (docId: EntityId) => void;
}

export function ServiceAgreementsTab({
  agreements,
  patientMap,
  professionalMap,
  timezone,
  canManageContracts,
  onOpenNewAgreement,
  onViewDocument,
}: ServiceAgreementsTabProps) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'draft' | 'finalized'>('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return agreements
      .filter((doc) => {
        if (statusFilter !== 'all' && doc.status !== statusFilter) return false;
        if (!q) return true;
        const pat = patientMap.get(doc.patientId);
        const prof = professionalMap.get(doc.professionalId);
        return (
          doc.title.toLowerCase().includes(q) ||
          (pat?.fullName ?? '').toLowerCase().includes(q) ||
          (prof?.name ?? '').toLowerCase().includes(q) ||
          (doc.serviceAgreement?.sourceBudgetCodeSnapshot ?? '').toLowerCase().includes(q) ||
          (doc.serviceAgreement?.serviceProviderName ?? '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [agreements, statusFilter, query, patientMap, professionalMap]);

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
              placeholder="Buscar contrato por título, paciente, prestador ou orçamento..."
              className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-xs text-[#172B3A]"
            />
          </div>

          <select
            aria-label="Filtrar contratos por situação"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'draft' | 'finalized')}
            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-[#172B3A]"
          >
            <option value="all">Todas as situações</option>
            <option value="draft">Rascunhos</option>
            <option value="finalized">Finalizados (Demo)</option>
          </select>
        </div>

        {canManageContracts && (
          <Button
            variant="primary"
            size="sm"
            onClick={onOpenNewAgreement}
            icon={<FilePlus2 className="w-4 h-4" />}
          >
            Novo contrato ilustrativo
          </Button>
        )}
      </div>

      <div className="px-4 text-xs text-[#64748B]">
        Minutas contratuais ilustrativas vinculadas a orçamentos aceitos e planos de tratamento.
        Diferenciam prestador autônomo do proprietário do local de atendimento e nunca geram contas
        a receber automaticamente.
      </div>

      {filtered.length === 0 ? (
        <div className="p-6">
          <EmptyState
            icon={<FilePlus2 className="w-6 h-6" />}
            title="Nenhum contrato de prestação de serviços registrado"
            description="Crie um contrato ilustrativo a partir de um orçamento aceito ou plano de tratamento."
            action={
              canManageContracts ? (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={onOpenNewAgreement}
                  icon={<FilePlus2 className="w-4 h-4" />}
                >
                  Criar contrato ilustrativo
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
                <th className="py-2.5 px-4">Contrato / Subtipo</th>
                <th className="py-2.5 px-4">Paciente & Responsáveis</th>
                <th className="py-2.5 px-4">Prestador & Local</th>
                <th className="py-2.5 px-4 text-right">Valor contratado</th>
                <th className="py-2.5 px-4">Situação</th>
                <th className="py-2.5 px-4 text-right">Atualizado em</th>
                <th className="py-2.5 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {filtered.map((doc) => {
                const pat = patientMap.get(doc.patientId);
                const sa = doc.serviceAgreement;
                const isDraft = doc.status === 'draft';
                return (
                  <tr key={doc.id} className="hover:bg-[#F4F7FA]/70 transition-colors">
                    <td className="py-3 px-4 max-w-[300px]">
                      <button
                        type="button"
                        onClick={() => onViewDocument(doc.id)}
                        className="text-left group cursor-pointer block w-full"
                      >
                        <div className="font-semibold text-[#142D40] group-hover:text-[#24677D] truncate">
                          {doc.title}
                        </div>
                        <div className="text-[11px] text-[#64748B] truncate">
                          {doc.subtype ? DOCUMENT_SUBTYPE_LABELS[doc.subtype] : 'Contrato ilustrativo'}
                          {sa?.sourceBudgetCodeSnapshot ? ` · Orç. ${sa.sourceBudgetCodeSnapshot}` : ''}
                          {sa?.isPartialAcceptance ? ' · Aceite parcial' : ''}
                          {doc.isAmendment ? ` · Aditivo v${doc.versionNumber ?? 2}` : ''}
                        </div>
                      </button>
                    </td>
                    <td className="py-3 px-4">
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
                      {sa?.financialGuardianName && (
                        <div className="text-[11px] text-[#64748B]">
                          Resp. fin.: {sa.financialGuardianName}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-[#172B3A]">
                        {sa?.serviceProviderName || 'Prestador'}
                      </div>
                      <div className="text-[11px] text-[#64748B]">
                        Local: {sa?.attendanceLocationName || 'Unidade'}
                        {sa?.locationDiffersFromProvider ? ' (titular distinto)' : ''}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#142D40] whitespace-nowrap">
                      {sa ? formatCentsBRL(sa.contractedTotalCents) : '—'}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 font-medium ${
                          isDraft ? 'text-amber-800' : 'text-[#24677D]'
                        }`}
                      >
                        {!isDraft && <Lock className="w-3 h-3" />}
                        {isDraft ? 'Rascunho' : `Finalizado v${doc.versionNumber ?? 1}`}
                      </span>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-right font-mono tabular-nums text-[#64748B]">
                      {formatDateTimePtBr(doc.updatedAt, timezone)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-right">
                      <button
                        type="button"
                        onClick={() => onViewDocument(doc.id)}
                        title="Visualizar contrato, imprimir ou criar aditivo"
                        className="p-1.5 rounded text-[#64748B] hover:text-[#142D40] hover:bg-slate-100 cursor-pointer inline-flex items-center gap-1"
                      >
                        <Eye className="w-4 h-4" />
                        {!isDraft && <GitBranchPlus className="w-3.5 h-3.5 text-[#24677D]" />}
                      </button>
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
