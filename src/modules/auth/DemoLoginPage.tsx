import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  RefreshCw,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import type { BotProtectionPublicConfig, TurnstileAction } from '@/shared/authContracts';
import { BRAND_CONFIG } from '@/shared/brand';
import { APP_VERSION_LABEL } from '@/shared/version';
import { DEMO_AUTH_DISCLAIMER, useSession } from '@/src/app/SessionContext';
import { Button } from '@/src/components/ui/Button';
import { useClinicData } from '@/src/hooks/useClinicData';
import { isBackendPersistenceMode, isProductionPersistenceMode } from '@/src/lib/persistenceMode';
import { TurnstileWidget, type TurnstileWidgetState } from '@/src/modules/auth/TurnstileWidget';
import { backendAuthClient } from '@/src/services/backendAuthClient';

type AuthView = 'login' | 'reset_request' | 'reset_confirm';

function mapViewToTurnstileAction(view: AuthView): TurnstileAction {
  if (view === 'reset_request') return 'password_reset_request';
  if (view === 'reset_confirm') return 'password_reset_confirm';
  return 'login';
}

export function DemoLoginPage() {
  const { snapshot, loading } = useClinicData();
  const {
    startDemoSession,
    loginWithCredentials,
    requestPasswordReset,
    confirmPasswordReset,
  } = useSession();
  const navigate = useNavigate();
  const backendMode = isBackendPersistenceMode();
  const productionMode = isProductionPersistenceMode();

  const [view, setView] = useState<AuthView>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [resetEmail, setResetEmail] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [resetInfo, setResetInfo] = useState<string | null>(null);
  const [demoTokenHint, setDemoTokenHint] = useState<string | null>(null);

  const [selectedProfId, setSelectedProfId] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Estado da proteção anti-bot Cloudflare Turnstile (carregado apenas no modo backend/produção)
  const [botProtection, setBotProtection] = useState<BotProtectionPublicConfig | null>(null);
  const [botConfigLoading, setBotConfigLoading] = useState<boolean>(backendMode);
  const [botConfigError, setBotConfigError] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileState, setTurnstileState] = useState<TurnstileWidgetState>('loading');
  const [turnstileResetNonce, setTurnstileResetNonce] = useState<number>(0);

  const loadBotProtectionConfig = useCallback(async () => {
    if (!backendMode) {
      setBotProtection(null);
      setBotConfigLoading(false);
      setBotConfigError(null);
      return;
    }
    setBotConfigLoading(true);
    setBotConfigError(null);
    const res = await backendAuthClient.getBotProtectionConfig();
    if (res.ok && res.data) {
      if (productionMode && (!res.data.enabled || !res.data.siteKey)) {
        setBotProtection(null);
        setBotConfigError(
          'A proteção anti-bot obrigatória não está configurada no servidor de produção. O acesso foi bloqueado por segurança.'
        );
      } else {
        setBotProtection(res.data);
      }
    } else {
      setBotProtection(null);
      if (productionMode) {
        setBotConfigError(
          'Não foi possível carregar a configuração de verificação de segurança anti-bot. Tente recarregar antes de prosseguir.'
        );
      }
    }
    setBotConfigLoading(false);
  }, [backendMode, productionMode]);

  useEffect(() => {
    void loadBotProtectionConfig();
  }, [loadBotProtectionConfig]);

  const turnstileRequired = Boolean(backendMode && botProtection?.enabled && botProtection.siteKey);
  const productionBlockedByBotConfig = Boolean(
    productionMode && (botConfigLoading || botConfigError || !turnstileRequired)
  );
  const submitBlockedByTurnstile =
    productionBlockedByBotConfig || (turnstileRequired && !turnstileToken);

  const resetTurnstileChallenge = useCallback(() => {
    setTurnstileToken(null);
    setTurnstileResetNonce((prev) => prev + 1);
  }, []);

  const switchView = useCallback(
    (nextView: AuthView) => {
      setError(null);
      setView(nextView);
      resetTurnstileChallenge();
    },
    [resetTurnstileChallenge]
  );

  const professionals = snapshot?.professionals ?? [];
  const effectiveProfId = selectedProfId || professionals[0]?.id || '';

  const handleCredentialLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (productionBlockedByBotConfig) {
      setError(
        botConfigError ??
          'A verificação de segurança anti-bot é obrigatória em produção e ainda não foi inicializada.'
      );
      return;
    }
    if (turnstileRequired && !turnstileToken) {
      setError('Conclua a verificação de segurança anti-bot antes de entrar.');
      return;
    }
    setSubmitting(true);
    const res = await loginWithCredentials(
      email,
      password,
      turnstileRequired ? (turnstileToken ?? undefined) : undefined
    );
    setSubmitting(false);
    if (res.ok) {
      navigate('/', { replace: true });
    } else {
      setError(res.error ?? 'E-mail ou senha inválidos.');
      if (turnstileRequired) {
        resetTurnstileChallenge();
      }
    }
  };

  const handleEnterDemo = async () => {
    setError(null);
    setSubmitting(true);
    const res = await startDemoSession(effectiveProfId || undefined);
    setSubmitting(false);
    if (res.ok) {
      navigate('/', { replace: true });
    } else {
      setError(res.error ?? 'Não foi possível iniciar a sessão demonstrativa.');
    }
  };

  const handleRequestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResetInfo(null);
    setDemoTokenHint(null);
    if (!resetEmail.trim()) {
      setError('Informe o endereço de e-mail para solicitar a recuperação.');
      return;
    }
    if (productionBlockedByBotConfig) {
      setError(
        botConfigError ??
          'A verificação de segurança anti-bot é obrigatória em produção e ainda não foi inicializada.'
      );
      return;
    }
    if (turnstileRequired && !turnstileToken) {
      setError('Conclua a verificação de segurança anti-bot antes de solicitar a recuperação.');
      return;
    }
    setSubmitting(true);
    const res = await requestPasswordReset(
      resetEmail.trim(),
      turnstileRequired ? (turnstileToken ?? undefined) : undefined
    );
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error ?? 'Não foi possível processar a solicitação.');
      if (turnstileRequired) {
        resetTurnstileChallenge();
      }
      return;
    }
    setResetInfo(
      res.result?.message ??
        'Se o endereço corresponder a uma conta ativa, a solicitação será processada pelo adaptador de comunicação.'
    );
    if (res.demoTokenPreview) {
      setDemoTokenHint(res.demoTokenPreview);
      setResetToken(res.demoTokenPreview);
    }
    switchView('reset_confirm');
  };

  const handleConfirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (productionBlockedByBotConfig) {
      setError(
        botConfigError ??
          'A verificação de segurança anti-bot é obrigatória em produção e ainda não foi inicializada.'
      );
      return;
    }
    if (turnstileRequired && !turnstileToken) {
      setError('Conclua a verificação de segurança anti-bot antes de redefinir a senha.');
      return;
    }
    setSubmitting(true);
    const res = await confirmPasswordReset(
      resetToken,
      newPassword,
      turnstileRequired ? (turnstileToken ?? undefined) : undefined
    );
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error ?? 'Não foi possível redefinir a senha.');
      if (turnstileRequired) {
        resetTurnstileChallenge();
      }
      return;
    }
    setResetInfo(
      `Senha redefinida com sucesso${
        res.revokedSessionsCount !== undefined
          ? ` (${res.revokedSessionsCount} sessão(ões) anterior(es) revogada(s)).`
          : '.'
      }`
    );
    setResetToken('');
    setNewPassword('');
    setDemoTokenHint(null);
    switchView('login');
  };

  const renderTurnstileBlock = () => {
    if (!backendMode) return null;

    if (botConfigLoading) {
      return (
        <div
          role="status"
          className="rounded-lg border border-slate-200 bg-[#F4F7FA]/70 p-3 text-xs text-[#64748B]"
        >
          Inicializando proteção anti-bot da autenticação...
        </div>
      );
    }

    if (botConfigError) {
      return (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 p-3 space-y-2 text-xs text-red-800"
        >
          <p>{botConfigError}</p>
          <button
            type="button"
            onClick={() => void loadBotProtectionConfig()}
            className="inline-flex items-center gap-1.5 font-semibold text-red-900 hover:underline cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Recarregar verificação de segurança
          </button>
        </div>
      );
    }

    if (!turnstileRequired || !botProtection?.siteKey) {
      return null;
    }

    return (
      <TurnstileWidget
        siteKey={botProtection.siteKey}
        action={mapViewToTurnstileAction(view)}
        resetNonce={turnstileResetNonce}
        privacyPolicyUrl={botProtection.privacyPolicyUrl}
        usingOfficialTestKeys={botProtection.usingOfficialTestKeys}
        onTokenChange={setTurnstileToken}
        onStateChange={setTurnstileState}
      />
    );
  };

  return (
    <div className="min-h-screen bg-[#F4F7FA] flex flex-col justify-between p-4 sm:p-8">
      <div className="max-w-lg w-full mx-auto my-auto">
        <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 shadow-xs">
          {/* Brand Header */}
          <div className="flex items-center gap-3 pb-5 border-b border-slate-100">
            <div className="w-10 h-10 rounded-lg bg-[#142D40] flex items-center justify-center shrink-0">
              <svg
                viewBox="0 0 24 24"
                className="w-5 h-5 text-white"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 5v14M5 12h14" />
              </svg>
            </div>
            <div>
              <h1 className="text-lg font-semibold text-[#142D40] tracking-tight">
                {BRAND_CONFIG.productName} · {APP_VERSION_LABEL}
              </h1>
              <p className="text-xs text-[#64748B]">
                {BRAND_CONFIG.descriptor} · {BRAND_CONFIG.tagline}
              </p>
              <p className="text-[11px] text-[#64748B] mt-0.5">
                {productionMode
                  ? 'Acesso autenticado protegido por verificação anti-bot'
                  : backendMode
                    ? 'Acesso autenticado à plataforma (modo backend)'
                    : 'Ambiente demonstrativo com dados sintéticos'}
              </p>
            </div>
          </div>

          {/* Environment Disclaimer */}
          <div className="mt-4 p-3 rounded-lg bg-amber-50 border border-amber-200 flex items-start gap-2.5">
            <ShieldAlert className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-950 leading-relaxed">
              <p className="font-semibold">
                {backendMode
                  ? 'Ambiente técnico em validação — utilize exclusivamente contas e dados fictícios.'
                  : DEMO_AUTH_DISCLAIMER}
              </p>
              <p className="mt-0.5 text-amber-900">
                Ambiente demonstrativo — não utilize dados reais de pacientes nem senhas pessoais reais.
              </p>
            </div>
          </div>

          {resetInfo && (
            <div className="mt-4 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
              {resetInfo}
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mt-4 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800"
            >
              {error}
            </div>
          )}

          {/* VIEW 1: LOGIN */}
          {view === 'login' && (
            <>
              <form onSubmit={handleCredentialLogin} className="mt-5 space-y-4">
                <div>
                  <label
                    htmlFor="login-email"
                    className="block text-xs font-semibold text-[#172B3A] mb-1.5"
                  >
                    E-mail institucional
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="login-email"
                      type="email"
                      autoComplete="username"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="usuario@clinica-demo.example.com"
                      className="w-full h-10 pl-9 pr-3 text-sm rounded-lg border border-slate-200 text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#24677D]/30 focus:border-[#24677D]"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="login-password"
                      className="block text-xs font-semibold text-[#172B3A]"
                    >
                      Senha
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setResetInfo(null);
                        setResetEmail(email);
                        switchView('reset_request');
                      }}
                      className="text-xs font-medium text-[#24677D] hover:underline cursor-pointer"
                    >
                      Esqueci minha senha
                    </button>
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Digite sua senha"
                      className="w-full h-10 pl-9 pr-10 text-sm rounded-lg border border-slate-200 text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#24677D]/30 focus:border-[#24677D]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {renderTurnstileBlock()}

                <Button
                  type="submit"
                  variant="primary"
                  className="w-full h-10"
                  disabled={submitting || submitBlockedByTurnstile}
                  icon={<ArrowRight className="w-4 h-4" />}
                >
                  {submitting
                    ? 'Validando acesso...'
                    : turnstileRequired && turnstileState === 'loading'
                      ? 'Carregando verificação...'
                      : 'Entrar'}
                </Button>
              </form>

              {/* Quick Demo Access — ONLY shown in demo_local mode (never in backend_dev/production) */}
              {!backendMode && (
                <div className="mt-6 pt-5 border-t border-slate-200">
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-xs font-semibold text-[#172B3A]">
                      Acesso rápido ao ambiente demonstrativo
                    </p>
                    <span className="text-[11px] font-mono text-[#64748B]">demo_local</span>
                  </div>
                  <p className="text-[11px] text-[#64748B] mb-3">
                    Selecione um profissional sintético para explorar o protótipo sem necessidade de
                    banco PostgreSQL ou verificação externa. Não representa autenticação de produção.
                  </p>
                  {loading ? (
                    <div className="space-y-2">
                      <div className="h-12 bg-slate-100 rounded-lg animate-pulse" />
                      <div className="h-12 bg-slate-100 rounded-lg animate-pulse" />
                    </div>
                  ) : (
                    <div
                      className="space-y-2 mb-3"
                      role="radiogroup"
                      aria-label="Profissional demonstrativo"
                    >
                      {professionals.map((prof) => {
                        const isSelected = prof.id === effectiveProfId;
                        return (
                          <button
                            key={prof.id}
                            type="button"
                            role="radio"
                            aria-checked={isSelected}
                            onClick={() => setSelectedProfId(prof.id)}
                            className={`w-full text-left p-3 rounded-lg border transition-colors flex items-center justify-between gap-3 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#24677D] ${
                              isSelected
                                ? 'border-[#24677D] bg-[#24677D]/5'
                                : 'border-slate-200 bg-white hover:bg-slate-50'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-[#172B3A] truncate">
                                {prof.name}
                              </div>
                              <div className="text-[11px] text-[#64748B] mt-0.5 truncate">
                                {prof.category} · {prof.specialty} · {prof.council}{' '}
                                {prof.registrationNumber}
                              </div>
                            </div>
                            <UserCheck
                              className={`w-4 h-4 shrink-0 ${
                                isSelected ? 'text-[#24677D]' : 'text-slate-300'
                              }`}
                            />
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <Button
                    type="button"
                    variant="secondary"
                    className="w-full h-10"
                    onClick={handleEnterDemo}
                    disabled={loading || submitting || professionals.length === 0}
                    icon={<ArrowRight className="w-4 h-4" />}
                  >
                    Entrar no ambiente demonstrativo
                  </Button>
                </div>
              )}
            </>
          )}

          {/* VIEW 2: PASSWORD RESET REQUEST */}
          {view === 'reset_request' && (
            <form onSubmit={handleRequestReset} className="mt-5 space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-[#142D40] flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-[#24677D]" />
                  Recuperação de senha
                </h2>
                <p className="text-xs text-[#64748B] mt-1">
                  Informe seu e-mail cadastrado. A resposta é genérica para evitar enumeração de
                  contas. Nenhum serviço real de e-mail está contratado nesta versão.
                </p>
              </div>
              <div>
                <label
                  htmlFor="reset-email"
                  className="block text-xs font-semibold text-[#172B3A] mb-1.5"
                >
                  E-mail
                </label>
                <input
                  id="reset-email"
                  type="email"
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  placeholder="usuario@clinica-demo.example.com"
                  className="w-full h-10 px-3 text-sm rounded-lg border border-slate-200 text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#24677D]/30 focus:border-[#24677D]"
                />
              </div>

              {renderTurnstileBlock()}

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => switchView('login')}
                  icon={<ArrowLeft className="w-4 h-4" />}
                >
                  Voltar
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  className="flex-1"
                  disabled={submitting || submitBlockedByTurnstile}
                >
                  {submitting ? 'Processando...' : 'Solicitar redefinição'}
                </Button>
              </div>
            </form>
          )}

          {/* VIEW 3: PASSWORD RESET CONFIRM */}
          {view === 'reset_confirm' && (
            <form onSubmit={handleConfirmReset} className="mt-5 space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-[#142D40] flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-[#24677D]" />
                  Definir nova senha
                </h2>
                <p className="text-xs text-[#64748B] mt-1">
                  Informe o token de uso único (expira em 30 minutos) e a nova senha (mín. 10
                  caracteres com letras e números). Todas as sessões anteriores serão revogadas.
                </p>
              </div>

              {demoTokenHint && (
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-[#172B3A]">
                  <span className="font-semibold">Token demonstrativo local (sem envio real de e-mail):</span>{' '}
                  <code className="font-mono text-[#24677D]">{demoTokenHint}</code>
                </div>
              )}

              <div>
                <label
                  htmlFor="reset-token"
                  className="block text-xs font-semibold text-[#172B3A] mb-1.5"
                >
                  Token de recuperação
                </label>
                <input
                  id="reset-token"
                  type="text"
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  placeholder="Cole o token de uso único"
                  className="w-full h-10 px-3 text-sm font-mono rounded-lg border border-slate-200 text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#24677D]/30 focus:border-[#24677D]"
                />
              </div>
              <div>
                <label
                  htmlFor="reset-new-password"
                  className="block text-xs font-semibold text-[#172B3A] mb-1.5"
                >
                  Nova senha (mín. 10 caracteres, letras e números)
                </label>
                <input
                  id="reset-new-password"
                  type="password"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Nova senha forte"
                  className="w-full h-10 px-3 text-sm rounded-lg border border-slate-200 text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#24677D]/30 focus:border-[#24677D]"
                />
              </div>

              {renderTurnstileBlock()}

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => switchView('login')}
                  icon={<ArrowLeft className="w-4 h-4" />}
                >
                  Voltar ao login
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  className="flex-1"
                  disabled={submitting || submitBlockedByTurnstile}
                >
                  {submitting ? 'Redefinindo...' : 'Confirmar nova senha'}
                </Button>
              </div>
            </form>
          )}

          <div className="mt-5 pt-4 border-t border-slate-100 text-[11px] text-[#64748B] leading-relaxed">
            {backendMode
              ? 'Sessão autenticada gerenciada no servidor via cookie HttpOnly (sem tokens em LocalStorage).'
              : 'Persistência local no navegador (LocalStorage). Nenhuma credencial real é solicitada e nenhum dado é enviado a servidores externos.'}
          </div>
        </div>
      </div>

      <footer className="text-center text-xs text-[#64748B] mt-6">
        {BRAND_CONFIG.productName} {APP_VERSION_LABEL} · {BRAND_CONFIG.descriptor} ·{' '}
        {snapshot?.clinic.name ?? 'Clínica Demo'}
      </footer>
    </div>
  );
}
