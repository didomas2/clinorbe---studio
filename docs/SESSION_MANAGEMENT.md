# Clinorbe (HealthTech) — Gestão de Sessões (`V0.13.0`)

## 1. Modelo Escolhido: Sessões Opacas Revogáveis no Servidor

A plataforma utiliza **sessões opacas armazenadas no servidor** (`auth_sessions`, Migration `009_auth_identity_sessions_rbac.sql`), em vez de JWTs apátridas em `LocalStorage`, por permitir revogação imediata no logout, na troca de senha, na suspensão de conta ou em incidentes de segurança.

- **Identificador de sessão**: token aleatório criptográfico de 32 bytes (`generateOpaqueToken(32)`), nunca armazenado em texto claro no banco — apenas `SHA-256(token)` é gravado em `auth_sessions.session_token_hash`.
- **Transporte**: exclusivamente via cookie `HttpOnly` chamado `ht_session`.
- **Atributos do cookie** (`server/src/security/csrfAndCookies.ts`):
  - `HttpOnly` (invisível a JavaScript, mitigando roubo via XSS).
  - `Path=/`.
  - `SameSite=Lax` (ou `SameSite=None; Secure; Partitioned` apenas quando explicitamente em HTTPS cross-site).
  - `Secure` habilitado automaticamente em HTTPS e sempre em `NODE_ENV=production`.
  - `Max-Age` alinhado à expiração absoluta da sessão.
- **Proibição de exposição**: nenhum token de sessão trafega em query strings/URLs, nem é persistido em `LocalStorage` ou `sessionStorage`.

## 2. Expiração e Ciclo de Vida

Configuração padrão em `DEFAULT_AUTH_SESSION_POLICY` (`server/src/services/authService.ts`):

| Política | Valor Padrão | Comportamento |
| :--- | :---: | :--- |
| **Expiração por inatividade (`idleTimeoutMinutes`)** | 30 minutos | Atualizada de forma deslizante (`touchSession`) a cada requisição autenticada válida, limitada pela expiração absoluta. |
| **Expiração absoluta (`absoluteTimeoutMinutes`)** | 12 horas (720 min) | Limite máximo irrevogável desde a criação da sessão; impede sessões eternas mesmo sob atividade contínua. |
| **Revogação explícita (`revoked_at`)** | Imediata | Qualquer requisição com cookie de sessão revogada recebe `HTTP 401 UNAUTHORIZED`. |

## 3. Rotação de Sessão e Token CSRF

A sessão (`session_token_hash`) e o token CSRF (`csrf_token_hash`) são **rotacionados no servidor** (invalidando imediatamente o cookie anterior) nos seguintes eventos:
1. Novo login (`POST /api/v1/auth/login`).
2. Troca de organização ativa (`POST /api/v1/auth/switch-organization`).
3. Alteração de senha autenticada (`POST /api/v1/auth/password/change`).

### Reidratação após recarregamento de página
- O token CSRF (`csrfToken`) é mantido pelo frontend **exclusivamente em memória JavaScript** (`src/lib/apiClient.ts`, nunca em `LocalStorage`).
- Ao recarregar o navegador no modo backend, `SessionContext` consulta `GET /api/v1/auth/me?refreshCsrf=1`, que valida o cookie `ht_session`, gera um novo token CSRF sem invalidar o cookie de sessão e o disponibiliza na memória da aba.

## 4. Proteção contra CSRF

Implementada em `verifyCsrfForAuthenticatedSession` (`server/src/security/csrfAndCookies.ts`):
- Aplicada a **todos os métodos HTTP mutáveis** (`POST`, `PUT`, `PATCH`, `DELETE`) autenticados por cookie `ht_session`.
- Valida o cabeçalho `Origin` (quando presente) contra `CORS_ALLOWED_ORIGINS` ou o próprio `Host` da requisição (usando `X-Forwarded-Host` somente quando `TRUST_PROXY_HOPS > 0` ou `TRUSTED_PROXY_IPS` estiver configurado).
- Exige o cabeçalho `X-CSRF-Token` e compara `SHA-256(header)` com `auth_sessions.csrf_token_hash` em tempo constante (`timingSafeEqualHex`).
- Requisições sem token, com token inválido ou com `Origin` externo não autorizado são bloqueadas com `HTTP 403 FORBIDDEN`.

## 5. Gestão de Sessões pelo Usuário

Disponível na API e na interface (`/seguranca`):
- `GET /api/v1/auth/sessions`: lista sessões do usuário com organização ativa, última atividade, expiração e metadados reais (`userAgent`/`ipAddress`, exibindo *"Não informado"* quando ausentes — nunca fabricando dispositivo ou geolocalização).
- `POST /api/v1/auth/logout`: revoga a sessão atual e limpa o cookie `ht_session`.
- `POST /api/v1/auth/sessions/:id/revoke`: revoga uma sessão específica pertencente ao próprio usuário (retorna `404` para sessões de terceiros).
- `POST /api/v1/auth/sessions/revoke-others`: encerra todas as demais sessões preservando a atual.

## 6. Pré-condições de Emissão de Sessão, Proxy Confiável e Limitações Multi-Instância (`HT-DEV-SEG-001`)

- **Nenhuma sessão após falha anti-bot**: quando o Cloudflare Turnstile está habilitado, nenhuma sessão ou cookie `ht_session` é emitido caso o token esteja ausente, malformado, expirado, com `hostname`/`action` divergentes, já consumido ou diante de falha/timeout do provedor.
- **Proteção contra emissão dupla concorrente**: a reserva atômica do digest `SHA-256` em `turnstile_consumed_tokens` (`024_turnstile_replay_protection.sql`) garante que duas requisições simultâneas com o mesmo token não possam criar múltiplas sessões, inclusive entre réplicas compartilhando o mesmo PostgreSQL.
- **Cabeçalhos de proxy**: `X-Forwarded-For`, `X-Forwarded-Proto` e `X-Forwarded-Host` são ignorados por padrão (`TRUST_PROXY_HOPS=0`) e só são considerados quando configurados explicitamente para proxies reversos confiáveis.
- **Limitação do rate limiter em memória**: `SlidingWindowRateLimiter` possui teto de buckets e limpeza periódica, porém seu estado vive na memória de uma única instância Node.js. Para implantação horizontal com múltiplas réplicas em produção, substituir por armazenamento compartilhado/atômico (ex.: Redis) e/ou controles equivalentes no gateway de borda.

