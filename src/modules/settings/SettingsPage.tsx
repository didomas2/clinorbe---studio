import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Download,
  FileJson,
  History,
  RotateCcw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Upload,
  UserCog,
} from 'lucide-react';
import { BRAND_CONFIG } from '@/shared/brand';
import { APP_VERSION_LABEL } from '@/shared/version';
import { useSession } from '@/src/app/SessionContext';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import { InputField, SelectField } from '@/src/components/ui/FormFields';
import { Modal } from '@/src/components/ui/Modal';
import { useClinicData } from '@/src/hooks/useClinicData';
import { AVAILABLE_TIMEZONES, DEFAULT_LOCALE_CONFIG } from '@/src/lib/locale';
import { getPersistenceModeLabel, isBackendPersistenceMode } from '@/src/lib/persistenceMode';
import {
  ClinicSettingsInput,
  DemoBackupSummary,
  ProfessionalSettingsInput,
  SafetyBackupSummary,
  clinicService,
} from '@/src/services/clinicService';
import { ClinicalTemplatesSection } from './ClinicalTemplatesSection';
import { ProcedureCatalogSection } from './ProcedureCatalogSection';
import { ProfessionalAvailabilitySection } from './ProfessionalAvailabilitySection';
import { UserPermissionsManagementSection } from './UserPermissionsManagementSection';
import { UserPreferencesSection } from './UserPreferencesSection';

