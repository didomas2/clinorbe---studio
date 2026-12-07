import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  FileSignature,
  Plus,
  ShieldAlert,
  Trash2,
  XCircle,
} from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { Modal } from '@/src/components/ui/Modal';
import {
  applySignatureExpirationIfNeeded,
  defaultFutureSignatureProvider,
} from '@/src/domain/documentSignatureAndControlRules';
import { addDaysToIsoDate, formatIsoDatePtBr, formatDateTimePtBr, getTodayIsoDate } from '@/src/lib/date';
import { documentSignatureService } from '@/src/services/documentSignatureService';
import {
  DEMO_SIGNATURE_DISCLAIMER,
  DOCUMENT_CATEGORY_LABELS,
  SIGNATORY_ROLE_LABELS,
  SIGNATURE_MECHANISM_LABELS,
  SIGNATURE_REQUEST_STATUS_LABELS,
  type ClinicDataSnapshot,
  type EntityId,
  type Professional,
  type SignatoryRoleKind,
  type SignatureMechanismCategory,
  type SignatureRequestRecord,
} from '@/src/types/models';

interface SignaturesTabProps {
  snapshot: ClinicDataSnapshot;
  activeProfessional: Professional | null;
  initialPatientId?: string;
  canManage: boolean;
  onRefresh: () => Promise<void>;
  onFeedback: (text: string, isError?: boolean) => void;
}

interface DraftSignatoryRow {
  role: SignatoryRoleKind;
  name: string;
  contactDemo: string;
  required: boolean;
}

const ALL_ROLES = Object.keys(SIGNATORY_ROLE_LABELS) as SignatoryRoleKind[];
const ALL_MECHANISMS = Object.keys(SIGNATURE_MECHANISM_LABELS) as SignatureMechanismCategory[];

