import { useEffect } from 'react';
import { formatBrandBrowserTitle } from '@/shared/brand';
import { APP_VERSION_LABEL } from '@/shared/version';
import { SessionProvider } from '@/src/app/SessionContext';
import { ToastProvider } from '@/src/app/ToastContext';
import { AppRouter } from '@/src/app/AppRouter';
import { ClinicDataProvider } from '@/src/hooks/useClinicData';

export default function App() {
  useEffect(() => {
    document.title = formatBrandBrowserTitle(APP_VERSION_LABEL);
  }, []);

  return (
    <ToastProvider>
      <ClinicDataProvider>
        <SessionProvider>
          <AppRouter />
        </SessionProvider>
      </ClinicDataProvider>
    </ToastProvider>
  );
}
