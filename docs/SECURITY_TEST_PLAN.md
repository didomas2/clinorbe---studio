# HealthTech — Plano de Testes de Segurança (`V0.9.7`)

## 1. Separação Honesta de Camadas de Teste

| Camada | Arquivo / Comando | Ambiente | Status Atual |
| :--- | :--- | :--- | :--- |
| **Testes de Domínio (Módulos Clínicos/Gestão)** | `tests/*.test.ts` (`npm test`) | Node.js 22 (memória/LocalStorage mock) | **Executados e aprovados** |
| **Testes da API HTTP + Fluxo Vertical** | `tests/backendApi.test.ts` (`npm run test:api`) | Express loopback (`127.0.0.1:0`) + adaptador em memória | **Executados e aprovados** |
| **Testes de Segurança, Auth, Sessões, RBAC e Multi-Tenancy** | `tests/securityAuth.test.ts` (`npm run test:security`) | Express loopback (`127.0.0.1:0`) + `InMemoryAuthStore` | **Executados e aprovados (26 cenários)** |
| **Testes Reais contra PostgreSQL 16+** | `tests/postgresIntegration.test.ts` (`npm run test:pg`) | PostgreSQL dedicado `healthtech_test` (`TEST_DATABASE_URL`) | **PENDENTE (`SKIP` sem PostgreSQL no sandbox)** |

## 2. Matriz dos 25 Cenários Obrigatórios de Segurança + Estabilidade (`tests/securityAuth.test.ts`)

1. Hash seguro `scrypt` com sal aleatório individual e verificação em tempo constante.
2. Login válido emitindo cookie `HttpOnly` `ht_session`, `SameSite=Lax`, `csrfToken` em memória e zero exposição de `passwordHash`.
3. Login com senha inválida retornando erro genérico `401`.
4. Login com usuário inexistente retornando exatamente a mesma mensagem genérica `401` (anti-enumeração).
5. Bloqueio de conta `suspended` (`403`).
6. Bloqueio de contas `inactive` e `pending_invite` (`403`).
7. Bloqueio de usuário sem vínculo organizacional ativo (`403`).
8. Rate limiting no login (`429` após exceder tentativas na janela).
9. Acesso autenticado com cookie válido a `/auth/me` e `/patients` (`200`).
10. Bloqueio de acesso sem sessão em `NODE_ENV=production` (`401`), mesmo se flags de dev ou harness de teste estiverem presentes + cabeçalho `Strict-Transport-Security`.
11. Revogação imediata no logout (`POST /auth/logout` → cookie anterior retorna `401`).
12. Expiração por inatividade (avanço de relógio > 30 min → `401`).
13. Expiração absoluta (avanço de relógio > 120 min mesmo com atividade periódica → `401`).
14. Revogação de outras sessões preservando a atual (`POST /auth/sessions/revoke-others`).
15. Proteção CSRF (bloqueio `403` sem `X-CSRF-Token` ou com `Origin` malicioso; sucesso `201` com `Origin` autorizado + `X-CSRF-Token` válido).
16. Recuperação de senha (resposta genérica, token de uso único com TTL, revogação de sessões anteriores, bloqueio de reuso `400`).
17. RBAC deny-by-default (recepcionista acessa `/patients`, bloqueado `403` em `/clinical-records/notes/:id` e `/finance/accounts`).
18. Isolamento clínico (`platform_tech_admin` e `org_admin` sem vínculo assistencial bloqueados `403` no prontuário; `health_professional` autorizado `200`).
19. Bloqueio de escalonamento de privilégios (`POST /roles/custom` rejeita `403` permissão fora do conjunto do ator; permite subconjunto válido `201`).
20. Proteção do último administrador organizacional ativo (`PATCH /memberships/:id/role` retorna `409` ao tentar rebaixar/suspender último admin).
21. Troca de organização autorizada (`POST /auth/switch-organization`) rotacionando cookie e bloqueando organização não autorizada (`403`).
22. Bloqueio de spoofing de `organizationId` em query string ou body (`403`).
23. Autorização por objeto cross-tenant retornando `404` para paciente de outra organização.
24. Trilha de auditoria de segurança (`GET /security/events`) registrando eventos críticos sem vazar senhas, hashes, cookies ou texto clínico nos eventos ou logs.
25. Higiene de segredos (`.env.example` sem variáveis ativas nem segredos `VITE_*`, `demo_local` sem `DATABASE_URL`, cabeçalhos `nosniff`, `no-referrer`, `no-store`).
26. Estabilidade (`HT-BUG-007` versão centralizada = `package.json`; `HT-TEC-007` paginação e busca sob demanda acima de 100 pacientes e >100 agendamentos por intervalo de datas).

## 3. Validações Manuais e em PostgreSQL Pendentes para Homologação

- Execução de `npm run db:migrate`, `npm run db:seed` e `npm run test:pg` em PostgreSQL 16+ local/homologação com role `healthtech_app` (`NOBYPASSRLS`).
- Verificação em banco real de `FORCE ROW LEVEL SECURITY` nas migrations `008`, `009` e `010`, incluindo `security_audit_events` append-only.
- Testes exploratórios de navegador com cookies `HttpOnly` em `backend_dev` (reload de página, múltiplas abas, troca de organização e expiração).
- Revisão de segurança independente (pentest / SAST / DAST) antes de qualquer exposição pública.