export function SettingsPage() {
  const { snapshot, refresh, resetDemoData } = useClinicData();
  const { activeProfessional, effectivePermissions } = useSession();
  const { showToast } = useToast();
  const backendMode = isBackendPersistenceMode();

  const [clinicForm, setClinicForm] = useState<ClinicSettingsInput>({
    name: '',
    tradeName: '',
    phone: '',
    email: '',
    address: '',
    businessHours: '',
    timezone: DEFAULT_LOCALE_CONFIG.defaultTimezone,
  });

  const [selectedProfId, setSelectedProfId] = useState<string>('');
  const [profForm, setProfForm] = useState<ProfessionalSettingsInput>({
    name: '',
    category: '',
    specialty: '',
    council: '',
    registrationNumber: '',
    phone: '',
    email: '',
  });

  const [savingClinic, setSavingClinic] = useState(false);
  const [savingProf, setSavingProf] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [resetting, setResetting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [exportingBackup, setExportingBackup] = useState(false);
  const [includeBackupBinaries, setIncludeBackupBinaries] = useState(true);
  const [pendingImport, setPendingImport] = useState<{
    rawText: string;
    summary: DemoBackupSummary;
    expectedStoreFingerprint?: string;
  } | null>(null);
  const [importingBackup, setImportingBackup] = useState(false);

  const [safetyBackup, setSafetyBackup] = useState<SafetyBackupSummary | null>(null);
  const [confirmRollbackOpen, setConfirmRollbackOpen] = useState(false);
  const [rollingBack, setRollingBack] = useState(false);

  const refreshSafetyBackup = useCallback(async () => {
    if (backendMode) {
      setSafetyBackup(null);
      return;
    }
    const res = await clinicService.getSafetyBackupSummary();
    if (res.ok) {
      setSafetyBackup(res.data ?? null);
    }
  }, [backendMode]);

  useEffect(() => {
    void refreshSafetyBackup();
  }, [refreshSafetyBackup, snapshot]);

  useEffect(() => {
    if (!snapshot) return;
    setClinicForm({
      name: snapshot.clinic.name,
      tradeName: snapshot.clinic.tradeName,
      phone: snapshot.clinic.phone,
      email: snapshot.clinic.email,
      address: snapshot.clinic.address,
      businessHours: snapshot.clinic.businessHours,
      timezone: snapshot.clinic.timezone,
    });
  }, [snapshot]);

  useEffect(() => {
    if (!snapshot) return;
    const targetId =
      selectedProfId && snapshot.professionals.some((p) => p.id === selectedProfId)
        ? selectedProfId
        : activeProfessional?.id ?? snapshot.professionals[0]?.id ?? '';
    if (targetId !== selectedProfId) {
      setSelectedProfId(targetId);
    }
    const prof = snapshot.professionals.find((p) => p.id === targetId);
    if (prof) {
      setProfForm({
        name: prof.name,
        category: prof.category,
        specialty: prof.specialty,
        council: prof.council,
        registrationNumber: prof.registrationNumber,
        phone: prof.phone,
        email: prof.email,
      });
    }
  }, [snapshot, activeProfessional, selectedProfId]);

  if (!snapshot) return null;

  const canManageBackup =
    !backendMode &&
    (effectivePermissions.includes('data.export') ||
      effectivePermissions.includes('organization.manage') ||
      effectivePermissions.includes('permissions.manage'));

  const handleSaveClinic = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingClinic(true);
    const res = await clinicService.updateClinicSettings(snapshot.clinic.id, clinicForm);
    setSavingClinic(false);

    if (!res.ok) {
      showToast({
        variant: 'error',
        title: 'Erro ao salvar clínica',
        description: res.error,
      });
      return;
    }

    await refresh();
    showToast({
      variant: 'success',
      title: 'Configurações da clínica salvas',
      description: 'As alterações já estão refletidas na barra superior e na agenda.',
    });
  };

  const handleSaveProfessional = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProfId) return;
    setSavingProf(true);
    const res = await clinicService.updateProfessionalSettings(selectedProfId, profForm);
    setSavingProf(false);

    if (!res.ok) {
      showToast({
        variant: 'error',
        title: 'Erro ao salvar profissional',
        description: res.error,
      });
      return;
    }

    await refresh();
    showToast({
      variant: 'success',
      title: 'Dados do profissional atualizados',
      description: `${profForm.name} atualizado com sucesso.`,
    });
  };

  const handleConfirmReset = async () => {
    setResetting(true);
    const ok = await resetDemoData();
    setResetting(false);
    setConfirmResetOpen(false);
    await refreshSafetyBackup();
    if (ok) {
      showToast({
        variant: 'info',
        title: 'Dados demonstrativos restaurados',
        description: 'O conjunto inicial de 20 pacientes e agendamentos fictícios foi recarregado.',
      });
    } else {
      showToast({
        variant: 'error',
        title: 'Falha ao restaurar dados',
        description: backendMode
          ? 'Restauração local desabilitada no modo backend.'
          : 'Verifique as permissões de armazenamento local do navegador.',
      });
    }
  };

  const handleExportBackup = async () => {
    setExportingBackup(true);
    const res = await clinicService.exportDemoBackup({
      includeAttachmentBinaries: includeBackupBinaries,
      effectivePermissions,
    });
    setExportingBackup(false);
    if (!res.ok || !res.data) {
      showToast({
        variant: 'error',
        title: 'Falha ao exportar backup',
        description: res.error,
      });
      return;
    }

    const blob = new Blob([res.data.jsonString], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = res.data.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);

    showToast({
      variant: 'success',
      title: 'Backup JSON demonstrativo exportado',
      description: `${res.data.summary.backupCompletenessLabel ?? 'Metadados exportados.'} Integridade SHA-256 gravada (${res.data.summary.patientsCount} paciente(s), ${res.data.summary.appointmentsCount} agendamento(s)).`,
    });
  };

  const handleBackupFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const validation = clinicService.validateDemoBackupPayload(text);
      if (!validation.ok || !validation.data) {
        showToast({
          variant: 'error',
          title: 'Arquivo de backup rejeitado',
          description: validation.error,
        });
        return;
      }
      const fpRes = await clinicService.computeCurrentStoreFingerprint();
      setPendingImport({
        rawText: text,
        summary: validation.data.summary,
        expectedStoreFingerprint: fpRes.ok ? fpRes.data : undefined,
      });
    } catch {
      showToast({
        variant: 'error',
        title: 'Erro ao ler arquivo',
        description: 'Não foi possível ler o arquivo JSON selecionado.',
      });
    }
  };

  const handleConfirmImportBackup = async () => {
    if (!pendingImport) return;
    setImportingBackup(true);
    const res = await clinicService.importDemoBackup(pendingImport.rawText, {
      effectivePermissions,
      expectedStoreFingerprint: pendingImport.expectedStoreFingerprint,
    });
    setImportingBackup(false);
    setPendingImport(null);

    if (!res.ok || !res.data) {
      showToast({
        variant: 'error',
        title: 'Importação não concluída',
        description: res.error,
      });
      return;
    }

    await refresh();
    await refreshSafetyBackup();
    showToast({
      variant: 'success',
      title: 'Backup JSON restaurado com sucesso',
      description: `${res.data.summary.patientsCount} paciente(s) e ${res.data.summary.appointmentsCount} agendamento(s) carregados. Cópia de segurança prévia disponível para rollback.`,
    });
  };

  const handleConfirmRollback = async () => {
    setRollingBack(true);
    const res = await clinicService.rollbackToSafetyBackup({ effectivePermissions });
    setRollingBack(false);
    setConfirmRollbackOpen(false);

    if (!res.ok || !res.data) {
      showToast({
        variant: 'error',
        title: 'Não foi possível reverter restauração',
        description: res.error,
      });
      return;
    }

    await refresh();
    await refreshSafetyBackup();
    showToast({
      variant: 'success',
      title: 'Restauração revertida (rollback concluído)',
      description: `Estado anterior (${res.data.restoredFrom.patientsCount} paciente(s), ${res.data.restoredFrom.appointmentsCount} agendamento(s)) recuperado com integridade verificada.`,
    });
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-xl sm:text-2xl font-semibold text-[#142D40] tracking-tight">
          Configurações
        </h1>
        <p className="text-xs sm:text-sm text-[#64748B] mt-0.5">
          {BRAND_CONFIG.productName} — {BRAND_CONFIG.descriptor} · Parâmetros da clínica
          demonstrativa, cadastro do profissional e manutenção de dados fictícios
        </p>
      </div>

      {/* Section 1: Clinic */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
        <div className="flex items-center gap-2.5 pb-4 border-b border-slate-100">
          <Building2 className="w-4 h-4 text-[#24677D]" />
          <div>
            <h2 className="text-base font-semibold text-[#172B3A]">Clínica</h2>
            <p className="text-xs text-[#64748B]">
              Localização configurada: Idioma {snapshot.clinic.locale} · Moeda{' '}
              {snapshot.clinic.currency}
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveClinic} className="mt-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <InputField
              id="clinic-name"
              label="Nome da clínica"
              required
              value={clinicForm.name}
              onChange={(e) => setClinicForm({ ...clinicForm, name: e.target.value })}
            />
            <InputField
              id="clinic-tradeName"
              label="Nome fantasia"
              required
              value={clinicForm.tradeName}
              onChange={(e) => setClinicForm({ ...clinicForm, tradeName: e.target.value })}
            />
            <InputField
              id="clinic-phone"
              label="Telefone"
              value={clinicForm.phone}
              onChange={(e) => setClinicForm({ ...clinicForm, phone: e.target.value })}
            />
            <InputField
              id="clinic-email"
              label="E-mail"
              type="email"
              value={clinicForm.email}
              onChange={(e) => setClinicForm({ ...clinicForm, email: e.target.value })}
            />
            <div className="sm:col-span-2">
              <InputField
                id="clinic-address"
                label="Endereço"
                value={clinicForm.address}
                onChange={(e) => setClinicForm({ ...clinicForm, address: e.target.value })}
              />
            </div>
            <InputField
              id="clinic-hours"
              label="Horário de funcionamento"
              value={clinicForm.businessHours}
              onChange={(e) => setClinicForm({ ...clinicForm, businessHours: e.target.value })}
            />
            <SelectField
              id="clinic-timezone"
              label="Fuso horário"
              value={clinicForm.timezone}
              onChange={(e) => setClinicForm({ ...clinicForm, timezone: e.target.value })}
            >
              {AVAILABLE_TIMEZONES.map((tz) => (
                <option key={tz.value} value={tz.value}>
                  {tz.label}
                </option>
              ))}
            </SelectField>
          </div>

          <div className="flex justify-end pt-3 border-t border-slate-100">
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={savingClinic}
              icon={<Save className="w-3.5 h-3.5" />}
            >
              {savingClinic ? 'Salvando...' : 'Salvar configurações da clínica'}
            </Button>
          </div>
        </form>
      </section>

      {/* Section 2: Professional */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <UserCog className="w-4 h-4 text-[#24677D]" />
            <div>
              <h2 className="text-base font-semibold text-[#172B3A]">Profissional</h2>
              <p className="text-xs text-[#64748B]">
                Edite os dados fictícios do profissional demonstrativo selecionado
              </p>
            </div>
          </div>

          <select
            aria-label="Selecionar profissional para edição"
            value={selectedProfId}
            onChange={(e) => setSelectedProfId(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#24677D]/25 focus:border-[#24677D]"
          >
            {snapshot.professionals.map((prof) => (
              <option key={prof.id} value={prof.id}>
                {prof.name} ({prof.category})
              </option>
            ))}
          </select>
        </div>

        <form onSubmit={handleSaveProfessional} className="mt-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <InputField
                id="prof-name"
                label="Nome do profissional"
                required
                value={profForm.name}
                onChange={(e) => setProfForm({ ...profForm, name: e.target.value })}
              />
            </div>
            <InputField
              id="prof-category"
              label="Categoria profissional"
              required
              value={profForm.category}
              onChange={(e) => setProfForm({ ...profForm, category: e.target.value })}
            />
            <InputField
              id="prof-specialty"
              label="Especialidade"
              required
              value={profForm.specialty}
              onChange={(e) => setProfForm({ ...profForm, specialty: e.target.value })}
            />
            <InputField
              id="prof-council"
              label="Conselho profissional"
              value={profForm.council}
              onChange={(e) => setProfForm({ ...profForm, council: e.target.value })}
            />
            <InputField
              id="prof-reg"
              label="Número de registro fictício"
              value={profForm.registrationNumber}
              onChange={(e) =>
                setProfForm({ ...profForm, registrationNumber: e.target.value })
              }
              hint="Utilize apenas identificadores fictícios."
            />
            <InputField
              id="prof-phone"
              label="Telefone"
              value={profForm.phone}
              onChange={(e) => setProfForm({ ...profForm, phone: e.target.value })}
            />
            <InputField
              id="prof-email"
              label="E-mail"
              type="email"
              value={profForm.email}
              onChange={(e) => setProfForm({ ...profForm, email: e.target.value })}
            />
          </div>

          <div className="flex justify-end pt-3 border-t border-slate-100">
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={savingProf}
              icon={<Save className="w-3.5 h-3.5" />}
            >
              {savingProf ? 'Salvando...' : 'Salvar dados do profissional'}
            </Button>
          </div>
        </form>
      </section>

      {/* Section 2B: Professional Availability */}
      <ProfessionalAvailabilitySection
        snapshot={snapshot}
        defaultProfessionalId={selectedProfId}
        onSaved={refresh}
      />

      {/* Section 2C: Procedure Catalog */}
      <ProcedureCatalogSection snapshot={snapshot} onChanged={refresh} />

      {/* Section 2D: Clinical Templates */}
      <ClinicalTemplatesSection snapshot={snapshot} onChanged={refresh} />

      {/* Section 2E: Demo JSON Backup Export / Import / Rollback (I016) */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-2.5">
            <FileJson className="w-4 h-4 text-[#24677D] mt-0.5 shrink-0" />
            <div>
              <h2 className="text-sm font-semibold text-[#172B3A]">
                Backup demonstrativo, validação SHA-256 e recuperação (Exportar / Importar JSON)
              </h2>
              <p className="text-xs text-[#64748B] mt-1 max-w-xl leading-relaxed">
                Exporte ou restaure um arquivo JSON local contendo todos os módulos demonstrativos
                (incluindo execuções clínicas, retiradas externas, documentos, convênios, CRM e
                auditoria). Toda restauração valida integridade estrutural, vínculos cross-tenant e
                grava automaticamente uma cópia de segurança prévia para rollback.
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                Modo de persistência ativo: <strong className="text-[#172B3A]">{getPersistenceModeLabel()}</strong>
              </p>

              {backendMode ? (
                <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                  <span>
                    Separação estrita ativa: backup/restauração de LocalStorage ficam desabilitados
                    no modo backend/produção. Utilize o pipeline transacional da API/CLI para
                    importação no PostgreSQL.
                  </span>
                </div>
              ) : !canManageBackup ? (
                <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-slate-500" />
                  <span>
                    O perfil atual não possui permissão de exportação/administração para operar
                    backups locais.
                  </span>
                </div>
              ) : (
                <label className="mt-2 inline-flex items-center gap-2 text-xs text-[#172B3A]">
                  <input
                    type="checkbox"
                    checked={includeBackupBinaries}
                    onChange={(e) => setIncludeBackupBinaries(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Incluir binários sintéticos de anexos armazenados no IndexedDB (validação SHA-256 na restauração)
                </label>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={(e) => void handleBackupFileSelected(e)}
              className="hidden"
              aria-label="Selecionar arquivo JSON de backup demonstrativo"
            />
            <Button
              variant="secondary"
              size="sm"
              disabled={exportingBackup || !canManageBackup}
              onClick={() => void handleExportBackup()}
              icon={<Download className="w-3.5 h-3.5" />}
            >
              {exportingBackup ? 'Exportando...' : 'Exportar JSON'}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={!canManageBackup}
              onClick={() => fileInputRef.current?.click()}
              icon={<Upload className="w-3.5 h-3.5" />}
            >
              Importar JSON
            </Button>
          </div>
        </div>

        {!backendMode && safetyBackup && (
          <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg bg-slate-50 border border-slate-200 p-3.5">
            <div className="flex items-start gap-2.5">
              <History className="w-4 h-4 text-[#24677D] mt-0.5 shrink-0" />
              <div>
                <p className="text-xs font-semibold text-[#172B3A]">
                  Cópia de segurança prévia disponível para rollback
                </p>
                <p className="text-[11px] text-[#64748B] mt-0.5">
                  Gravada em {new Date(safetyBackup.backedUpAt).toLocaleString('pt-BR')} (esquema{' '}
                  {safetyBackup.previousSchemaVersion}) · {safetyBackup.patientsCount} paciente(s),{' '}
                  {safetyBackup.appointmentsCount} agendamento(s), {safetyBackup.clinicalNotesCount}{' '}
                  evolução(ões) e {safetyBackup.procedureExecutionsCount} execução(ões) clínica(s).
                </p>
              </div>
            </div>
            <Button
              variant="secondary"
              size="sm"
              disabled={!canManageBackup || rollingBack}
              onClick={() => setConfirmRollbackOpen(true)}
              icon={<RotateCcw className="w-3.5 h-3.5" />}
            >
              Reverter restauração
            </Button>
          </div>
        )}
      </section>

      {/* Preferências Individuais por Usuário (Pacote 017) */}
      <UserPreferencesSection snapshot={snapshot} onRefresh={refresh} />

      {/* Gestão de Usuários e Permissões por Clínica */}
      <UserPermissionsManagementSection snapshot={snapshot} onRefresh={refresh} />

      {/* Section 3: Restore Demo Data */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-[#172B3A]">
            Restaurar dados demonstrativos
          </h2>
          <p className="text-xs text-[#64748B] mt-1 max-w-xl leading-relaxed">
            Reinicia o armazenamento local (LocalStorage) do {BRAND_CONFIG.productName} para o
            estado sintético inicial da versão {APP_VERSION_LABEL}. Alterações cadastradas
            manualmente nesta sessão serão substituídas.
          </p>
        </div>

        <Button
          variant="secondary"
          size="sm"
          disabled={backendMode}
          onClick={() => setConfirmResetOpen(true)}
          icon={<RotateCcw className="w-3.5 h-3.5" />}
        >
          Restaurar dados
        </Button>
      </section>

      <ConfirmDialog
        open={confirmResetOpen}
        onClose={() => setConfirmResetOpen(false)}
        onConfirm={() => void handleConfirmReset()}
        title="Restaurar dados demonstrativos?"
        description="Todos os pacientes, agendamentos, anamneses, evoluções, planos de tratamento e configurações editadas localmente serão substituídos pelos dados sintéticos iniciais."
        confirmLabel="Confirmar restauração"
        variant="danger"
        loading={resetting}
      />

      <ConfirmDialog
        open={confirmRollbackOpen}
        onClose={() => setConfirmRollbackOpen(false)}
        onConfirm={() => void handleConfirmRollback()}
        title="Reverter para a cópia de segurança prévia?"
        description={
          safetyBackup
            ? `Esta ação restaurará o estado salvo automaticamente em ${new Date(safetyBackup.backedUpAt).toLocaleString('pt-BR')} (${safetyBackup.patientsCount} paciente(s), ${safetyBackup.appointmentsCount} agendamento(s), ${safetyBackup.clinicalNotesCount} evolução(ões)).`
            : ''
        }
        confirmLabel="Confirmar rollback"
        variant="danger"
        loading={rollingBack}
      />

      {/* Detailed Restoration Preview Modal (I016) */}
      <Modal
        open={Boolean(pendingImport)}
        onClose={() => {
          if (!importingBackup) setPendingImport(null);
        }}
        title="Pré-visualização e confirmação de restauração de backup"
        subtitle="Revise a integridade e os volumes por módulo antes de substituir o estado local."
        size="lg"
      >
        {pendingImport && (
          <div className="space-y-4">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-[#172B3A]">
                    {pendingImport.summary.organizationName} — {pendingImport.summary.clinicName}
                  </p>
                  <p className="text-xs text-[#64748B]">
                    Esquema v{pendingImport.summary.schemaVersion} · App v
                    {pendingImport.summary.appVersion} · Exportado em{' '}
                    {new Date(pendingImport.summary.exportedAt).toLocaleString('pt-BR')}
                  </p>
                </div>
                {pendingImport.summary.checksumStatus === 'verified_sha256' ? (
                  <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Integridade SHA-256 verificada
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    Backup legado (sem hash SHA-256)
                  </span>
                )}
              </div>

              {pendingImport.summary.backupCompletenessLabel && (
                <p className="text-xs text-[#172B3A] flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#24677D] shrink-0" />
                  {pendingImport.summary.backupCompletenessLabel}
                </p>
              )}
            </div>

            <div>
              <p className="text-xs font-semibold text-[#172B3A] uppercase tracking-wider mb-2">
                Registros que serão restaurados por módulo
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                {[
                  { label: 'Pacientes', value: pendingImport.summary.patientsCount },
                  { label: 'Agendamentos', value: pendingImport.summary.appointmentsCount },
                  { label: 'Evoluções', value: pendingImport.summary.clinicalNotesCount },
                  { label: 'Planos clínicos', value: pendingImport.summary.treatmentPlansCount },
                  { label: 'Documentos', value: pendingImport.summary.documentsCount },
                  { label: 'Orçamentos', value: pendingImport.summary.budgetsCount },
                  { label: 'Contas a receber', value: pendingImport.summary.receivablesCount },
                  { label: 'Casos cirúrgicos', value: pendingImport.summary.surgicalCasesCount },
                  { label: 'Itens de estoque', value: pendingImport.summary.inventoryProductsCount },
                  {
                    label: 'Execuções (I009)',
                    value: pendingImport.summary.procedureExecutionsCount,
                  },
                  {
                    label: 'Retiradas externas',
                    value: pendingImport.summary.externalWithdrawalsCount,
                  },
                  { label: 'Guias convênio', value: pendingImport.summary.insuranceGuidesCount },
                  { label: 'Leads CRM', value: pendingImport.summary.crmLeadsCount },
                  { label: 'Locais', value: pendingImport.summary.serviceLocationsCount },
                  { label: 'Auditoria doc.', value: pendingImport.summary.auditEventsCount },
                  { label: 'Organizações', value: pendingImport.summary.organizationsCount },
                ].map((metric) => (
                  <div
                    key={metric.label}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 flex items-center justify-between"
                  >
                    <span className="text-[#64748B] truncate">{metric.label}</span>
                    <span className="font-semibold text-[#172B3A] tabular-nums">{metric.value}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              Antes de substituir o armazenamento local, o {BRAND_CONFIG.productName} gravará uma
              cópia de segurança recuperável do estado atual para permitir rollback imediato caso
              necessário.
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <Button
                variant="secondary"
                size="sm"
                disabled={importingBackup}
                onClick={() => setPendingImport(null)}
              >
                Cancelar
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={importingBackup}
                onClick={() => void handleConfirmImportBackup()}
              >
                {importingBackup ? 'Restaurando...' : 'Confirmar restauração'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
