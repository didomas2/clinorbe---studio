# Clinorbe (HealthTech) — Autenticação e Proteção Anti-Bot (`V0.13.0`)

> **Aviso de Estágio:** Base de autenticação implementada no Pacote 016 (`V0.9.7`) e endurecida no pacote `HT-DEV-SEG-001` (`V0.13.0`, requisito `HT-REQ-SEG-001`). A suíte automatizada de segurança/Turnstile foi validada em loopback com adaptador em memória (`26/26` em `securityAuth.test.ts` + `12/12` em `turnstileAndAuthHardening.test.ts`). Validação real contra PostgreSQL 16+ (`npm run test:pg`, incluindo migration `024`), teste interativo em navegador contra o provedor Cloudflare Turnstile real e revisão jurídica/regulatória continuam **pendentes**.

## 1. Modelo de Identidade

O sistema separa estritamente as entidades de identidade e atuação (contratos em `shared/authContracts.ts` e Migration `009_auth_identity_sessions_rbac.sql`):

| Entidade | Papel na Arquitetura |
| :--- | :--- |
| **User (`users`)** | Identidade autenticável (e-mail normalizado, `auth_identifier`, `password_hash`, `account_status`, `email_verified_at`, `mfa_enabled`). Um mesmo usuário pode atuar em múltiplas organizações. |
| **Organization (`organizations`)** | Tenant principal (isolamento lógico e futuro RLS). |
| **Clinic (`clinics`)** | Unidade física ou jurídica vinculada a uma organização. |
| **ServiceLocation (`service_locations`)** | Consultório, sala cirúrgica, hospital parceiro ou unidade externa de atendimento. |
| **Professional (`professionals`)** | Registro assistencial com conselho e especialidade; não se confunde com credencial de login. |
| **Employee (`employees`)** | Colaborador administrativo/operacional (recepção, financeiro, estoque, comercial). |
| **Patient (`patients`)** | Paciente atendido na organização (sem credencial administrativa). |
| **Membership (`user_organization_memberships`)** | Vínculo de um `User` com uma `Organization`, definindo `role`, `custom_role_id`, `membership_status`, `has_clinical_care_link`, `professional_id`, `employee_id` e `clinic_scope_ids`. |

## 2. Estados de Conta e Vínculo

- **`account_status` (`users`)**: `pending_invite`, `pending_verification`, `active`, `suspended`, `inactive`.
- **`membership_status` (`user_organization_memberships`)**: `pending_invite`, `active`, `suspended`, `inactive`.
- Apenas usuários com `account_status = 'active'` **e** pelo menos um vínculo com `membership_status = 'active'` conseguem concluir login.
- A suspensão ou inativação de conta/vínculo bloqueia imediatamente novos acessos (`HTTP 403`) e **preserva a autoria histórica** de evoluções clínicas, cirurgias e lançamentos financeiros.

## 3. Hash de Senhas e Política Mínima

Implementado em `server/src/security/passwordHash.ts` utilizando exclusivamente `node:crypto` nativo do Node.js 22 (custo R$ 0,00, zero dependências adicionais):

- **Algoritmo**: `scrypt` (`N=16384`, `r=8`, `p=1`, `keylen=64` bytes).
- **Sal**: 16 bytes aleatórios individuais gerados por `crypto.randomBytes(16)` para cada senha.
- **Formato armazenado**: `scrypt$16384$8$1$<saltHex>$<derivedHex>`.
- **Verificação**: comparação em tempo constante via `crypto.timingSafeEqual`.
- **Evolução**: `needsPasswordRehash()` permite atualização transparente do hash em logins futuros caso os parâmetros sejam endurecidos.
- **Política mínima**: mínimo de 10 caracteres contendo letras e números (`validatePasswordStrength`).
- **Higiene**: `passwordHash` nunca é retornado em DTOs públicos (`UserIdentityPublic`) nem gravado em logs (`server/src/config/logger.ts` redige `password`, `hash`, `scrypt$`, `token`, `cookie`).

## 4. Proteção Anti-Bot (Cloudflare Turnstile — `HT-DEV-SEG-001`)