export function SignaturesTab({
  snapshot,
  activeProfessional,
  initialPatientId,
  canManage,
  onRefresh,
  onFeedback,
}: SignaturesTabProps) {
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [patientFilter, setPatientFilter] = useState<string>(
    initialPatientId && initialPatientId !== 'all' ? initialPatientId : 'all'
  );
  const [createOpen, setCreateOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  // Create request form state
  const finalizedDocs = useMemo(
    () =>
      (snapshot.clinicalDocuments ?? []).filter(
        (d) =>
          d.status === 'finalized' &&
          !d.revokedAt &&
          (patientFilter === 'all' || d.patientId === patientFilter)
      ),
    [snapshot.clinicalDocuments, patientFilter]
  );

  const [selectedDocId, setSelectedDocId] = useState<EntityId>('');
  const [mechanism, setMechanism] = useState<SignatureMechanismCategory>('eletronica_simples_demo');
  const [orderMode, setOrderMode] = useState<'paralela' | 'sequencial'>('sequencial');
  const [expiresAt, setExpiresAt] = useState<string>(() => addDaysToIsoDate(getTodayIsoDate(), 14));
  const [signatories, setSignatories] = useState<DraftSignatoryRow[]>([
    {
      role: 'profissional',
      name: activeProfessional?.name ?? 'Profissional Demo',
      contactDemo: activeProfessional?.email ?? 'profissional@example.com',
      required: true,
    },
    {
      role: 'paciente',
      name: '',
      contactDemo: '',
      required: true,
    },
  ]);
  const [formError, setFormError] = useState<string | null>(null);

  // Decline / Revoke modal state
  const [declineTarget, setDeclineTarget] = useState<{
    requestId: EntityId;
    signatoryId: EntityId;
    signatoryName: string;
  } | null>(null);
  const [declineReason, setDeclineReason] = useState('');

  const [revokeTarget, setRevokeTarget] = useState<SignatureRequestRecord | null>(null);
  const [revokeReason, setRevokeReason] = useState('');

  const patientMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of snapshot.patients) map.set(p.id, p.fullName);
    return map;
  }, [snapshot.patients]);

  const requests = useMemo(() => {
    const nowIso = new Date().toISOString();
    return (snapshot.signatureRequests ?? [])
      .map((r) => applySignatureExpirationIfNeeded(r, nowIso))
      .filter((r) => {
        if (patientFilter !== 'all' && r.patientId !== patientFilter) return false;
        if (statusFilter !== 'all' && r.status !== statusFilter) return false;
        return true;
      });
  }, [snapshot.signatureRequests, patientFilter, statusFilter]);

  const selectedDoc = useMemo(
    () => (snapshot.clinicalDocuments ?? []).find((d) => d.id === selectedDocId) ?? null,
    [snapshot.clinicalDocuments, selectedDocId]
  );

  const openCreateModal = () => {
    setFormError(null);
    const firstDoc = finalizedDocs[0];
    setSelectedDocId(firstDoc?.id ?? '');
    const pat = firstDoc ? snapshot.patients.find((p) => p.id === firstDoc.patientId) : undefined;
    setSignatories([
      {
        role: 'profissional',
        name: activeProfessional?.name ?? snapshot.professionals[0]?.name ?? 'Profissional Demo',
        contactDemo: activeProfessional?.email ?? 'profissional@example.com',
        required: true,
      },
      {
        role: 'paciente',
        name: pat?.fullName ?? '',
        contactDemo: pat?.email ?? '',
        required: true,
      },
    ]);
    setCreateOpen(true);
  };

  const handleSelectDoc = (docId: string) => {
    setSelectedDocId(docId);
    const doc = (snapshot.clinicalDocuments ?? []).find((d) => d.id === docId);
    if (!doc) return;
    const pat = snapshot.patients.find((p) => p.id === doc.patientId);
    if (pat) {
      setSignatories((prev) =>
        prev.map((row) =>
          row.role === 'paciente' && !row.name.trim()
            ? { ...row, name: pat.fullName, contactDemo: pat.email }
            : row
        )
      );
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!selectedDocId) {
      setFormError('Selecione um documento finalizado.');
      return;
    }
    setBusy(true);
    try {
      const res = await documentSignatureService.createSignatureRequest({
        documentId: selectedDocId,
        mechanismCategory: mechanism,
        signingOrderMode: orderMode,
        expiresAt,
        requestedByName: activeProfessional?.name ?? 'Profissional Demonstrativo',
        signatories: signatories.map((s, idx) => ({
          role: s.role,
          name: s.name,
          contactDemo: s.contactDemo || undefined,
          required: s.required,
          signingOrder: idx + 1,
        })),
      });
      if (!res.ok) {
        setFormError(res.error ?? 'Falha ao criar solicitação de assinatura demonstrativa.');
        return;
      }
      setCreateOpen(false);
      await onRefresh();
      onFeedback(
        'Solicitação de assinatura demonstrativa criada com hash SHA-256 da versão exata do documento.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSignDemo = async (requestId: EntityId, signatoryId: EntityId, signatoryName: string) => {
    setBusy(true);
    try {
      const res = await documentSignatureService.recordSignatoryDemoAction(requestId, {
        signatoryId,
        action: 'assinar_demo',
        actorName: signatoryName,
      });
      if (!res.ok) {
        onFeedback(res.error ?? 'Não foi possível registrar assinatura demonstrativa.', true);
      } else {
        await onRefresh();
        onFeedback(
          `Assinatura demonstrativa registrada para ${signatoryName} (sem validade jurídica).`
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDecline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!declineTarget) return;
    setBusy(true);
    try {
      const res = await documentSignatureService.recordSignatoryDemoAction(declineTarget.requestId, {
        signatoryId: declineTarget.signatoryId,
        action: 'recusar',
        declineReason,
        actorName: declineTarget.signatoryName,
      });
      if (!res.ok) {
        onFeedback(res.error ?? 'Erro ao registrar recusa.', true);
      } else {
        setDeclineTarget(null);
        setDeclineReason('');
        await onRefresh();
        onFeedback('Recusa registrada na solicitação de assinatura demonstrativa.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRevoke = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revokeTarget) return;
    setBusy(true);
    try {
      const res = await documentSignatureService.revokeSignatureRequest(revokeTarget.id, {
        reason: revokeReason,
        revokedByName: activeProfessional?.name ?? 'Profissional Demonstrativo',
      });
      if (!res.ok) {
        onFeedback(res.error ?? 'Erro ao revogar solicitação.', true);
      } else {
        setRevokeTarget(null);
        setRevokeReason('');
        await onRefresh();
        onFeedback('Solicitação de assinatura revogada preservando todo o histórico.');
      }
    } finally {
      setBusy(false);
    }
  };

  const getStatusBadgeClasses = (status: SignatureRequestRecord['status']) => {
    switch (status) {
      case 'concluida':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200';
      case 'pendente':
        return 'bg-amber-50 text-amber-800 border-amber-200';
      case 'invalidada_por_alteracao':
        return 'bg-purple-50 text-purple-800 border-purple-200';
      case 'recusada':
      case 'revogada':
      case 'expirada':
      default:
        return 'bg-red-50 text-red-700 border-red-200';
    }
  };

  return (
    <div className="space-y-4">
      {/* Mandatory Permanent Legal Disclaimer Banner */}
      <div className="rounded-lg border-2 border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold uppercase tracking-wide text-amber-900">
            <ShieldAlert className="h-4 w-4 text-amber-700" />
            {DEMO_SIGNATURE_DISCLAIMER}
          </div>
          <span className="rounded bg-white px-2 py-0.5 text-[11px] font-semibold text-amber-900">
            Provedor externo: {defaultFutureSignatureProvider.configured ? 'Conectado' : 'Não configurado'}
          </span>
        </div>
        <p className="mt-1.5 leading-relaxed">
          Esta arquitetura prepara a futura integração independente de provedor (assinatura simples,
          avançada e certificado digital ICP-Brasil com callback autenticado). Todos os registros
          locais são classificados estritamente como <strong>demonstrativa_simulada</strong> e nunca
          como assinaturas criptograficamente verificadas. Alterar um documento via aditivo invalida
          automaticamente solicitações da versão anterior preservando as evidências históricas.
        </p>
      </div>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filtrar assinaturas por paciente"
            value={patientFilter}
            onChange={(e) => setPatientFilter(e.target.value)}
            className="rounded-md border border-slate-200 px-2.5 py-1.5 text-sm text-[#172B3A]"
          >
            <option value="all">Todos os pacientes</option>
            {snapshot.patients.map((p) => (
              <option key={p.id} value={p.id}>
                {p.fullName}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar assinaturas por situação"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-md border border-slate-200 px-2.5 py-1.5 text-sm text-[#172B3A]"
          >
            <option value="all">Todas as situações</option>
            {Object.entries(SIGNATURE_REQUEST_STATUS_LABELS).map(([k, lbl]) => (
              <option key={k} value={k}>
                {lbl}
              </option>
            ))}
          </select>
        </div>

        {canManage && (
          <Button
            variant="primary"
            size="sm"
            disabled={finalizedDocs.length === 0}
            onClick={openCreateModal}
          >
            <FileSignature className="mr-1.5 h-4 w-4" />
            Nova solicitação demonstrativa
          </Button>
        )}
      </div>

      {/* Requests list */}
      {requests.length === 0 ? (
        <EmptyState
          icon={<FileSignature className="h-6 w-6 text-slate-400" />}
          title="Nenhuma solicitação de assinatura demonstrativa"
          description="Finalize um documento clínico, contrato ou termo de consentimento para iniciar o fluxo demonstrativo de assinaturas."
        />
      ) : (
        <div className="space-y-3">
          {requests.map((req) => (
            <div key={req.id} className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-[#172B3A]">
                      {req.documentTitleSnapshot}
                    </h3>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                      Versão v{req.documentVersionNumber}
                    </span>
                    <span
                      className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${getStatusBadgeClasses(req.status)}`}
                    >
                      {SIGNATURE_REQUEST_STATUS_LABELS[req.status]}
                    </span>
                    <span className="rounded bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                      Simulada · Sem validade jurídica
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                    <span>Paciente: {patientMap.get(req.patientId) ?? 'Paciente'}</span>
                    <span>•</span>
                    <span>{SIGNATURE_MECHANISM_LABELS[req.mechanismCategory]}</span>
                    <span>•</span>
                    <span>
                      Ordem: {req.signingOrderMode === 'sequencial' ? 'Sequencial' : 'Paralela'}
                    </span>
                    <span>•</span>
                    <span>Expira em: {formatIsoDatePtBr(req.expiresAt.slice(0, 10))}</span>
                  </div>
                  <div className="mt-1 font-mono text-[10px] text-slate-400">
                    Hash SHA-256 vinculado: {req.contentHashSha256}
                  </div>
                </div>

                {canManage && req.status === 'pendente' && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => {
                      setRevokeTarget(req);
                      setRevokeReason('');
                    }}
                  >
                    <Ban className="mr-1 h-3.5 w-3.5 text-red-600" />
                    Revogar solicitação
                  </Button>
                )}
              </div>

              {req.status === 'invalidada_por_alteracao' && req.invalidationReason && (
                <div className="mt-3 flex items-start gap-2 rounded-md border border-purple-200 bg-purple-50 px-3 py-2 text-xs text-purple-900">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-purple-700" />
                  <div>
                    <strong>Solicitação invalidada por alteração do documento:</strong>{' '}
                    {req.invalidationReason}
                  </div>
                </div>
              )}

              {req.status === 'revogada' && req.revocationReason && (
                <div className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900">
                  <strong>Revogada por {req.revokedByName}:</strong> {req.revocationReason}
                </div>
              )}

              {/* Signatories */}
              <div className="mt-3 divide-y divide-slate-100 rounded-md border border-slate-100">
                {req.signatories.map((sig) => (
                  <div
                    key={sig.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-slate-100 text-[10px] font-bold text-slate-700">
                          {sig.signingOrder}
                        </span>
                        <span className="font-semibold text-[#172B3A]">{sig.name}</span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600">
                          {SIGNATORY_ROLE_LABELS[sig.role]}
                        </span>
                        {!sig.required && (
                          <span className="text-[10px] text-slate-400">(opcional)</span>
                        )}
                      </div>
                      {sig.actedAt && (
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          Registrado em {formatDateTimePtBr(sig.actedAt)}
                          {sig.declineReason ? ` — Motivo: ${sig.declineReason}` : ''}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {sig.status === 'concluida_demo' && (
                        <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Concluída (demo)
                        </span>
                      )}
                      {sig.status === 'recusada' && (
                        <span className="inline-flex items-center gap-1 rounded bg-red-50 px-2 py-0.5 font-semibold text-red-700">
                          <XCircle className="h-3.5 w-3.5" />
                          Recusada
                        </span>
                      )}
                      {sig.status === 'expirada' && (
                        <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 font-semibold text-slate-600">
                          <Clock className="h-3.5 w-3.5" />
                          Expirada
                        </span>
                      )}
                      {sig.status === 'pendente' && (
                        <>
                          <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-2 py-0.5 font-medium text-amber-800">
                            <Clock className="h-3.5 w-3.5" />
                            Pendente
                          </span>
                          {canManage && req.status === 'pendente' && (
                            <>
                              <Button
                                variant="primary"
                                size="sm"
                                disabled={busy}
                                onClick={() => void handleSignDemo(req.id, sig.id, sig.name)}
                              >
                                Assinar (demo)
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={busy}
                                onClick={() => {
                                  setDeclineTarget({
                                    requestId: req.id,
                                    signatoryId: sig.id,
                                    signatoryName: sig.name,
                                  });
                                  setDeclineReason('');
                                }}
                              >
                                Recusar
                              </Button>
                            </>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create Request Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Nova solicitação de assinatura demonstrativa"
        size="lg"
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
            {DEMO_SIGNATURE_DISCLAIMER} Nenhum certificado digital real será emitido e nenhuma
            chamada externa será realizada.
          </div>

          {formError && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="md:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Documento finalizado (versão exata) *
              </label>
              <select
                required
                value={selectedDocId}
                onChange={(e) => handleSelectDoc(e.target.value)}
                className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="">Selecione um documento finalizado...</option>
                {finalizedDocs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title} (v{d.versionNumber ?? 1} ·{' '}
                    {DOCUMENT_CATEGORY_LABELS[d.category ?? 'clinical_document']}) —{' '}
                    {patientMap.get(d.patientId) ?? 'Paciente'}
                  </option>
                ))}
              </select>
            </div>

            {selectedDoc?.category === 'informed_consent' && (
              <div className="rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900 md:col-span-2">
                <strong>Governança clínica:</strong> este documento é um termo de consentimento
                informado. O papel <em>Responsável financeiro</em> não possui autoridade clínica para
                assinar consentimentos (utilize Paciente ou Responsável legal).
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Categoria de assinatura (preparatória)
              </label>
              <select
                value={mechanism}
                onChange={(e) => setMechanism(e.target.value as SignatureMechanismCategory)}
                className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
              >
                {ALL_MECHANISMS.map((m) => (
                  <option key={m} value={m}>
                    {SIGNATURE_MECHANISM_LABELS[m]}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Ordem</label>
                <select
                  value={orderMode}
                  onChange={(e) => setOrderMode(e.target.value as 'paralela' | 'sequencial')}
                  className="w-full rounded-md border border-slate-200 px-2.5 py-2 text-sm"
                >
                  <option value="sequencial">Sequencial</option>
                  <option value="paralela">Paralela</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Expiração *</label>
                <input
                  type="date"
                  required
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                  className="w-full rounded-md border border-slate-200 px-2.5 py-2 text-sm"
                />
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#172B3A]">Signatários</span>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() =>
                  setSignatories((prev) => [
                    ...prev,
                    { role: 'testemunha', name: '', contactDemo: '', required: true },
                  ])
                }
              >
                <Plus className="mr-1 h-3.5 w-3.5" />
                Adicionar signatário
              </Button>
            </div>

            {signatories.map((row, idx) => (
              <div
                key={idx}
                className="grid grid-cols-1 gap-2 rounded-md border border-slate-200 p-2.5 sm:grid-cols-12"
              >
                <select
                  value={row.role}
                  onChange={(e) =>
                    setSignatories((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, role: e.target.value as SignatoryRoleKind } : item
                      )
                    )
                  }
                  className="rounded border border-slate-200 px-2 py-1.5 text-xs sm:col-span-4"
                >
                  {ALL_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {SIGNATORY_ROLE_LABELS[r]}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  placeholder="Nome completo (fictício)"
                  value={row.name}
                  onChange={(e) =>
                    setSignatories((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item))
                    )
                  }
                  className="rounded border border-slate-200 px-2 py-1.5 text-xs sm:col-span-4"
                />
                <input
                  type="text"
                  placeholder="Contato demo"
                  value={row.contactDemo}
                  onChange={(e) =>
                    setSignatories((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, contactDemo: e.target.value } : item
                      )
                    )
                  }
                  className="rounded border border-slate-200 px-2 py-1.5 text-xs sm:col-span-3"
                />
                <div className="flex items-center justify-end sm:col-span-1">
                  {signatories.length > 1 && (
                    <button
                      type="button"
                      aria-label="Remover signatário"
                      onClick={() =>
                        setSignatories((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
            <Button variant="secondary" type="button" onClick={() => setCreateOpen(false)}>
              Cancelar
            </Button>
            <Button variant="primary" type="submit" disabled={busy}>
              {busy ? 'Criando...' : 'Criar solicitação demonstrativa'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Decline Modal */}
      <Modal
        open={Boolean(declineTarget)}
        onClose={() => setDeclineTarget(null)}
        title={`Registrar recusa — ${declineTarget?.signatoryName ?? ''}`}
        size="sm"
      >
        <form onSubmit={handleConfirmDecline} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Motivo da recusa *
            </label>
            <textarea
              required
              rows={3}
              value={declineReason}
              onChange={(e) => setDeclineReason(e.target.value)}
              placeholder="Descreva o motivo informado pelo signatário."
              className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" type="button" onClick={() => setDeclineTarget(null)}>
              Cancelar
            </Button>
            <Button variant="danger" type="submit" disabled={busy}>
              Confirmar recusa
            </Button>
          </div>
        </form>
      </Modal>

      {/* Revoke Request Modal */}
      <Modal
        open={Boolean(revokeTarget)}
        onClose={() => setRevokeTarget(null)}
        title="Revogar solicitação de assinatura"
        size="sm"
      >
        <form onSubmit={handleConfirmRevoke} className="space-y-3">
          <p className="text-xs text-slate-600">
            A revogação encerra a solicitação preservando o histórico de signatários e o documento
            original.
          </p>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Motivo da revogação *
            </label>
            <textarea
              required
              rows={3}
              value={revokeReason}
              onChange={(e) => setRevokeReason(e.target.value)}
              className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" type="button" onClick={() => setRevokeTarget(null)}>
              Cancelar
            </Button>
            <Button variant="danger" type="submit" disabled={busy}>
              Revogar solicitação
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
