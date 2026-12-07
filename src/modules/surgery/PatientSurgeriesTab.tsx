import React, { useState } from 'react';
import { ExternalLink, Plus, Scissors } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '@/src/components/ui/Button';
import {
  SURGICAL_STATUS_BADGE_CLASSES,
  SURGICAL_STATUS_LABELS,
} from '@/src/domain/surgery/surgicalCaseRules';
import { formatIsoDateBR } from '@/src/lib/date';
import type { ClinicDataSnapshot, Patient } from '@/src/types/models';
import { SurgeryCaseFormModal } from './SurgeryCaseFormModal';

export function PatientSurgeriesTab({
  patient,
  snapshot,
}: {
  patient: Patient;
  snapshot: ClinicDataSnapshot;
}) {
  const navigate = useNavigate();
  const [modalOpen, setModalOpen] = useState(false);

  const patientCases = (snapshot.surgicalCases ?? [])
    .filter((c) => c.patientId === patient.id)
    .sort((a, b) => (b.plannedDate ?? b.createdAt).localeCompare(a.plannedDate ?? a.createdAt));

  const profById = new Map(snapshot.professionals.map((p) => [p.id, p.name]));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-[#142D40] flex items-center gap-2">
            <Scissors className="w-4 h-4 text-[#24677D]" />
            Casos cirúrgicos de {patient.fullName}
          </h3>
          <p className="text-xs text-[#64748B]">
            Exibição estritamente vinculada a este paciente, integrada ao prontuário e agenda.
          </p>
        </div>
        <Button size="sm" onClick={() => setModalOpen(true)}>
          <Plus className="w-3.5 h-3.5" />
          Novo caso cirúrgico
        </Button>
      </div>

      {patientCases.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-[#64748B]">
          Nenhum caso cirúrgico registrado para este paciente até o momento.
        </div>
      ) : (
        <div className="space-y-2.5">
          {patientCases.map((c) => {
            const matCount = (snapshot.surgicalMaterialItems ?? []).filter(
              (m) => m.surgicalCaseId === c.id
            ).length;
            const recCount = (snapshot.surgicalOperativeRecords ?? []).filter(
              (r) => r.surgicalCaseId === c.id
            ).length;
            const compCount = (snapshot.postOpComplications ?? []).filter(
              (comp) =>
                comp.surgicalCaseId === c.id &&
                comp.status !== 'resolvida_registro_profissional'
            ).length;

            return (
              <div
                key={c.id}
                className="rounded-lg border border-slate-200 bg-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-[#142D40]">{c.code}</span>
                    <span className="text-sm font-semibold text-[#172B3A]">
                      {c.primaryProcedureNameSnapshot}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                        SURGICAL_STATUS_BADGE_CLASSES[c.status]
                      }`}
                    >
                      {SURGICAL_STATUS_LABELS[c.status]}
                    </span>
                  </div>
                  <p className="text-xs text-[#64748B]">
                    {c.plannedDate ? formatIsoDateBR(c.plannedDate) : 'Sem data prevista'} ·{' '}
                    {c.locationName} · {profById.get(c.responsibleProfessionalId) ?? '—'}
                  </p>
                  <p className="text-[11px] text-[#64748B]">
                    Registros transoperatórios: {recCount} · Materiais/implantes: {matCount} ·
                    Intercorrências ativas: {compCount}
                  </p>
                </div>
                <Link
                  to={`/cirurgias/caso/${c.id}`}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#24677D] hover:underline whitespace-nowrap"
                >
                  Abrir caso cirúrgico <ExternalLink className="w-3.5 h-3.5" />
                </Link>
              </div>
            );
          })}
        </div>
      )}

      <SurgeryCaseFormModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        defaultPatientId={patient.id}
        onSaved={(created) => navigate(`/cirurgias/caso/${created.id}`)}
      />
    </div>
  );
}