### 4.1 Widget Managed no Frontend (`src/modules/auth/TurnstileWidget.tsx` e `DemoLoginPage.tsx`)
- Utiliza o widget oficial **Managed** do Cloudflare Turnstile (`https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit`), carregado dinamicamente **apenas** nas telas públicas de autenticação no modo `backend_dev`/`production` quando `GET /api/v1/auth/bot-protection` informar `enabled: true`.
- Protege os fluxos públicos existentes: **Login** (`action: 'login'`), **Solicitação de recuperação de senha** (`action: 'password_reset_request'`) e **Confirmação de recuperação de senha** (`action: 'password_reset_confirm'`). Nenhum módulo público de cadastro foi criado.
- Suporta estados de carregamento, pronto, verificado, expirado, timeout, erro, reset automático após submissão falha/ambígua ou troca de tela, e botão explícito de nova tentativa.
- Preserva o link oficial da política de privacidade do Turnstile (`https://www.cloudflare.com/pt-br/turnstile-privacy-policy/`).
- No modo `demo_local`, **nenhum** script externo é carregado e o acesso demonstrativo sintético permanece independente.

### 4.2 Verificação Server-Side e Proteção Atômica contra Replay (`server/src/security/turnstileService.ts`)
- Endpoint oficial: `POST https://challenges.cloudflare.com/turnstile/v0/siteverify` com timeout delimitado via `AbortController` (`TURNSTILE_VERIFY_TIMEOUT_MS`, padrão `5000 ms`).
- **Ordem obrigatória de execução**:
  1. Controles de rate limiting (por `IP:email` e por `IP`) ANTES da chamada externa ao Turnstile.
  2. Validação sintática estrita do token (obrigatório, `<= 2048` bytes, ASCII imprimível sem espaços/controles).
  3. **Reserva atômica contra replay** gravando apenas o digest `SHA-256` do token ANTES de acionar `siteverify` (`INSERT INTO turnstile_consumed_tokens ... ON CONFLICT (token_digest) DO NOTHING RETURNING token_digest` em `PostgresAuthStore` — migration `024_turnstile_replay_protection.sql` — ou operação síncrona delimitada em `InMemoryAuthStore`), impedindo que requisições concorrentes com o mesmo token obtenham múltiplas sessões.
  4. Validação da resposta oficial: `success === true`, frescor de `challenge_ts` (`<= 300 s`), correspondência de `hostname` contra `TURNSTILE_EXPECTED_HOSTNAMES` e correspondência exata de `action` controlada no servidor.
  5. Somente após aprovação integral do Turnstile as credenciais ou tokens de recuperação são consultados/processados.
- **Falha fechada (`fail closed`)**: indisponibilidade de rede, timeout, HTTP 5xx, JSON malformado ou falha no store de replay rejeitam a requisição (`HTTP 503`) sem criar sessão e exigem novo token na tentativa seguinte.
- **Chaves de teste oficiais da Cloudflare**: estritamente rejeitadas em `production` (tanto na inicialização em `server/src/config/env.ts` quanto em tempo de execução). Em ambientes não produtivos, só são aceitas quando `TURNSTILE_ALLOW_TEST_KEYS=true` for definido explicitamente.

### 4.3 Privacidade e Diretivas CSP Recomendadas
- **Minimização de dados**: a chamada server-side a `siteverify` envia exclusivamente `secret` e `response` (`application/x-www-form-urlencoded`), omitindo `remoteip`, e-mail, senha, identificadores de usuário e qualquer dado clínico ou de paciente.
- **Processamento pelo provedor**: no navegador do usuário, o widget Cloudflare Turnstile interage diretamente com `https://challenges.cloudflare.com` conforme a política pública da Cloudflare; a formalização contratual/DPA e a avaliação jurídica LGPD permanecem pendentes antes de uso produtivo com dados reais.
- **CSP para hospedagem do frontend (quando Turnstile estiver ativo)**:
  - `script-src`: permitir `https://challenges.cloudflare.com`
  - `frame-src`: permitir `https://challenges.cloudflare.com`
  - `connect-src`: manter a origem da API Clinorbe (e `https://challenges.cloudflare.com` se necessário conforme política do navegador)
  - A API backend mantém CSP restritiva (`default-src 'none'; frame-ancestors 'none'`) e `Cache-Control: no-store` nas rotas `/api/v1/auth/*`.

