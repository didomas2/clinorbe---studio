import React, { useMemo, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  Edit3,
  ShieldCheck,
} from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useSession } from '@/src/app/SessionContext';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import {
  ALLOWED_SURGICAL_STATUS_TRANSITIONS,
  SURGICAL_STATUS_BADGE_CLASSES,
  SURGICAL_STATUS_LABELS,
} from '@/src/domain/surgery/surgicalCaseRules';
import { useClinicData } from '@/src/hooks/useClinicData';
import { surgeryService } from '@/src/services/surgeryService';
import type { SurgicalCaseStatus } from '@/src/types/models';
import { CaseFinanceTab, CaseHistoryTab } from './CaseFinanceAndHistoryTabs';
import {
  CaseMaterialsTraceabilityTab,
  CaseOperativeRecordTab,
} from './CaseOperativeAndMaterialsTabs';
import {
  CasePlanningTab,
  CaseSummaryTab,
  CaseTeamTab,
} from './CasePlanningAndTeamTabs';
import { CasePostOpTab } from './CasePostOpTab';
import {
  CaseExamsAndDocumentsTab,
  CasePreOpChecklistTab,
} from './CasePreOpTabs';
import { SurgeryCaseFormModal } from './SurgeryCaseFormModal';

type CaseTabKey =
  | 'resumo'
  | 'planejamento'
  | 'pre-operatorio'
  | 'equipe'
  | 'exames-documentos'
  | 'materiais'
  | 'registro'
  | 'pos-operatorio'
  | 'financeiro'
  | 'historico';

const CASE_TABS: Array<{ key: CaseTabKey; label: string }> = [
  { key: 'resumo', label: 'Resumo' },
  { key: 'planejamento', label: 'Planejamento' },
  { key: 'pre-operatorio', label: 'Pré-operatório' },
  { key: 'equipe', label: 'Equipe' },
  { key: 'exames-documentos', label: 'Exames e documentos' },
  { key: 'materiais', label: 'Materiais' },
  { key: 'registro', label: 'Registro cirúrgico' },
  { key: 'pos-operatorio', label: 'Pós-operatório' },
  { key: 'financeiro', label: 'Financeiro' },
  { key: 'historico', label: 'Histórico' },
];

