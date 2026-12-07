import React, { useEffect } from 'react';
import {
  BrowserRouter,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import type { PermissionCode } from '@/shared/authContracts';
import { BRAND_CONFIG } from '@/shared/brand';
import { useSession } from '@/src/app/SessionContext';
import { AppShell } from '@/src/components/layout/AppShell';
import { Button } from '@/src/components/ui/Button';
import { AnalyticsPage } from '@/src/modules/analytics/AnalyticsPage';
import { AppointmentsPage } from '@/src/modules/appointments/AppointmentsPage';
import { DemoLoginPage } from '@/src/modules/auth/DemoLoginPage';
import { ClinicalRecordsPage } from '@/src/modules/clinical-records/ClinicalRecordsPage';
import { CrmPage } from '@/src/modules/crm/CrmPage';
import { DashboardPage } from '@/src/modules/dashboard/DashboardPage';
import { DocumentCenterPage } from '@/src/modules/documents/DocumentCenterPage';
import { FinancePage } from '@/src/modules/finance/FinancePage';
import { InsurancePage } from '@/src/modules/insurance/InsurancePage';
import { InventoryPage } from '@/src/modules/inventory/InventoryPage';
import { PatientProfilePage } from '@/src/modules/patients/PatientProfilePage';
import { PatientsPage } from '@/src/modules/patients/PatientsPage';
import { PlannedModulePage } from '@/src/modules/planned/PlannedModulePage';
import { PricingPage } from '@/src/modules/pricing/PricingPage';
import { SecurityCenterPage } from '@/src/modules/security/SecurityCenterPage';
import { SettingsPage } from '@/src/modules/settings/SettingsPage';
import { SurgeryCaseDetailPage } from '@/src/modules/surgery/SurgeryCaseDetailPage';
import { SurgeryPage } from '@/src/modules/surgery/SurgeryPage';
import { TreatmentPlansPage } from '@/src/modules/treatment-plans/TreatmentPlansPage';
import { OrganizationPage } from '@/src/modules/organization/OrganizationPage';
import { TeamPage } from '@/src/modules/team/TeamPage';

function RequireDemoSession() {
  const { session, sessionReady } = useSession();

  if (!sessionReady) {
    return (
      <div className="min-h-screen bg-[#F4F7FA] flex flex-col items-center justify-center p-4 gap-1 text-center">
        <div className="text-sm font-semibold text-[#142D40]">{BRAND_CONFIG.productName}</div>
        <div className="text-[11px] text-[#24677D]">{BRAND_CONFIG.descriptor}</div>
        <div className="text-xs text-[#64748B] mt-1">Verificando sessão ativa...</div>
      </div>
    );
  }

  if (!session || !session.active) {
    return <Navigate to="/acesso" replace />;
  }

  return <Outlet />;
}

function RequireUiPermission({
  permission,
  anyOf,
  children,
}: {
  permission?: PermissionCode;
  anyOf?: PermissionCode[];
  children: React.ReactElement;
}) {
  const { hasPermission, recordUnauthorizedAccess, authorizationEnvironmentNotice } = useSession();
  const navigate = useNavigate();
  const location = useLocation();

  const allowed = anyOf
    ? anyOf.some((code) => hasPermission(code))
    : permission
      ? hasPermission(permission)
      : true;
  const displayPermission = permission ?? anyOf?.join(' ou ') ?? '';

  useEffect(() => {
    if (!allowed) {
      recordUnauthorizedAccess({
        path: location.pathname,
        requiredPermission: displayPermission || 'restricted',
      });
    }
  }, [allowed, location.pathname, displayPermission, recordUnauthorizedAccess]);

  if (!allowed) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-6 max-w-xl mx-auto mt-8 space-y-3">
        <div className="flex items-center gap-2 text-red-700 font-semibold text-sm">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          Acesso restrito pelo papel organizacional ativo
        </div>
        <p className="text-xs text-[#64748B] leading-relaxed">
          Seu vínculo atual não possui a permissão{' '}
          <code className="font-mono">{displayPermission}</code> necessária para acessar esta rota
          (<code className="font-mono">{location.pathname}</code>).
        </p>
        <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
          {authorizationEnvironmentNotice}
        </p>
        <div className="flex items-center gap-2 pt-2">
          <Button variant="secondary" size="sm" onClick={() => navigate('/')}>
            Voltar ao Dashboard
          </Button>
          <Button variant="primary" size="sm" onClick={() => navigate('/seguranca/permissoes')}>
            Consultar matriz de permissões
          </Button>
        </div>
      </div>
    );
  }

  return children;
}

function PublicDemoRoute() {
  const { session, sessionReady } = useSession();
  if (sessionReady && session?.active) {
    return <Navigate to="/" replace />;
  }
  return <DemoLoginPage />;
}

