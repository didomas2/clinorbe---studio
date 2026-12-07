import React, { useEffect, useMemo, useState } from 'react';
import { APP_VERSION_LABEL } from '@/shared/version';
import { ModuleBackendUnavailableBanner } from '@/src/components/ui/ModuleBackendUnavailableBanner';
import { Link, useSearchParams } from 'react-router-dom';
import { Search, FileHeart, ExternalLink, ShieldAlert } from 'lucide-react';
import { EmptyState } from '@/src/components/ui/EmptyState';
import {
  PatientCompletenessIndicator,
  PatientStatusIndicator,
} from '@/src/components/ui/StatusText';
import { evaluatePatientRegistrationCompleteness } from '@/src/domain/patientValidation';
import { useClinicData } from '@/src/hooks/useClinicData';
import { calculateAgeFromBirthDate } from '@/src/lib/date';
import { ClinicalWorkspaceArea, SharedClinicalWorkspace } from './SharedClinicalWorkspace';

export function ClinicalRecordsPage() {
  const { snapshot } = useClinicData();
  const [searchParams] = useSearchParams();
  const patientIdParam = searchParams.get('patientId') ?? '';
  const appointmentIdParam = searchParams.get('appointmentId') ?? '';
  const areaParam = searchParams.get('area') as ClinicalWorkspaceArea | null;
  const [search, setSearch] = useState('');
  const [selectedPatientId, setSelectedPatientId] = useState<string>(patientIdParam);

  const sortedPatients = useMemo(() => {
    if (!snapshot) return [];
    const term = search.trim().toLowerCase();
    return snapshot.patients
      .filter((p) => {
        if (!term) return true;
        return (
          p.fullName.toLowerCase().includes(term) ||
          p.internalCode.toLowerCase().includes(term) ||
          p.phone.toLowerCase().includes(term)
        );
      })
      .sort((a, b) => a.fullName.localeCompare(b.fullName, 'pt-BR'));
  }, [snapshot, search]);

  useEffect(() => {
    if (!snapshot) return;
    if (patientIdParam && snapshot.patients.some((p) => p.id === patientIdParam)) {
      setSelectedPatientId(patientIdParam);
      return;
    }
    if (!selectedPatientId && sortedPatients.length > 0) {
      setSelectedPatientId(sortedPatients[0].id);
    }
  }, [snapshot, patientIdParam, selectedPatientId, sortedPatients]);

  if (!snapshot) return null;

  const selectedPatient = snapshot.patients.find((p) => p.id === selectedPatientId) ?? null;
  const selectedAge = selectedPatient
    ? calculateAgeFromBirthDate(selectedPatient.birthDate)
    : null;
  const verifiedEncounterAppointment =
    selectedPatient && appointmentIdParam
      ? snapshot.appointments.find(
          (a) =>
            a.id === appointmentIdParam &&
            a.patientId === selectedPatient.id &&
            a.organizationId === snapshot.selectedOrganizationId &&
            a.clinicId === snapshot.selectedClinicId &&
            a.status !== 'cancelado'
        ) ?? null
      : null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold text-[#142D40] tracking-tight">
            Prontuários
          </h1>
          <p className="text-xs sm:text-sm text-[#64748B] mt-0.5">
            Prontuário eletrônico demonstrativo modular integrado ao perfil do paciente
          </p>
        </div>
      </div>

      <ModuleBackendUnavailableBanner moduleName="Prontuário Eletrônico (UI)" />

      {/* Scope Notice */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex items-start gap-2.5 text-xs text-[#64748B]">
        <ShieldAlert className="w-4 h-4 text-[#24677D] shrink-0 mt-0.5" />
        <span>
          <strong className="text-[#172B3A]">Prontuário demonstrativo ({APP_VERSION_LABEL}):</strong> Utilize
          exclusivamente dados fictícios. Registros finalizados permanecem imutáveis pela interface,
          sem assinatura digital, sem diagnósticos automatizados e sem validade clínica ou legal.
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Patient Selector Column */}
        <aside className="lg:col-span-3 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 space-y-3">
            <h2 className="text-xs font-semibold text-[#172B3A]">Selecionar paciente</h2>
            <div className="relative">
              <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label="Pesquisar paciente no prontuário"
                placeholder="Nome, código ou telefone..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-9 w-full pl-9 pr-3 rounded-lg border border-slate-300 bg-white text-xs text-[#172B3A] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#24677D]/25 focus:border-[#24677D]"
              />
            </div>
          </div>

          <div className="max-h-[420px] lg:max-h-[640px] overflow-y-auto divide-y divide-slate-100">
            {sortedPatients.length === 0 ? (
              <p className="p-4 text-xs text-[#64748B] text-center">
                Nenhum paciente encontrado para a pesquisa.
              </p>
            ) : (
              sortedPatients.map((patient) => {
                const isSelected = patient.id === selectedPatient?.id;
                const age = calculateAgeFromBirthDate(patient.birthDate);
                return (
                  <button
                    key={patient.id}
                    type="button"
                    onClick={() => setSelectedPatientId(patient.id)}
                    className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#142D40] text-white'
                        : 'hover:bg-slate-50 text-[#172B3A]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-xs font-mono tabular-nums ${
                          isSelected ? 'text-slate-200' : 'text-[#24677D]'
                        }`}
                      >
                        {patient.internalCode}
                      </span>
                      <span
                        className={`text-[11px] ${
                          isSelected ? 'text-slate-200' : 'text-[#64748B]'
                        }`}
                      >
                        {age?.label ?? 'Idade não informada'}
                      </span>
                    </div>
                    <div className="text-sm font-medium truncate mt-0.5">{patient.fullName}</div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Active Patient Clinical Record */}
        <div className="lg:col-span-9 space-y-5">
          {!selectedPatient ? (
            <EmptyState
              icon={<FileHeart className="w-5 h-5" />}
              title="Selecione um paciente"
              description="Escolha um paciente na lista ao lado para visualizar ou registrar dados no prontuário."
            />
          ) : (
            <>
              {/* Selected Patient Banner */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono tabular-nums text-xs font-semibold text-[#24677D]">
                      {selectedPatient.internalCode}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <PatientStatusIndicator status={selectedPatient.status} />
                    <PatientCompletenessIndicator
                      completeness={evaluatePatientRegistrationCompleteness(selectedPatient).status}
                    />
                  </div>
                  <h2 className="text-lg font-semibold text-[#142D40] mt-1 truncate">
                    {selectedPatient.fullName}
                  </h2>
                  <p className="text-xs text-[#64748B] mt-0.5">
                    Idade: {selectedAge?.label ?? 'Idade não informada'} · Tel.:{' '}
                    <span className="font-mono tabular-nums">{selectedPatient.phone}</span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Link
                    to={`/pacientes/${selectedPatient.id}`}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 text-xs font-medium text-[#172B3A] hover:bg-slate-50 transition-colors"
                  >
                    <span>Perfil completo</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>

              <SharedClinicalWorkspace
                key={`${selectedPatient.id}-${verifiedEncounterAppointment?.id ?? 'free'}`}
                patient={selectedPatient}
                initialArea={
                  areaParam ?? (verifiedEncounterAppointment ? 'evolucoes' : 'resumo')
                }
                encounterAppointment={verifiedEncounterAppointment}
                returnToAgendaUrl="/agenda"
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
