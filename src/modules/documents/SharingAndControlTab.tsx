import React, { useMemo, useState } from 'react';
import {
  Ban,
  History,
  Lock,
  Save,
  Share2,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { BRAND_CONFIG } from '@/shared/brand';
import { Button } from '@/src/components/ui/Button';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { Modal } from '@/src/components/ui/Modal';
import {
  applyShareExpirationIfNeeded,
  createDefaultDocumentControlSettings,
} from '@/src/domain/documentSignatureAndControlRules';
import { addDaysToIsoDate, formatIsoDatePtBr, formatDateTimePtBr, getTodayIsoDate } from '@/src/lib/date';
import { documentSignatureService } from '@/src/services/documentSignatureService';
import {
  SHARE_RECIPIENT_KIND_LABELS,
  SHARE_SCOPE_LABELS,
  type ClinicDataSnapshot,
  type DocumentRetentionRule,
  type DocumentShareRecipientKind,
  type DocumentShareRecord,
  type DocumentShareScope,
  type EntityId,
  type Professional,
} from '@/src/types/models';

interface SharingAndControlTabProps {
  snapshot: ClinicDataSnapshot;
  activeProfessional: Professional | null;
  initialPatientId?: string;
  canManageSharing: boolean;
  canViewAudit: boolean;
  canManageRetention: boolean;
  onRefresh: () => Promise<void>;
  onFeedback: (text: string, isError?: boolean) => void;
}

const ALL_RECIPIENT_KINDS = Object.keys(
  SHARE_RECIPIENT_KIND_LABELS
) as DocumentShareRecipientKind[];
const ALL_SCOPES = Object.keys(SHARE_SCOPE_LABELS) as DocumentShareScope[];

export function SharingAndControlTab({
  snapshot,
  activeProfessional,
  initialPatientId,
  canManageSharing,
  canViewAudit,
  canManageRetention,
  onRefresh,
  onFeedback,
}: SharingAndControlTabProps) {
  const [section, setSection] = useState<'shares' | 'audit' | 'retention'>('shares');
  const [busy, setBusy] = useState(false);

  // Share creation modal
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [sharePatientId, setSharePatientId] = useState<EntityId>(
    initialPatientId && initialPatientId !== 'all'
      ? initialPatientId
      : snapshot.patients[0]?.id ?? ''
  );
  const [shareTargetType, setShareTargetType] = useState<'document' | 'attachment'>('document');
  const [shareDocumentId, setShareDocumentId] = useState<EntityId>('');
  const [shareAttachmentId, setShareAttachmentId] = useState<EntityId>('');
  const [recipientKind, setRecipientKind] =
    useState<DocumentShareRecipientKind>('paciente');
  const [recipientName, setRecipientName] = useState('');
  const [recipientRef, setRecipientRef] = useState('');
  const [purpose, setPurpose] = useState('');
  const [scope, setScope] = useState<DocumentShareScope>('visualizacao_documento_especifico');
  const [expiresAt, setExpiresAt] = useState(() => addDaysToIsoDate(getTodayIsoDate(), 30));
  const [portalFutureFlag, setPortalFutureFlag] = useState(false);
  const [shareFormError, setShareFormError] = useState<string | null>(null);

  // Revoke share modal
  const [revokeShareTarget, setRevokeShareTarget] = useState<DocumentShareRecord | null>(null);
  const [revokeShareReason, setRevokeShareReason] = useState('');

  // Audit filter
  const [auditResourceFilter, setAuditResourceFilter] = useState<string>('all');

  // Retention & Storage limits settings editor
  const currentSettings = useMemo(
    () => snapshot.documentControlSettings ?? createDefaultDocumentControlSettings(),
    [snapshot.documentControlSettings]
  );
  const [retentionDraft, setRetentionDraft] = useState<DocumentRetentionRule[]>(
    currentSettings.retentionPolicies
  );
  const [maxFileKb, setMaxFileKb] = useState(
    Math.round(currentSettings.storageLimits.maxFileSizeBytes / 1024)
  );
  const [maxTotalMb, setMaxTotalMb] = useState(
    Math.round(currentSettings.storageLimits.maxTotalStorageBytes / (1024 * 1024))
  );

  const patientMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of snapshot.patients) map.set(p.id, p.fullName);
    return map;
  }, [snapshot.patients]);

  const patientFinalizedDocs = useMemo(
    () =>
      (snapshot.clinicalDocuments ?? []).filter(
        (d) => d.patientId === sharePatientId && d.status === 'finalized'
      ),
    [snapshot.clinicalDocuments, sharePatientId]
  );

  const patientAttachments = useMemo(
    () =>
      (snapshot.clinicalAttachments ?? []).filter(
        (a) => a.patientId === sharePatientId && a.status !== 'arquivado'
      ),
    [snapshot.clinicalAttachments, sharePatientId]
  );

  const hydratedShares = useMemo(() => {
    const nowIso = new Date().toISOString();
    return (snapshot.documentShareRecords ?? []).map((s) =>
      applyShareExpirationIfNeeded(s, nowIso)
    );
  }, [snapshot.documentShareRecords]);

  const filteredAudit = useMemo(() => {
    return (snapshot.documentAuditEvents ?? []).filter(
      (ev) => auditResourceFilter === 'all' || ev.resourceType === auditResourceFilter
    );
  }, [snapshot.documentAuditEvents, auditResourceFilter]);

  const handleCreateShare = async (e: React.FormEvent) => {
    e.preventDefault();
    setShareFormError(null);
    setBusy(true);
    try {
      const res = await documentSignatureService.createDocumentShare({
        patientId: sharePatientId,
        documentId: shareTargetType === 'document' ? shareDocumentId : undefined,
        attachmentId: shareTargetType === 'attachment' ? shareAttachmentId : undefined,
        recipientKind,
        recipientName,
        recipientReferenceDemo: recipientRef || undefined,
        purpose,
        authorizedScope: scope,
        availableForFuturePatientPortal: portalFutureFlag,
        expiresAt,
        createdByName: activeProfessional?.name ?? 'Profissional Demonstrativo',
      });
      if (!res.ok) {
        setShareFormError(res.error ?? 'Falha ao criar compartilhamento controlado.');
        return;
      }
      setShareModalOpen(false);
      setRecipientName('');
      setRecipientRef('');
      setPurpose('');
      setPortalFutureFlag(false);
      await onRefresh();
      onFeedback(
        'Compartilhamento controlado registrado (restrito ao item selecionado, sem URL pública permanente).'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeShare = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revokeShareTarget) return;
    setBusy(true);
    try {
      const res = await documentSignatureService.revokeDocumentShare(revokeShareTarget.id, {
        reason: revokeShareReason,
        revokedByName: activeProfessional?.name ?? 'Profissional Demonstrativo',
      });
      if (!res.ok) {
        onFeedback(res.error ?? 'Falha ao revogar compartilhamento.', true);
      } else {
        setRevokeShareTarget(null);
        setRevokeShareReason('');
        await onRefresh();
        onFeedback('Compartilhamento revogado com histórico preservado.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRetention = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await documentSignatureService.updateDocumentControlSettings({
        retentionPolicies: retentionDraft,
        storageLimits: {
          maxFileSizeBytes: Math.max(1024, maxFileKb * 1024),
          maxTotalStorageBytes: Math.max(maxFileKb * 1024, maxTotalMb * 1024 * 1024),
          maxBackupBinariesTotalBytes: currentSettings.storageLimits.maxBackupBinariesTotalBytes,
        },
        updatedByName: activeProfessional?.name ?? 'Administrador Demonstrativo',
      });
      if (!res.ok) {
        onFeedback(res.error ?? 'Falha ao salvar políticas de retenção.', true);
      } else {
        await onRefresh();
        onFeedback('Políticas de retenção e limites de armazenamento salvos.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white p-2.5">
        <div className="flex flex-wrap gap-1.5">
          <Button
            variant={section === 'shares' ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setSection('shares')}
          >
            <Share2 className="mr-1.5 h-3.5 w-3.5" />
            Compartilhamento controlado ({hydratedShares.length})
          </Button>
          {canViewAudit && (
            <Button
              variant={section === 'audit' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setSection('audit')}
            >
              <History className="mr-1.5 h-3.5 w-3.5" />
              Auditoria técnica ({(snapshot.documentAuditEvents ?? []).length})
            </Button>
          )}
          <Button
            variant={section === 'retention' ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setSection('retention')}
          >
            <Lock className="mr-1.5 h-3.5 w-3.5" />
            Retenção e limites
          </Button>
        </div>

        {section === 'shares' && canManageSharing && (
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              setShareFormError(null);
              setShareModalOpen(true);
            }}
          >
            <Share2 className="mr-1.5 h-3.5 w-3.5" />
            Novo compartilhamento controlado
          </Button>
        )}
      </div>

      {/* SECTION A: Controlled Sharing */}
      {section === 'shares' && (
        <div className="space-y-3">
          <div className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-2.5 text-xs text-sky-950">
            <div className="flex items-center gap-2 font-semibold">
              <ShieldCheck className="h-4 w-4 text-[#24677D]" />
              Política estrita de compartilhamento controlado
            </div>
            <p className="mt-1">
              Cada autorização vincula-se exclusivamente a um documento finalizado específico ou a um
              anexo específico. Esta versão <strong>nunca expõe o prontuário completo automaticamente</strong>,{' '}
              <strong>não gera URLs públicas permanentes</strong> e <strong>não gera links ou QR codes falsos de autenticidade</strong>.
              A marcação de disponibilidade futura prepara o Pacote 020 (Portal do Paciente), ainda não implementado.
            </p>
          </div>

          {hydratedShares.length === 0 ? (
            <EmptyState
              icon={<Share2 className="h-6 w-6 text-slate-400" />}
              title="Nenhum compartilhamento controlado registrado"
              description="Registre entregas autorizadas para paciente, responsável legal, profissional de saúde ou operadora com prazo de expiração e revogação."
            />
          ) : (
            <div className="space-y-2.5">
              {hydratedShares.map((share) => (
                <div key={share.id} className="rounded-lg border border-slate-200 bg-white p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-[#172B3A]">
                          {share.resourceTitleSnapshot}
                        </span>
                        <span
                          className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                            share.status === 'ativo'
                              ? 'bg-emerald-50 text-emerald-700'
                              : share.status === 'revogado'
                                ? 'bg-red-50 text-red-700'
                                : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {share.status === 'ativo'
                            ? 'Ativo'
                            : share.status === 'revogado'
                              ? 'Revogado'
                              : 'Expirado'}
                        </span>
                        {share.availableForFuturePatientPortal && (
                          <span className="rounded bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-800">
                            Preparado p/ futuro Portal (Pacote 020)
                          </span>
                        )}
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] text-slate-600">
                          Sem URL pública permanente
                        </span>
                      </div>
                      <div className="mt-1 text-xs text-slate-600">
                        Destinatário: <strong>{share.recipientName}</strong> (
                        {SHARE_RECIPIENT_KIND_LABELS[share.recipientKind]}) · Paciente:{' '}
                        {patientMap.get(share.patientId) ?? 'Paciente'}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        Escopo: {SHARE_SCOPE_LABELS[share.authorizedScope]} · Finalidade:{' '}
                        {share.purpose} · Expira em: {formatIsoDatePtBr(share.expiresAt.slice(0, 10))}
                      </div>
                    </div>

                    {canManageSharing && share.status === 'ativo' && (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        onClick={() => {
                          setRevokeShareTarget(share);
                          setRevokeShareReason('');
                        }}
                      >
                        <Ban className="mr-1 h-3.5 w-3.5 text-red-600" />
                        Revogar
                      </Button>
                    )}
                  </div>

                  {share.revocationHistory.length > 0 && (
                    <div className="mt-2.5 rounded border border-red-100 bg-red-50/70 px-3 py-2 text-xs text-red-900">
                      {share.revocationHistory.map((rev, idx) => (
                        <div key={idx}>
                          Revogado em {formatDateTimePtBr(rev.revokedAt)} por{' '}
                          <strong>{rev.revokedByName}</strong> — {rev.reason}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SECTION B: Append-only Technical Audit */}
      {section === 'audit' && canViewAudit && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white p-3">
            <p className="text-xs text-slate-600">
              Trilha técnica append-only de eventos documentais. Por segurança, o corpo clínico
              completo nunca é replicado nos logs de auditoria.
            </p>
            <select
              aria-label="Filtrar auditoria por tipo de recurso"
              value={auditResourceFilter}
              onChange={(e) => setAuditResourceFilter(e.target.value)}
              className="rounded-md border border-slate-200 px-2.5 py-1.5 text-xs"
            >
              <option value="all">Todos os recursos</option>
              <option value="clinical_document">Documentos</option>
              <option value="clinical_attachment">Anexos / Imagens</option>
              <option value="signature_request">Assinaturas</option>
              <option value="document_share_record">Compartilhamentos</option>
              <option value="retention_policy">Políticas de retenção</option>
            </select>
          </div>

          {filteredAudit.length === 0 ? (
            <EmptyState
              icon={<History className="h-6 w-6 text-slate-400" />}
              title="Nenhum evento técnico registrado neste filtro"
              description="As ações de criação, finalização, aditivo, download, assinatura e compartilhamento serão registradas automaticamente aqui."
            />
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
              <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                <thead className="bg-slate-50 font-semibold uppercase tracking-wide text-slate-600">
                  <tr>
                    <th className="px-3 py-2.5">Data / Hora</th>
                    <th className="px-3 py-2.5">Ator</th>
                    <th className="px-3 py-2.5">Ação</th>
                    <th className="px-3 py-2.5">Resumo técnico (sem corpo clínico)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredAudit.slice(0, 100).map((ev) => (
                    <tr key={ev.id}>
                      <td className="whitespace-nowrap px-3 py-2 text-slate-600">
                        {formatDateTimePtBr(ev.occurredAt)}
                      </td>
                      <td className="px-3 py-2 font-medium text-[#172B3A]">{ev.actorName}</td>
                      <td className="px-3 py-2">
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700">
                          {ev.action}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-slate-600">{ev.technicalSummary}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* SECTION C: Retention Policies & Storage Limits */}
      {section === 'retention' && (
        <form onSubmit={handleSaveRetention} className="space-y-4 rounded-lg border border-slate-200 bg-white p-4">
          <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-950">
            <div className="flex items-center gap-1.5 font-semibold">
              <ShieldAlert className="h-4 w-4 text-amber-700" />
              Políticas de retenção configuráveis pela organização
            </div>
            <p className="mt-1">
              O {BRAND_CONFIG.productName} não presume prazos legais universais. Defina os prazos abaixo junto à
              assessoria jurídica e aos conselhos profissionais competentes. A exclusão física
              genérica de documentos clínicos finalizados e contratos históricos permanece
              permanentemente bloqueada.
            </p>
          </div>

          <div className="space-y-2.5">
            {retentionDraft.map((rule, idx) => (
              <div
                key={rule.categoryKey}
                className="grid grid-cols-1 items-center gap-3 rounded-md border border-slate-200 p-3 md:grid-cols-12"
              >
                <div className="md:col-span-7">
                  <div className="text-sm font-semibold text-[#172B3A]">{rule.label}</div>
                  <p className="mt-0.5 text-xs text-slate-500">{rule.governanceNote}</p>
                </div>
                <div className="md:col-span-3">
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">
                    Prazo (anos — vazio = revisão jurídica)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    disabled={!canManageRetention}
                    placeholder="Revisão jurídica"
                    value={rule.configuredYears ?? ''}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      const val = raw === '' ? null : Number(raw);
                      setRetentionDraft((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, configuredYears: val } : item
                        )
                      );
                    }}
                    className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div className="md:col-span-2">
                  <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-1 text-[10px] font-semibold text-emerald-800">
                    <Lock className="h-3 w-3" />
                    Sem exclusão física
                  </span>
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Limite por arquivo local no IndexedDB (KB)
              </label>
              <input
                type="number"
                min={64}
                max={10240}
                disabled={!canManageRetention}
                value={maxFileKb}
                onChange={(e) => setMaxFileKb(Number(e.target.value))}
                className="w-full rounded-md border border-slate-200 px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Limite total de binários locais no IndexedDB (MB)
              </label>
              <input
                type="number"
                min={1}
                max={100}
                disabled={!canManageRetention}
                value={maxTotalMb}
                onChange={(e) => setMaxTotalMb(Number(e.target.value))}
                className="w-full rounded-md border border-slate-200 px-3 py-1.5 text-sm"
              />
            </div>
          </div>

          {canManageRetention && (
            <div className="flex justify-end">
              <Button variant="primary" type="submit" disabled={busy}>
                <Save className="mr-1.5 h-4 w-4" />
                {busy ? 'Salvando...' : 'Salvar políticas e limites'}
              </Button>
            </div>
          )}
        </form>
      )}

      {/* Create Share Modal */}
      <Modal
        open={shareModalOpen}
        onClose={() => setShareModalOpen(false)}
        title="Registrar compartilhamento controlado"
        size="lg"
      >
        <form onSubmit={handleCreateShare} className="space-y-4">
          {shareFormError && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
              {shareFormError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Paciente *</label>
              <select
                required
                value={sharePatientId}
                onChange={(e) => {
                  setSharePatientId(e.target.value);
                  setShareDocumentId('');
                  setShareAttachmentId('');
                }}
                className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
              >
                {snapshot.patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName} ({p.internalCode})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Tipo de item específico *
              </label>
              <select
                value={shareTargetType}
                onChange={(e) => setShareTargetType(e.target.value as 'document' | 'attachment')}
                className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="document">Documento finalizado específico</option>
                <option value="attachment">Anexo clínico específico</option>
              </select>
            </div>

            <div className="md:col-span-2">
              {shareTargetType === 'document' ? (
                <>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Documento finalizado *
                  </label>
                  <select
                    required
                    value={shareDocumentId}
                    onChange={(e) => setShareDocumentId(e.target.value)}
                    className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
                  >
                    <option value="">Selecione um documento finalizado...</option>
                    {patientFinalizedDocs.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.title} (v{d.versionNumber ?? 1})
                      </option>
                    ))}
                  </select>
                </>
              ) : (
                <>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Anexo específico *
                  </label>
                  <select
                    required
                    value={shareAttachmentId}
                    onChange={(e) => setShareAttachmentId(e.target.value)}
                    className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
                  >
                    <option value="">Selecione um anexo específico...</option>
                    {patientAttachments.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.title} ({a.originalFileName ?? a.fileNameDemo})
                      </option>
                    ))}
                  </select>
                </>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Categoria do destinatário *
              </label>
              <select
                value={recipientKind}
                onChange={(e) => setRecipientKind(e.target.value as DocumentShareRecipientKind)}
                className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
              >
                {ALL_RECIPIENT_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {SHARE_RECIPIENT_KIND_LABELS[k]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Nome do destinatário (fictício) *
              </label>
              <input
                type="text"
                required
                value={recipientName}
                onChange={(e) => setRecipientName(e.target.value)}
                placeholder="Ex.: Responsável Legal Demo"
                className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Escopo *</label>
              <select
                value={scope}
                onChange={(e) => setScope(e.target.value as DocumentShareScope)}
                className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
              >
                {ALL_SCOPES.map((sc) => (
                  <option key={sc} value={sc}>
                    {SHARE_SCOPE_LABELS[sc]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Expiração do compartilhamento *
              </label>
              <input
                type="date"
                required
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div className="md:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Finalidade autorizada *
              </label>
              <input
                type="text"
                required
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                placeholder="Ex.: Entrega de relatório clínico específico ao paciente ou operadora."
                className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div className="md:col-span-2">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={portalFutureFlag}
                  onChange={(e) => setPortalFutureFlag(e.target.checked)}
                  className="rounded border-slate-300"
                />
                Habilitar marcação preparatória para futuro Portal do Paciente (Pacote 020 — não
                publica link externo nesta versão)
              </label>
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
            <Button variant="secondary" type="button" onClick={() => setShareModalOpen(false)}>
              Cancelar
            </Button>
            <Button variant="primary" type="submit" disabled={busy}>
              {busy ? 'Registrando...' : 'Registrar compartilhamento'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Revoke Share Modal */}
      <Modal
        open={Boolean(revokeShareTarget)}
        onClose={() => setRevokeShareTarget(null)}
        title="Revogar compartilhamento controlado"
        size="sm"
      >
        <form onSubmit={handleRevokeShare} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Motivo da revogação *
            </label>
            <textarea
              required
              rows={3}
              value={revokeShareReason}
              onChange={(e) => setRevokeShareReason(e.target.value)}
              className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" type="button" onClick={() => setRevokeShareTarget(null)}>
              Cancelar
            </Button>
            <Button variant="danger" type="submit" disabled={busy}>
              Confirmar revogação
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
