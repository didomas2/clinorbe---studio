import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, ShieldCheck } from 'lucide-react';
import type { TurnstileAction } from '@/shared/authContracts';

// ============================================================================
// CLINORBE — WIDGET CLOUDFLARE TURNSTILE (MODO MANAGED) (HT-DEV-SEG-001)
// - Carrega o script oficial da Cloudflare SOMENTE quando montado em telas
//   públicas de autenticação no modo backend/produção com Turnstile ativo.
// - Nunca carrega scripts externos no modo `demo_local` nem em rotas internas.
// - Suporta estados: loading, ready, verified, expired, timeout, error e retry.
// - Preserva link oficial de privacidade do Turnstile e acessibilidade pt-BR.
// ============================================================================

export const TURNSTILE_OFFICIAL_SCRIPT_URL =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

export const TURNSTILE_OFFICIAL_PRIVACY_URL =
  'https://www.cloudflare.com/pt-br/turnstile-privacy-policy/';

export type TurnstileWidgetState =
  | 'loading'
  | 'ready'
  | 'verified'
  | 'expired'
  | 'timeout'
  | 'error';

interface CloudflareTurnstileRenderOptions {
  sitekey: string;
  action: TurnstileAction;
  theme?: 'light' | 'dark' | 'auto';
  language?: string;
  size?: 'normal' | 'compact' | 'flexible';
  retry?: 'auto' | 'never';
  'refresh-expired'?: 'auto' | 'manual' | 'never';
  callback?: (token: string) => void;
  'error-callback'?: (errorCode?: string) => void;
  'expired-callback'?: () => void;
  'timeout-callback'?: () => void;
}

interface CloudflareTurnstileApi {
  render: (
    container: HTMLElement,
    options: CloudflareTurnstileRenderOptions
  ) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: CloudflareTurnstileApi;
  }
}

let scriptLoadPromise: Promise<CloudflareTurnstileApi> | null = null;

function loadTurnstileScript(): Promise<CloudflareTurnstileApi> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Ambiente sem DOM disponível para o widget Turnstile.'));
  }

  if (window.turnstile && typeof window.turnstile.render === 'function') {
    return Promise.resolve(window.turnstile);
  }

  if (scriptLoadPromise) {
    return scriptLoadPromise;
  }

  scriptLoadPromise = new Promise<CloudflareTurnstileApi>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${TURNSTILE_OFFICIAL_SCRIPT_URL}"]`
    );

    const onReady = () => {
      if (window.turnstile && typeof window.turnstile.render === 'function') {
        resolve(window.turnstile);
      } else {
        scriptLoadPromise = null;
        reject(new Error('API do Cloudflare Turnstile não inicializou corretamente.'));
      }
    };

    const onError = () => {
      scriptLoadPromise = null;
      reject(new Error('Não foi possível carregar o script de verificação de segurança.'));
    };

    if (existing) {
      if (window.turnstile && typeof window.turnstile.render === 'function') {
        resolve(window.turnstile);
        return;
      }
      existing.addEventListener('load', onReady, { once: true });
      existing.addEventListener('error', onError, { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = TURNSTILE_OFFICIAL_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.setAttribute('data-clinorbe-turnstile', 'true');
    script.addEventListener('load', onReady, { once: true });
    script.addEventListener('error', onError, { once: true });
    document.head.appendChild(script);
  });

  return scriptLoadPromise;
}

export interface TurnstileWidgetProps {
  siteKey: string;
  action: TurnstileAction;
  resetNonce: number;
  privacyPolicyUrl?: string;
  usingOfficialTestKeys?: boolean;
  onTokenChange: (token: string | null) => void;
  onStateChange?: (state: TurnstileWidgetState) => void;
}