export function SurgeryCaseDetailPage() {
  const { caseId } = useParams<{ caseId: string }>();
  const navigate = useNavigate();
  const { snapshot, refresh } = useClinicData();
  const { activeProfessional } = useSession();
  const { showToast } = useToast();

  const [activeTab, setActiveTab] = useState<CaseTabKey>('resumo');
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [pendingClosureConfirm, setPendingClosureConfirm] = useState(false);
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const surgicalCase = useMemo(
    () => (snapshot?.surgicalCases ?? []).find((c) => c.id === caseId),
    [snapshot, caseId]
  );

  if (!snapshot) return null;

  if (!surgicalCase) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center space-y-3">
        <p className="text-base font-semibold text-[#142D40]">Caso cirúrgico não encontrado</p>
        <p className="text-sm text-[#64748B]">
          Verifique o identificador ou retorne à Central Cirúrgica.
        </p>
        <Button onClick={() => navigate('/cirurgias')}>Voltar à Central Cirúrgica</Button>
      </div>
    );
  }

  const patient = snapshot.patients.find((p) => p.id === surgicalCase.patientId);
  const responsibleProf = snapshot.professionals.find(
    (p) => p.id === surgicalCase.responsibleProfessionalId
  );
  const linkedAppointment = surgicalCase.linkedAppointmentId
    ? snapshot.appointments.find((a) => a.id === surgicalCase.linkedAppointmentId)
    : undefined;
  const operativeRecords = (snapshot.surgicalOperativeRecords ?? []).filter(
    (r) => r.surgicalCaseId === surgicalCase.id
  );
  const materials = (snapshot.surgicalMaterialItems ?? []).filter(
    (m) => m.surgicalCaseId === surgicalCase.id
  );
  const followUpPlan = (snapshot.postOpFollowUpPlans ?? []).find(
    (p) => p.surgicalCaseId === surgicalCase.id
  );
  const evolutions = (snapshot.postOpEvolutions ?? []).filter(
    (e) => e.surgicalCaseId === surgicalCase.id
  );
  const complications = (snapshot.postOpComplications ?? []).filter(
    (c) => c.surgicalCaseId === surgicalCase.id
  );
  const contacts = (snapshot.postOpContacts ?? []).filter(
    (c) => c.surgicalCaseId === surgicalCase.id
  );

  const allowedNextStatuses = ALLOWED_SURGICAL_STATUS_TRANSITIONS[surgicalCase.status] ?? [];
  const openComplicationsCount = complications.filter(
    (c) => c.status !== 'resolvida_registro_profissional'
  ).length;

  const executeStatusTransition = async (
    nextStatus: SurgicalCaseStatus,
    explicitClosureConfirmed = false
  ) => {
    setBusy(true);
    try {
      const res = await surgeryService.transitionSurgicalCaseStatus({
        caseId: surgicalCase.id,
        nextStatus,
        changedByProfessionalId: activeProfessional?.id,
        changedByName: activeProfessional?.name,
        explicitClosureConfirmed,
        note: `Alteração de status via página do caso para ${SURGICAL_STATUS_LABELS[nextStatus]}.`,
      });
      if (!res.ok) {
        showToast('error', res.error ?? 'Não foi possível alterar o status do caso.');
        return;
      }
      await refresh();
      showToast('success', `Status atualizado para "${SURGICAL_STATUS_LABELS[nextStatus]}".`);
    } finally {
      setBusy(false);
    }
  };

  const handleStatusSelect = (nextStatus: SurgicalCaseStatus) => {
    if (nextStatus === surgicalCase.status) return;
    if (nextStatus === 'encerrada') {
      setPendingClosureConfirm(true);
      return;
    }
    void executeStatusTransition(nextStatus, false);
  };

  const handleArchive = async () => {
    setBusy(true);
    try {
      const res = await surgeryService.archiveSurgicalCase(surgicalCase.id);
      if (!res.ok) {
        showToast('error', res.error ?? 'Erro ao arquivar caso.');
        return;
      }
      setArchiveConfirmOpen(false);
      await refresh();
      showToast('success', 'Caso cirúrgico arquivado preservando todos os registros clínicos.');
      navigate('/cirurgias');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Cabeçalho do Caso Cirúrgico */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs text-[#64748B]">
              <Link
                to="/cirurgias"
                className="inline-flex items-center gap-1 text-[#24677D] hover:underline font-medium"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Central Cirúrgica
              </Link>
              <span>/</span>
              <span className="font-mono font-semibold text-[#142D40]">{surgicalCase.code}</span>
              {surgicalCase.archived && (
                <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-700 font-medium">
                  Arquivado
                </span>
              )}
            </div>
            <h1 className="text-lg font-bold text-[#142D40]">
              {surgicalCase.primaryProcedureNameSnapshot}
            </h1>
            <p className="text-xs text-[#64748B]">
              Paciente: <strong className="text-[#172B3A]">{patient?.fullName ?? '—'}</strong> ·
              Responsável:{' '}
              <strong className="text-[#172B3A]">{responsibleProf?.name ?? '—'}</strong> ·{' '}
              {surgicalCase.locationName}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`px-2.5 py-1 rounded-full text-xs font-medium border ${
                SURGICAL_STATUS_BADGE_CLASSES[surgicalCase.status]
              }`}
            >
              {SURGICAL_STATUS_LABELS[surgicalCase.status]}
            </span>

            {allowedNextStatuses.length > 0 && !surgicalCase.archived && (
              <select
                aria-label="Alterar status cirúrgico"
                value=""
                disabled={busy}
                onChange={(e) => {
                  if (e.target.value) {
                    handleStatusSelect(e.target.value as SurgicalCaseStatus);
                  }
                }}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-[#172B3A]"
              >
                <option value="">Alterar status...</option>
                {allowedNextStatuses.map((st) => (
                  <option key={st} value={st}>
                    → {SURGICAL_STATUS_LABELS[st]}
                  </option>
                ))}
              </select>
            )}

            <Button size="sm" variant="secondary" onClick={() => setEditModalOpen(true)}>
              <Edit3 className="w-3.5 h-3.5" />
              Editar
            </Button>
            {!surgicalCase.archived && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setArchiveConfirmOpen(true)}
                title="Arquivar preservando histórico clínico"
              >
                <Archive className="w-3.5 h-3.5" />
                Arquivar
              </Button>
            )}
          </div>
        </div>

        {/* Navegação das 10 abas do caso cirúrgico */}
        <div className="flex items-center gap-1 overflow-x-auto pt-2 border-t border-slate-100">
          {CASE_TABS.map((tab) => {
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[#142D40] text-white'
                    : 'text-[#64748B] hover:bg-slate-100 hover:text-[#142D40]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Aviso discreto de ambiente demonstrativo */}
      <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-[11px] text-[#64748B] flex items-center gap-2">
        <ShieldCheck className="w-3.5 h-3.5 text-[#24677D] shrink-0" />
        <span>
          Prontuário e gestão cirúrgica demonstrativos — registros sob responsabilidade exclusiva do profissional; sem diagnóstico automático, prescrição ou assinatura digital legal.
        </span>
      </div>

      {/* Conteúdo da aba ativa */}
      {activeTab === 'resumo' && (
        <CaseSummaryTab
          surgicalCase={surgicalCase}
          patient={patient}
          responsibleProf={responsibleProf}
          linkedAppointment={linkedAppointment}
          operativeRecords={operativeRecords}
          materialsCount={materials.length}
          openComplicationsCount={openComplicationsCount}
          onRefresh={refresh}
          onNavigateTab={(t) => setActiveTab(t as CaseTabKey)}
        />
      )}
      {activeTab === 'planejamento' && (
        <CasePlanningTab surgicalCase={surgicalCase} onRefresh={refresh} />
      )}
      {activeTab === 'pre-operatorio' && (
        <CasePreOpChecklistTab surgicalCase={surgicalCase} onRefresh={refresh} />
      )}
      {activeTab === 'equipe' && (
        <CaseTeamTab surgicalCase={surgicalCase} snapshot={snapshot} onRefresh={refresh} />
      )}
      {activeTab === 'exames-documentos' && (
        <CaseExamsAndDocumentsTab
          surgicalCase={surgicalCase}
          snapshot={snapshot}
          onRefresh={refresh}
        />
      )}
      {activeTab === 'materiais' && (
        <CaseMaterialsTraceabilityTab
          surgicalCase={surgicalCase}
          materials={materials}
          snapshot={snapshot}
          onRefresh={refresh}
        />
      )}
      {activeTab === 'registro' && (
        <CaseOperativeRecordTab
          surgicalCase={surgicalCase}
          operativeRecords={operativeRecords}
          linkedAppointment={linkedAppointment}
          onRefresh={refresh}
        />
      )}
      {activeTab === 'pos-operatorio' && (
        <CasePostOpTab
          surgicalCase={surgicalCase}
          followUpPlan={followUpPlan}
          evolutions={evolutions}
          complications={complications}
          contacts={contacts}
          onRefresh={refresh}
        />
      )}
      {activeTab === 'financeiro' && (
        <CaseFinanceTab
          surgicalCase={surgicalCase}
          materials={materials}
          operativeRecords={operativeRecords}
          linkedAppointment={linkedAppointment}
          snapshot={snapshot}
          onRefresh={refresh}
        />
      )}
      {activeTab === 'historico' && <CaseHistoryTab surgicalCase={surgicalCase} />}

      <SurgeryCaseFormModal
        open={editModalOpen}
        onClose={() => setEditModalOpen(false)}
        editingCase={surgicalCase}
      />

      <ConfirmDialog
        open={pendingClosureConfirm}
        onClose={() => setPendingClosureConfirm(false)}
        onConfirm={() => {
          setPendingClosureConfirm(false);
          void executeStatusTransition('encerrada', true);
        }}
        title="Confirmar encerramento do caso cirúrgico"
        description="O encerramento de um caso cirúrgico exige confirmação explícita do profissional responsável. Confirma a alteração do status para Encerrada?"
        confirmLabel="Confirmar encerramento"
        loading={busy}
      />

      <ConfirmDialog
        open={archiveConfirmOpen}
        onClose={() => setArchiveConfirmOpen(false)}
        onConfirm={handleArchive}
        title="Arquivar caso cirúrgico"
        description="O caso será arquivado na lista operacional preservando integralmente prontuários, registros transoperatórios, rastreabilidade de implantes e evoluções pós-operatórias."
        confirmLabel="Arquivar caso"
        loading={busy}
      />
    </div>
  );
}