## 5. Fluxos Implementados e Hardening de Rate Limiting / Proxy

### 5.1 Login (`POST /api/v1/auth/login`)
- Normaliza e-mail (`trim().toLowerCase()`).
- Extrai o IP do cliente via `extractTrustedClientIp()` (`server/src/security/rateLimiter.ts`): **ignora `X-Forwarded-For` por padrão** (`TRUST_PROXY_HOPS=0`) e só aceita cabeçalhos encaminhados quando `TRUST_PROXY_HOPS` e/ou `TRUSTED_PROXY_IPS` forem explicitamente configurados para um proxy reverso confiável (sempre usando o salto mais à direita confiável).
- Aplica rate limiting em janela deslizante com teto de memória delimitado (`SlidingWindowRateLimiter`: 5 falhas/15 min por `IP:email` e 20 falhas/15 min por `IP` → `HTTP 429`) **antes** de acionar `siteverify`.
- Retorna mensagem genérica `"E-mail ou senha inválidos."` (`HTTP 401`) tanto para senha incorreta quanto para usuário inexistente (prevenção contra enumeração de contas).
- Em sucesso: cria sessão opaca revogável no servidor, envia cookie `HttpOnly` `ht_session` e retorna `AuthMePayload` com `csrfToken` para memória JS.

### 5.2 Recuperação de Senha
- `POST /api/v1/auth/password-reset/request`: aplica rate limit atômico (`IP:email` e `IP`) antes do Turnstile (`action: 'password_reset_request'`); resposta genérica idêntica para e-mails existentes ou inexistentes; gera token aleatório de 32 bytes, persiste apenas o hash SHA-256 em `password_reset_tokens` com expiração de 30 minutos e aciona `EmailDeliveryAdapter` (`NOOP_EMAIL_ADAPTER` por padrão).
- `POST /api/v1/auth/password-reset/confirm`: aplica rate limit atômico por `IP` antes do Turnstile (`action: 'password_reset_confirm'`); valida força da nova senha, verifica token de uso único não expirado, atualiza `password_hash`, marca `used_at` e **revoga todas as sessões anteriores do usuário**.

### 5.3 Alteração de Senha (`POST /api/v1/auth/password/change`)
- Exige sessão autenticada + CSRF + senha atual válida, valida força da nova senha, rotaciona a sessão atual (novo cookie `ht_session` e novo `csrfToken`) e revoga todas as demais sessões do usuário.

### 5.4 Preparação Estrutural para MFA (TOTP)
- Tabelas `mfa_enrollments` e `mfa_recovery_codes` definidas na Migration `009_auth_identity_sessions_rbac.sql`.
- Endpoint `GET /api/v1/auth/mfa/status` expõe o contrato de estado (`not_enrolled` | `pending_verification` | `active`).
- **Não há códigos fixos simulados**; a ativação real de TOTP (RFC 6238) depende de KMS/cofre de segredos na etapa de infraestrutura.

## 6. Separação Estrita entre `demo_local`, `backend_dev` e `production`

- **`demo_local` (padrão do Preview AI Studio, proibido em `NODE_ENV=production`)**: preserva entrada rápida demonstrativa rotulada explicitamente como `"Autenticação simulada. Este ambiente não possui segurança de produção."`, sem banco externo e sem dependência do Cloudflare Turnstile.
- **`backend_dev`**: exige `DATABASE_URL` válida em servidor real, desabilita o botão de entrada rápida na interface e permite ativar Turnstile explicitamente (`TURNSTILE_ENABLED=true`, com suporte opcional a chaves de teste oficiais apenas quando `TURNSTILE_ALLOW_TEST_KEYS=true`).
- **`production`**: rejeita na inicialização `APP_PERSISTENCE_MODE=demo_local`, `DATABASE_URL` ausente/inválida, `TURNSTILE_ENABLED !== 'true'`, chaves/hostnames Turnstile ausentes e chaves de teste oficiais da Cloudflare. Nunca realiza fallback silencioso para `demo_local` ou `LocalStorage`.

