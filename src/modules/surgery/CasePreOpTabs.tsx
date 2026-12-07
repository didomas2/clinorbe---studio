import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckSquare,
  FileText,
  Info,
  Link2,
  Plus,
  Save,
  ShieldAlert,
  Stethoscope,
} from 'lucide-react';
import { useSession } from '@/src/app/SessionContext';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import {
  computePreOpPendingSummary,
  PREOP_CHECKLIST_CATEGORY_LABELS,
  PREOP_CHECKLIST_STATUS_LABELS,
  PREOP_EXAM_STATUS_LABELS,
} from '@/src/domain/surgery/preOpRules';
import { formatIsoDateBR } from '@/src/lib/date';
import { surgeryService } from '@/src/services/surgeryService';
import type {
  ClinicDataSnapshot,
  PreOpChecklistCategory,
  PreOpChecklistItemStatus,
  PreOpExamStatus,
  SurgicalCase,
} from '@/src/types/models';

const CHECKLIST_CATEGORIES = Object.keys(
  PREOP_CHECKLIST_CATEGORY_LABELS
) as PreOpChecklistCategory[];
const EXAM_STATUSES = Object.keys(PREOP_EXAM_STATUS_LABELS) as PreOpExamStatus[];

export function CasePreOpChecklistTab({
  surgicalCase,
  onRefresh,
}: {
  surgicalCase: SurgicalCase;
  onRefresh: () => Promise<void>;
}) {
  const { activeProfessional } = useSession();
  const { showToast } = useToast();

  const [newCategory, setNewCategory] = useState<PreOpChecklistCategory>('orientacoes_registradas');
  const [newDescription, setNewDescription] = useState('');
  const [assessmentText, setAssessmentText] = useState(
    surgicalCase.professionalPreOpAssessment ?? ''
  );
  const [naJustificationByItem, setNaJustificationByItem] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setAssessmentText(surgicalCase.professionalPreOpAssessment ?? '');
  }, [surgicalCase.id, surgicalCase.professionalPreOpAssessment]);

  const pending = computePreOpPendingSummary(surgicalCase);

  const handleStatusChange = async (
    itemId: string,
    nextStatus: PreOpChecklistItemStatus
  ) => {
    const just = naJustificationByItem[itemId] ?? '';
    if (nextStatus === 'nao_aplicavel' && just.trim().length < 3) {
      showToast(
        'error',
        'Informe a justificativa ao lado do item antes de marcá-lo como "Não aplicável".'
      );
      return;
    }

    const res = await surgeryService.updateChecklistItem({
      caseId: surgicalCase.id,
      itemId,
      status: nextStatus,
      checkedByProfessionalId: activeProfessional?.id,
      checkedByName: activeProfessional?.name,
      notApplicableJustification: nextStatus === 'nao_aplicavel' ? just : undefined,
    });
    if (!res.ok) {
      showToast('error', res.error ?? 'Erro ao atualizar item do checklist.');
      return;
    }
    await onRefresh();
    showToast('success', 'Item de conferência atualizado.');
  };

  const handleAddCustomItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDescription.trim()) return;
    setSaving(true);
    try {
      const res = await surgeryService.addCustomChecklistItem({
        caseId: surgicalCase.id,
        category: newCategory,
        description: newDescription,
      });
      if (!res.ok) {
        showToast('error', res.error ?? 'Erro ao incluir item.');
        return;
      }
      setNewDescription('');
      await onRefresh();
      showToast('success', 'Item personalizado incluído como pendente.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAssessment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProfessional) return;
    setSaving(true);
    try {
      const res = await surgeryService.saveProfessionalPreOpAssessment({
        caseId: surgicalCase.id,
        professionalId: activeProfessional.id,
        assessmentText,
      });
      if (!res.ok) {
        showToast('error', res.error ?? 'Erro ao salvar avaliação pré-operatória.');
        return;
      }
      await onRefresh();
      showToast('success', 'Avaliação pré-operatória individual salva.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Resumo neutro de pendências — NUNCA apresenta sinal verde de liberação cirúrgica automática */}
      <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex items-start gap-2.5">
          <Info className="w-4 h-4 text-[#24677D] shrink-0 mt-0.5" />
          <div className="text-xs text-[#172B3A]">
            <p className="font-semibold text-[#142D40]">
              Painel de conferência pré-operatória (sem liberação clínica automatizada)
            </p>
            <p className="mt-0.5 text-[#64748B]">{pending.neutralSummaryNote}</p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
          <div className="rounded-md border border-slate-200 bg-[#F4F7FA] p-2.5">
            <p className="text-[11px] text-[#64748B]">Pendências administrativas</p>
            <p className="text-lg font-bold text-[#142D40]">{pending.adminPendingCount}</p>
          </div>
          <div className="rounded-md border border-slate-200 bg-[#F4F7FA] p-2.5">
            <p className="text-[11px] text-[#64748B]">Documentação / consent.</p>
            <p className="text-lg font-bold text-[#142D40]">{pending.docsPendingCount}</p>
          </div>
          <div className="rounded-md border border-slate-200 bg-[#F4F7FA] p-2.5">
            <p className="text-[11px] text-[#64748B]">Exames sem avaliação</p>
            <p className="text-lg font-bold text-[#142D40]">{pending.examsPendingCount}</p>
          </div>
          <div className="rounded-md border border-slate-200 bg-[#F4F7FA] p-2.5">
            <p className="text-[11px] text-[#64748B]">Conferências clínicas s/ reg.</p>
            <p className="text-lg font-bold text-[#142D40]">
              {pending.unrecordedClinicalChecksCount}
            </p>
          </div>
        </div>
      </div>

      {/* Checklist de conferência */}
      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[#142D40] flex items-center gap-2">
            <CheckSquare className="w-4 h-4 text-[#24677D]" />
            Checklist pré-operatório personalizável ({pending.checkedChecklistItems}/
            {pending.totalChecklistItems} conferidos)
          </h3>
        </div>
        <div className="divide-y divide-slate-100">
          {surgicalCase.preOpChecklist.map((item) => (
            <div
              key={item.id}
              className="p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                    {PREOP_CHECKLIST_CATEGORY_LABELS[item.category]}
                  </span>
                  <span className="text-xs font-medium text-[#172B3A]">{item.description}</span>
                </div>
                {item.checkedAt && (
                  <p className="mt-1 text-[11px] text-[#64748B]">
                    Registrado como "{PREOP_CHECKLIST_STATUS_LABELS[item.status]}" por{' '}
                    {item.checkedByName ?? 'Profissional'} em {formatIsoDateBR(item.checkedAt.slice(0, 10))}
                    {item.notApplicableJustification
                      ? ` — Justificativa: ${item.notApplicableJustification}`
                      : ''}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <input
                  type="text"
                  value={naJustificationByItem[item.id] ?? item.notApplicableJustification ?? ''}
                  onChange={(e) =>
                    setNaJustificationByItem((prev) => ({ ...prev, [item.id]: e.target.value }))
                  }
                  placeholder="Justificativa (se Não aplicável)"
                  className="w-48 rounded border border-slate-300 px-2 py-1 text-xs text-[#172B3A]"
                />
                <select
                  aria-label={`Status do item ${item.description}`}
                  value={item.status}
                  onChange={(e) =>
                    handleStatusChange(item.id, e.target.value as PreOpChecklistItemStatus)
                  }
                  className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-[#172B3A]"
                >
                  <option value="pendente">Pendente</option>
                  <option value="conferido">Conferido</option>
                  <option value="nao_aplicavel">Não aplicável</option>
                </select>
              </div>
            </div>
          ))}
        </div>

        <form
          onSubmit={handleAddCustomItem}
          className="p-3.5 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row gap-2"
        >
          <select
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value as PreOpChecklistCategory)}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-[#172B3A]"
          >
            {CHECKLIST_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {PREOP_CHECKLIST_CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={newDescription}
            onChange={(e) => setNewDescription(e.target.value)}
            placeholder="Adicionar item personalizado de conferência pré-operatória..."
            className="flex-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-[#172B3A]"
          />
          <Button type="submit" size="sm" disabled={saving || !newDescription.trim()}>
            <Plus className="w-3.5 h-3.5" />
            Adicionar item
          </Button>
        </form>
      </div>

      {/* Avaliação pré-operatória individual registrada pelo profissional */}
      <form
        onSubmit={handleSaveAssessment}
        className="rounded-lg border border-slate-200 bg-white p-4 space-y-3"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[#142D40] flex items-center gap-2">
            <Stethoscope className="w-4 h-4 text-[#24677D]" />
            Avaliação pré-operatória individual do profissional
          </h3>
          <Button type="submit" size="sm" disabled={saving}>
            <Save className="w-3.5 h-3.5" />
            Salvar avaliação
          </Button>
        </div>
        <textarea
          rows={3}
          value={assessmentText}
          onChange={(e) => setAssessmentText(e.target.value)}
          placeholder="Registre a síntese da avaliação pré-operatória individual realizada pelo profissional responsável..."
          className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-[#172B3A]"
        />
        {surgicalCase.professionalPreOpAssessmentAt && (
          <p className="text-[11px] text-[#64748B]">
            Última atualização registrada em{' '}
            {formatIsoDateBR(surgicalCase.professionalPreOpAssessmentAt.slice(0, 10))}.
          </p>
        )}
      </form>
    </div>
  );
}

export function CaseExamsAndDocumentsTab({
  surgicalCase,
  snapshot,
  onRefresh,
}: {
  surgicalCase: SurgicalCase;
  snapshot: ClinicDataSnapshot;
  onRefresh: () => Promise<void>;
}) {
  const { activeProfessional } = useSession();
  const { showToast } = useToast();

  const [examName, setExamName] = useState('');
  const [requestedDate, setRequestedDate] = useState('');
  const [performedDate, setPerformedDate] = useState('');
  const [status, setStatus] = useState<PreOpExamStatus>('solicitado');
  const [linkedAttachmentId, setLinkedAttachmentId] = useState('');
  const [observations, setObservations] = useState('');
  const [saving, setSaving] = useState(false);

  const patientAttachments = snapshot.clinicalAttachments.filter(
    (a) => a.patientId === surgicalCase.patientId
  );
  const patientDocuments = snapshot.clinicalDocuments.filter(
    (d) => d.patientId === surgicalCase.patientId
  );

  const handleAddExam = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await surgeryService.savePreOpExam(surgicalCase.id, {
        examName,
        requestedDate: requestedDate || undefined,
        performedDate: performedDate || undefined,
        status,
        linkedAttachmentId: linkedAttachmentId || undefined,
        observations: observations || undefined,
        reviewedByProfessionalId: status === 'avaliado' ? activeProfessional?.id : undefined,
        reviewedByName: status === 'avaliado' ? activeProfessional?.name : undefined,
      });
      if (!res.ok) {
        showToast('error', res.error ?? 'Erro ao salvar exame pré-operatório.');
        return;
      }
      setExamName('');
      setRequestedDate('');
      setPerformedDate('');
      setStatus('solicitado');
      setLinkedAttachmentId('');
      setObservations('');
      await onRefresh();
      showToast('success', 'Exame pré-operatório registrado.');
    } finally {
      setSaving(false);
    }
  };

  const handleExamStatusChange = async (examId: string, nextStatus: PreOpExamStatus) => {
    const exam = surgicalCase.preOpExams.find((e) => e.id === examId);
    if (!exam) return;
    const res = await surgeryService.savePreOpExam(surgicalCase.id, {
      ...exam,
      status: nextStatus,
      reviewedByProfessionalId: nextStatus === 'avaliado' ? activeProfessional?.id : undefined,
      reviewedByName: nextStatus === 'avaliado' ? activeProfessional?.name : undefined,
    });
    if (!res.ok) {
      showToast('error', res.error ?? 'Erro ao atualizar status do exame.');
      return;
    }
    await onRefresh();
    showToast('success', 'Status do exame atualizado.');
  };

  const handleToggleDoc = async (docId: string) => {
    const res = await surgeryService.toggleLinkedDocument(surgicalCase.id, docId);
    if (!res.ok) {
      showToast('error', res.error ?? 'Erro ao vincular documento.');
      return;
    }
    await onRefresh();
  };

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
        <div>
          <h3 className="text-sm font-semibold text-[#142D40]">Exames pré-operatórios</h3>
          <p className="text-xs text-[#64748B]">
            Controle administrativo e de revisão profissional dos exames. O sistema não interpreta resultados laboratoriais ou de imagem.
          </p>
        </div>

        {surgicalCase.preOpExams.length === 0 ? (
          <p className="text-xs text-[#64748B] py-2">Nenhum exame pré-operatório cadastrado neste caso.</p>
        ) : (
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
            {surgicalCase.preOpExams.map((ex) => {
              const att = patientAttachments.find((a) => a.id === ex.linkedAttachmentId);
              return (
                <div
                  key={ex.id}
                  className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <p className="font-medium text-[#172B3A]">{ex.examName}</p>
                    <p className="text-[11px] text-[#64748B]">
                      {ex.requestedDate ? `Solicitado: ${formatIsoDateBR(ex.requestedDate)}` : 'Sem data de solicitação'}
                      {ex.performedDate ? ` · Realizado: ${formatIsoDateBR(ex.performedDate)}` : ''}
                      {att ? ` · Anexo: ${att.title}` : ''}
                    </p>
                    {ex.observations && (
                      <p className="text-[11px] text-[#64748B] mt-0.5">{ex.observations}</p>
                    )}
                  </div>
                  <select
                    value={ex.status}
                    onChange={(e) =>
                      handleExamStatusChange(ex.id, e.target.value as PreOpExamStatus)
                    }
                    className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs text-[#172B3A]"
                  >
                    {EXAM_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {PREOP_EXAM_STATUS_LABELS[st]}
                      </option>
                    ))}
                  </select>
                </div>
              );
            })}
          </div>
        )}

        <form onSubmit={handleAddExam} className="pt-3 border-t border-slate-100 space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
            <input
              type="text"
              required
              value={examName}
              onChange={(e) => setExamName(e.target.value)}
              placeholder="Nome do exame (ex.: Tomografia, Hemograma)"
              className="sm:col-span-2 rounded-md border border-slate-300 px-3 py-1.5 text-xs text-[#172B3A]"
            />
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as PreOpExamStatus)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-[#172B3A]"
            >
              {EXAM_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {PREOP_EXAM_STATUS_LABELS[st]}
                </option>
              ))}
            </select>
            <select
              value={linkedAttachmentId}
              onChange={(e) => setLinkedAttachmentId(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-[#172B3A]"
            >
              <option value="">Sem anexo vinculado</option>
              {patientAttachments.map((att) => (
                <option key={att.id} value={att.id}>
                  {att.title}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
            <input
              type="date"
              value={requestedDate}
              onChange={(e) => setRequestedDate(e.target.value)}
              title="Data da solicitação"
              className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs text-[#172B3A]"
            />
            <input
              type="date"
              value={performedDate}
              onChange={(e) => setPerformedDate(e.target.value)}
              title="Data de realização"
              className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs text-[#172B3A]"
            />
            <input
              type="text"
              value={observations}
              onChange={(e) => setObservations(e.target.value)}
              placeholder="Observações (sem diagnóstico automático)"
              className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs text-[#172B3A]"
            />
            <Button type="submit" size="sm" disabled={saving}>
              <Plus className="w-3.5 h-3.5" />
              Registrar exame
            </Button>
          </div>
        </form>
      </div>

      {/* Documentos e consentimentos vinculados ao prontuário */}
      <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[#142D40] flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#24677D]" />
              Documentos clínicos, consentimentos e termos vinculados (demonstrativo)
            </h3>
            <p className="text-xs text-[#64748B] mt-0.5">
              Vínculo administrativo aos documentos e termos de consentimento do paciente.{' '}
              <strong>
                A disponibilidade de um documento nunca implica aptidão cirúrgica, compreensão do paciente ou consentimento verificado
              </strong>
              , nem substitui assinatura válida ou avaliação clínica presencial.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to={`/documentos/galeria?patientId=${encodeURIComponent(surgicalCase.patientId)}`}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-[#172B3A] hover:bg-slate-50 transition-colors"
            >
              Galeria / Exames
            </Link>
            <Link
              to={`/documentos/consentimentos?patientId=${encodeURIComponent(surgicalCase.patientId)}&surgicalCaseId=${encodeURIComponent(surgicalCase.id)}`}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#24677D] bg-[#24677D]/5 px-2.5 py-1.5 text-xs font-medium text-[#142D40] hover:bg-[#24677D]/10 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Novo consentimento para este caso
            </Link>
          </div>
        </div>

        <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900 flex items-start gap-2">
          <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <span>
            Ambiente demonstrativo sem assinatura eletrônica real. Termos de consentimento informado e autorizações independentes (uso de imagem, comunicação, dados) permanecem separados e podem ser revogados individualmente sem apagar o registro original.
          </span>
        </div>

        {patientDocuments.length === 0 ? (
          <p className="text-xs text-[#64748B]">
            Este paciente ainda não possui documentos cadastrados em Prontuários/Documentos.
          </p>
        ) : (
          <div className="space-y-2">
            {patientDocuments.map((doc) => {
              const linked = surgicalCase.linkedDocumentIds.includes(doc.id);
              const isConsent = doc.category === 'informed_consent';
              const isRevoked = Boolean(doc.revokedAt);
              return (
                <div
                  key={doc.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 p-2.5 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="font-medium text-[#172B3A]">{doc.title}</p>
                      {isConsent && (
                        <span className="inline-flex items-center rounded bg-[#24677D]/10 px-1.5 py-0.5 text-[10px] font-medium text-[#142D40]">
                          Consentimento informado
                        </span>
                      )}
                      {isRevoked && (
                        <span className="inline-flex items-center rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-medium text-rose-800">
                          Revogado
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#64748B]">
                      Tipo: {doc.subtype ?? doc.documentType} · Situação:{' '}
                      {doc.status === 'finalized' ? 'Finalizado' : 'Rascunho'}
                      {isRevoked ? ' · Revogação registrada separadamente' : ''}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant={linked ? 'primary' : 'secondary'}
                    onClick={() => handleToggleDoc(doc.id)}
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    {linked ? 'Vinculado' : 'Vincular ao caso'}
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