export function TurnstileWidget({
  siteKey,
  action,
  resetNonce,
  privacyPolicyUrl = TURNSTILE_OFFICIAL_PRIVACY_URL,
  usingOfficialTestKeys = false,
  onTokenChange,
  onStateChange,
}: TurnstileWidgetProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const onTokenChangeRef = useRef(onTokenChange);
  const onStateChangeRef = useRef(onStateChange);
  onTokenChangeRef.current = onTokenChange;
  onStateChangeRef.current = onStateChange;

  const [widgetState, setWidgetState] = useState<TurnstileWidgetState>('loading');
  const [statusMessage, setStatusMessage] = useState<string>(
    'Carregando verificação de segurança anti-bot...'
  );
  const [reloadAttempt, setReloadAttempt] = useState(0);

  const updateState = useCallback(
    (nextState: TurnstileWidgetState, message: string, token: string | null) => {
      setWidgetState(nextState);
      setStatusMessage(message);
      onTokenChangeRef.current(token);
      onStateChangeRef.current?.(nextState);
    },
    []
  );

  // Renderiza e limpa o widget oficial Managed sempre que siteKey, action ou reloadAttempt mudar
  useEffect(() => {
    let cancelled = false;
    updateState('loading', 'Carregando verificação de segurança anti-bot...', null);

    void loadTurnstileScript()
      .then((api) => {
        if (cancelled || !containerRef.current) return;

        // Garante contêiner limpo antes de renderizar
        containerRef.current.innerHTML = '';

        const widgetId = api.render(containerRef.current, {
          sitekey: siteKey,
          action,
          theme: 'light',
          language: 'pt-BR',
          size: 'flexible',
          retry: 'auto',
          'refresh-expired': 'manual',
          callback: (token: string) => {
            if (cancelled) return;
            updateState('verified', 'Verificação de segurança concluída.', token);
          },
          'expired-callback': () => {
            if (cancelled) return;
            updateState(
              'expired',
              'A verificação de segurança expirou. Clique em "Refazer verificação" para continuar.',
              null
            );
          },
          'timeout-callback': () => {
            if (cancelled) return;
            updateState(
              'timeout',
              'O tempo limite da verificação de segurança foi atingido. Tente novamente.',
              null
            );
          },
          'error-callback': () => {
            if (cancelled) return;
            updateState(
              'error',
              'Não foi possível concluir a verificação de segurança. Clique em "Tentar novamente".',
              null
            );
          },
        });

        widgetIdRef.current = widgetId;
        updateState('ready', 'Conclua a verificação de segurança abaixo para prosseguir.', null);
      })
      .catch(() => {
        if (cancelled) return;
        updateState(
          'error',
          'Falha ao carregar o desafio de segurança. Verifique sua conexão ou política de rede e tente novamente.',
          null
        );
      });

    return () => {
      cancelled = true;
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // Ignora falha de remoção em desmontagem
        }
      }
      widgetIdRef.current = null;
    };
  }, [siteKey, action, reloadAttempt, updateState]);

  // Reinicia automaticamente o token quando o formulário solicita reset (ex.: falha de login/envio)
  const initialResetNonceRef = useRef(resetNonce);
  useEffect(() => {
    if (resetNonce === initialResetNonceRef.current) return;
    initialResetNonceRef.current = resetNonce;

    if (widgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current);
        updateState(
          'ready',
          'Nova verificação de segurança necessária antes de tentar novamente.',
          null
        );
        return;
      } catch {
        // Fallback para recarga completa do widget
      }
    }
    setReloadAttempt((prev) => prev + 1);
  }, [resetNonce, updateState]);

  const handleManualRetry = () => {
    if (widgetIdRef.current && window.turnstile && widgetState !== 'error') {
      try {
        window.turnstile.reset(widgetIdRef.current);
        updateState('ready', 'Verificação reiniciada. Conclua o desafio para continuar.', null);
        return;
      } catch {
        // Fallback para recarga completa
      }
    }
    setReloadAttempt((prev) => prev + 1);
  };

  return (
    <div
      className="rounded-lg border border-slate-200 bg-[#F4F7FA]/70 p-3 space-y-2.5"
      aria-label="Verificação de segurança anti-bot Cloudflare Turnstile"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#142D40]">
          <ShieldCheck className="w-4 h-4 text-[#24677D] shrink-0" />
          <span>Verificação de segurança</span>
          {usingOfficialTestKeys && (
            <span className="text-[10px] font-mono text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded">
              Chave de teste não produtiva
            </span>
          )}
        </div>

        {(widgetState === 'expired' || widgetState === 'timeout' || widgetState === 'error') && (
          <button
            type="button"
            onClick={handleManualRetry}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#24677D] hover:text-[#142D40] hover:underline cursor-pointer focus-visible:outline-2 focus-visible:outline-[#24677D] rounded"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            {widgetState === 'expired' ? 'Refazer verificação' : 'Tentar novamente'}
          </button>
        )}
      </div>

      {/* Contêiner oficial do widget Cloudflare Turnstile (modo Managed) */}
      <div
        ref={containerRef}
        className="min-h-[65px] w-full flex items-center justify-center"
      />

      {/* Estado acessível em pt-BR */}
      <div
        role={widgetState === 'error' || widgetState === 'expired' || widgetState === 'timeout' ? 'alert' : 'status'}
        aria-live="polite"
        className={`flex items-start gap-1.5 text-[11px] leading-relaxed ${
          widgetState === 'verified'
            ? 'text-emerald-800'
            : widgetState === 'error' || widgetState === 'timeout'
              ? 'text-red-700'
              : widgetState === 'expired'
                ? 'text-amber-800'
                : 'text-[#64748B]'
        }`}
      >
        {widgetState === 'loading' && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 mt-0.5" />}
        {widgetState === 'verified' && <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />}
        {(widgetState === 'error' || widgetState === 'expired' || widgetState === 'timeout') && (
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
        )}
        <span>{statusMessage}</span>
      </div>

      <p className="text-[11px] text-[#64748B] leading-relaxed border-t border-slate-200/80 pt-2">
        Protegido por Cloudflare Turnstile contra acessos automatizados. Nenhum dado clínico, senha
        ou e-mail é enviado ao provedor de verificação.{' '}
        <a
          href={privacyPolicyUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[#24677D] font-medium hover:underline"
        >
          Política de privacidade do Turnstile
        </a>
        .
      </p>
    </div>
  );
}
