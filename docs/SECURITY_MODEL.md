# HealthTech — Modelo de Segurança (`V0.9.7`)

> **Declaração de Limites:** Este documento descreve os controles implementados na arquitetura da versão `0.9.7`. O sistema **ainda não está homologado para produção clínica** nem reivindica conformidade regulatória (LGPD/SBIS/CFM/CFO).

## 1. Defesa em Profundidade (Camadas)

1. **Transporte e Cabeçalhos HTTP (`server/src/security/csrfAndCookies.ts` e `server/src/app.ts`)**:
   - `X-Content-Type-Options: nosniff`
   - `Referrer-Policy: no-referrer`
   - `Permissions-Policy: camera=(), microphone=(), geolocation=()`
   - `Cross-Origin-Resource-Policy: same-site`
   - `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'` (API JSON)
   - `Cache-Control: no-store` e `Pragma: no-cache` em `/api/v1/auth/*` e `/api/v1/security/*`
   - `Strict-Transport-Security: max-age=31536000; includeSubDomains` em `NODE_ENV=production`
   - `app.disable('x-powered-by')`
   - CORS com lista explícita de origens (`CORS_ALLOWED_ORIGINS`, nunca `*`) + `Access-Control-Allow-Credentials: true` + `X-CSRF-Token`.
2. **Autenticação e Sessão (`server/src/services/authService.ts`)**:
   - `scrypt` com sal aleatório individual, rate limiting em login/reset, sessões opacas revogáveis via cookie `HttpOnly`, proteção CSRF.
3. **Contexto Multi-Tenant Controlado pelo Servidor (`server/src/middleware/tenantContext.ts`)**:
   - `organizationId` é sempre derivado da sessão autenticada no servidor.
   - Tentativas de sobrescrever `organizationId` via body ou query string são bloqueadas com `HTTP 403` e auditadas (`category: 'tenancy'`).
   - Em `NODE_ENV=production`, qualquer fallback de desenvolvimento (`server_dev_env`) ou harness de teste (`server_test_harness`) é bloqueado.
4. **Autorização RBAC Deny-by-Default (`shared/rbacCatalog.ts` e `server/src/middleware/authorize.ts`)**:
   - 9 papéis canônicos e 28 permissões granulares verificadas em cada endpoint via `requirePermission(...)`.
   - **`platform_tech_admin`**: zero acesso a prontuário ou documento clínico, mesmo se `hasClinicalCareLink` estiver sinalizado.
   - **`org_admin`**: não recebe acesso clínico automático sem vínculo assistencial explícito (`hasClinicalCareLink = true`).
   - **Anti-escalonamento**: `validatePrivilegeGrant` impede conceder permissões que o ator não possui.
   - **Proteção do último administrador**: `validateNotRemovingLastOrgAdmin` impede rebaixar ou suspender o último `org_admin` ativo (`HTTP 409`).
   - **Autorização por objeto**: acesso a IDs pertencentes a outra organização retorna `HTTP 404` sem revelar existência.
5. **Isolamento e Imutabilidade em Banco Relacional (`database/migrations/008` a `010`)**:
   - `ENABLE + FORCE ROW LEVEL SECURITY` em tabelas tenant-scoped (incluindo `employees`, `service_locations`, `custom_roles`, `security_audit_events`).
   - FKs compostas `(organization_id, id)` impedindo referências cruzadas entre organizações.
   - Trigger append-only (`prevent_security_audit_mutation`) + `REVOKE UPDATE, DELETE` na role `healthtech_app` sobre `security_audit_events` e `audit_events`.
   - *Status de verificação*: SQL revisado e coberto em `tests/postgresIntegration.test.ts`; **execução real contra PostgreSQL pendente de ambiente dedicado**.

## 2. Trilha de Auditoria de Segurança e Redação de Logs

- Eventos gravados em `security_audit_events` (`authentication`, `session`, `authorization`, `tenancy`, `clinical`, `administration`).
- Redação defensiva em `server/src/config/logger.ts`: remove/redige chaves e padrões contendo `password`, `token`, `secret`, `cookie`, `authorization`, `csrf`, `hash`, `sessionId`, `ht_session=` e `scrypt$`.
- Nunca grava senhas em texto claro, hashes, tokens de sessão/recuperação nem corpo completo de prontuário na trilha de auditoria ou nos logs de aplicação.

## 3. Higiene de Segredos e Variáveis de Ambiente

- Zero segredos privados em variáveis `VITE_*` (frontend recebe apenas configurações públicas não sensíveis).
- Zero credenciais hardcoded no código-fonte.
- `.env.example` mantém todas as variáveis opcionais e de banco comentadas para preservar o funcionamento imediato (`demo_local`) sem configuração externa no Preview do Google AI Studio.

## 4. Limitações Conhecidas (Pré-Produção)

- `SlidingWindowRateLimiter` opera em memória por processo (para múltiplas réplicas em produção será necessário store distribuído como Redis ou tabela dedicada).
- Validação real de PostgreSQL (migrations `001`–`010`, `FORCE RLS`, locks e triggers) ainda não foi executada neste sandbox.
- Adaptador real de e-mail transacional, MFA TOTP com KMS, proteção contra malware em uploads, SIEM externo e testes de intrusão permanecem para etapas posteriores.