export function AppRouter() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/acesso" element={<PublicDemoRoute />} />

        <Route element={<RequireDemoSession />}>
          <Route element={<AppShell />}>
            <Route path="/" element={<DashboardPage />} />
            <Route
              path="/agenda"
              element={
                <RequireUiPermission permission="agenda.view">
                  <AppointmentsPage />
                </RequireUiPermission>
              }
            />
            <Route
              path="/pacientes"
              element={
                <RequireUiPermission permission="patients.view">
                  <PatientsPage />
                </RequireUiPermission>
              }
            />
            <Route
              path="/pacientes/:patientId"
              element={
                <RequireUiPermission permission="patients.view">
                  <PatientProfilePage />
                </RequireUiPermission>
              }
            />
            <Route
              path="/prontuarios"
              element={
                <RequireUiPermission permission="clinical_records.view">
                  <ClinicalRecordsPage />
                </RequireUiPermission>
              }
            />
            <Route
              path="/planos-tratamento"
              element={
                <RequireUiPermission anyOf={['clinical_records.view', 'finance.manage_budgets']}>
                  <TreatmentPlansPage />
                </RequireUiPermission>
              }
            />
            <Route
              path="/cirurgias"
              element={
                <RequireUiPermission anyOf={['clinical_records.view', 'agenda.view']}>
                  <SurgeryPage />
                </RequireUiPermission>
              }
            />
            <Route
              path="/cirurgias/caso/:caseId"
              element={
                <RequireUiPermission anyOf={['clinical_records.view', 'agenda.view']}>
                  <SurgeryCaseDetailPage />
                </RequireUiPermission>
              }
            />
            <Route
              path="/cirurgias/:tab"
              element={
                <RequireUiPermission anyOf={['clinical_records.view', 'agenda.view']}>
                  <SurgeryPage />
                </RequireUiPermission>
              }
            />
            <Route
              path="/financeiro"
              element={
                <RequireUiPermission permission="finance.view">
                  <FinancePage />
                </RequireUiPermission>
              }
            />
            <Route
              path="/financeiro/:tab"
              element={
                <RequireUiPermission permission="finance.view">
                  <FinancePage />
                </RequireUiPermission>
              }
            />
            <Route
              path="/precificacao"
              element={
                <RequireUiPermission permission="pricing.view">
                  <PricingPage />
                </RequireUiPermission>
              }
            />
            <Route
              path="/precificacao/:tab"
              element={
                <RequireUiPermission permission="pricing.view">
                  <PricingPage />
                </RequireUiPermission>
              }
            />
            <Route
              path="/estoque"
              element={
                <RequireUiPermission permission="inventory.manage">
                  <InventoryPage />
                </RequireUiPermission>
              }
            />
            <Route
              path="/estoque/:tab"
              element={
                <RequireUiPermission permission="inventory.manage">
                  <InventoryPage />
                </RequireUiPermission>
              }
            />
            <Route
              path="/crm"
              element={
                <RequireUiPermission permission="crm.manage">
                  <CrmPage />
                </RequireUiPermission>
              }
            />
            <Route
              path="/crm/:tab"
              element={
                <RequireUiPermission permission="crm.manage">
                  <CrmPage />
                </RequireUiPermission>
              }
            />
            <Route
              path="/convenios"
              element={
                <RequireUiPermission permission="insurance.reports.view">
                  <InsurancePage />
                </RequireUiPermission>
              }
            />
            <Route
              path="/convenios/:tab"
              element={
                <RequireUiPermission permission="insurance.reports.view">
                  <InsurancePage />
                </RequireUiPermission>
              }
            />
            <Route
              path="/documentos"
              element={
                <RequireUiPermission
                  anyOf={['documents.view', 'documents.contracts.manage', 'documents.templates.manage']}
                >
                  <DocumentCenterPage />
                </RequireUiPermission>
              }
            />
            <Route
              path="/documentos/:tab"
              element={
                <RequireUiPermission
                  anyOf={['documents.view', 'documents.contracts.manage', 'documents.templates.manage']}
                >
                  <DocumentCenterPage />
                </RequireUiPermission>
              }
            />
            <Route path="/modulos/documentos" element={<Navigate to="/documentos" replace />} />
            <Route
              path="/relatorios"
              element={
                <RequireUiPermission permission="pricing.view">
                  <AnalyticsPage />
                </RequireUiPermission>
              }
            />
            <Route
              path="/relatorios/:tab"
              element={
                <RequireUiPermission permission="pricing.view">
                  <AnalyticsPage />
                </RequireUiPermission>
              }
            />
            <Route
              path="/organizacao"
              element={
                <RequireUiPermission permission="units.manage">
                  <OrganizationPage />
                </RequireUiPermission>
              }
            />
            <Route
              path="/organizacao/:tab"
              element={
                <RequireUiPermission permission="units.manage">
                  <OrganizationPage />
                </RequireUiPermission>
              }
            />
            <Route
              path="/equipe"
              element={
                <RequireUiPermission permission="tasks.manage">
                  <TeamPage />
                </RequireUiPermission>
              }
            />
            <Route
              path="/equipe/:tab"
              element={
                <RequireUiPermission permission="tasks.manage">
                  <TeamPage />
                </RequireUiPermission>
              }
            />
            <Route
              path="/seguranca/auditoria"
              element={
                <RequireUiPermission permission="audit.view">
                  <SecurityCenterPage />
                </RequireUiPermission>
              }
            />
            <Route path="/seguranca" element={<SecurityCenterPage />} />
            <Route path="/seguranca/:tab" element={<SecurityCenterPage />} />
            <Route
              path="/configuracoes"
              element={
                <RequireUiPermission anyOf={['users.manage', 'organization.manage']}>
                  <SettingsPage />
                </RequireUiPermission>
              }
            />
            <Route path="/modulos/:moduleId" element={<PlannedModulePage />} />
          </Route>
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
