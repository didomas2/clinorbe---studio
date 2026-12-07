import React, { useEffect, useState } from 'react';
import { AlertOctagon } from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { InputField } from '@/src/components/ui/FormFields';
import { Modal } from '@/src/components/ui/Modal';
import { documentCenterService } from '@/src/services/documentCenterService';
import {
  AUTHORIZATION_SCOPE_LABELS,
  type ClinicalDocumentRecord,
} from '@/src/types/models';

interface RevokeAuthorizationModalProps {
  document: ClinicalDocumentRecord | null;
  defaultActorName: string;
  onClose: () => void;
  onRevoked: (message: string) => Promise<void>;
}

export function RevokeAuthorizationModal({
  document: doc,
  defaultActorName,
  onClose,
  onRevoked,
}: RevokeAuthorizationModalProps) {
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [actorName, setActorName] = useState(defaultActorName);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!doc) return;
    setReason('');
    setNotes('');
    setActorName(defaultActorName);
    setError(null);
  }, [doc, defaultActorName]);

  if (!doc) return null;

  const scopeLabel = doc.consentSections?.authorizationScope
    ? AUTHORIZATION_SCOPE_LABELS[doc.consentSections.authorizationScope]
    : 'Autorização / Consentimento';

  const handleConfirm = async () => {
    if (!reason.trim()) {
      setError('Informe o motivo da revogação.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await documentCenterService.revokeDocumentAuthorization(doc.id, {
        reason: reason.trim(),
        revokedByName: actorName.trim() || defaultActorName,
        notes: notes.trim() || undefined,
      });
      if (!res.ok) {
        setError(res.error ?? 'Não foi possível registrar a revogação.');
        return;
      }
      await onRevoked(
        `Revogação registrada para "${doc.title}" (${scopeLabel}). O documento original permanece preservado no histórico.`
      );
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={Boolean(doc)}
      onClose={onClose}
      size="md"
      title="Registrar revogação independente"
      subtitle={`${doc.title} · ${scopeLabel}`}
    >
      <div className="space-y-4">
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 flex items-start gap-2">
          <AlertOctagon className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <span>
            A revogação é registrada como evento separado no histórico (append-only) e preserva
            integralmente o documento finalizado original. Outros escopos independentes do paciente
            não são afetados.
          </span>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
          >
            {error}
          </div>
        )}

        <InputField
          label="Motivo da revogação"
          required
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Ex.: Solicitação expressa do paciente para revogar uso de imagem"
        />

        <InputField
          label="Registrado por"
          required
          value={actorName}
          onChange={(e) => setActorName(e.target.value)}
        />

        <div>
          <label className="block text-xs font-semibold text-[#172B3A] mb-1">
            Observações adicionais (opcional)
          </label>
          <textarea
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Detalhes operacionais sobre a solicitação de revogação..."
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#172B3A]"
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button
            variant="danger"
            onClick={() => void handleConfirm()}
            disabled={submitting}
            icon={<AlertOctagon className="w-4 h-4" />}
          >
            Confirmar revogação
          </Button>
        </div>
      </div>
    </Modal>
  );
}
