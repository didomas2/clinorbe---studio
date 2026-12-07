import React, { useState } from 'react';
import { Outlet } from 'react-router-dom';
import { AlertCircle } from 'lucide-react';
import { BRAND_CONFIG } from '@/shared/brand';
import { Button } from '@/src/components/ui/Button';
import { useClinicData } from '@/src/hooks/useClinicData';
import { isBackendPersistenceMode } from '@/src/lib/persistenceMode';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';

export function AppShell() {
  const { loading, error, refresh, resetDemoData } = useClinicData();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const backendMode = isBackendPersistenceMode();

  return (
    <div className="min-h-screen flex bg-[#F4F7FA] text-[#172B3A]">
      <Sidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <TopBar onOpenMobileMenu={() => setMobileMenuOpen(true)} />

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1360px] w-full mx-auto">
          {loading ? (
            <div className="space-y-4">
              <div className="text-xs text-[#64748B]">
                Carregando {BRAND_CONFIG.productName} — {BRAND_CONFIG.descriptor}...
              </div>
              <div className="h-8 w-64 bg-slate-200 rounded animate-pulse" />
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((idx) => (
                  <div key={idx} className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
                ))}
              </div>
              <div className="h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />
            </div>
          ) : error ? (
            <div className="bg-white border border-red-200 rounded-xl p-6 max-w-xl">
              <div className="flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-base font-semibold text-[#172B3A]">
                    {backendMode
                      ? 'Falha de comunicação com o servidor backend'
                      : 'Falha ao carregar armazenamento demonstrativo'}
                  </h2>
                  <p className="text-sm text-[#64748B] mt-1">{error}</p>
                  <div className="flex flex-wrap items-center gap-2 mt-4">
                    <Button variant="secondary" size="sm" onClick={() => void refresh()}>
                      Tentar novamente
                    </Button>
                    {!backendMode && (
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => {
                          void resetDemoData();
                        }}
                      >
                        Restaurar dados demonstrativos
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <Outlet />
          )}
        </main>
      </div>
    </div>
  );
}
