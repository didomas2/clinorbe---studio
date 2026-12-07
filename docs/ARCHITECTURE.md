# Arquitetura — HealthTech V0.11.9 (Pacotes 015 + 016 + 017 + 018)

## 1. Visão Geral (Monólito Modular Independente de Fornecedor)

A plataforma evolui como um **monólito modular** em TypeScript com duas superfícies claramente separadas e modo explícito de persistência (`demo_local` | `backend_dev` | `production`), sem microsserviços, sem serviços externos pagos e com custo adicional **R$ 0,00**:

1. **Frontend React + TypeScript (`src/`)**:
   - **Modo Demonstrativo Local (`demo_local`, padrão zero-config no Preview)**: preserva integralmente todos os módulos via `src/repositories/persistenceAdapter.ts` (`schemaVersion: 2.14.0`), incluindo os domínios do Pacote 017 (`src/modules/organization/`, `src/modules/team/`, `organizationService.ts`, `teamService.ts`, `resourceService.ts`) e do Pacote 018 (`src/modules/insurance/` com 11 abas em `/convenios`, `src/domain/insurance/insuranceRules.ts` e serviços dedicados `insuranceService.ts` e `insuranceBillingService.ts`, mantendo `clinicService.ts` enxuto).
   - **Integração Agenda ↔ Salas/Recursos e Convênios**: criação, edição, reagendamento/drag-and-drop e cancelamento de agendamentos sincronizam atomicamente reservas de salas exclusivas e recursos compartilháveis (pico simultâneo via sweep-line) e aceitam modalidade `particular`/`convenio`/`misto` sem jamais bloquear atendimento clínico ou prontuário.
   - **Preparação Regulatória TISS/TUSS (Sem Homologação Oficial)**: versionamento independente dos 5 componentes TISS com URL oficial da ANS, `tissOfficialComplianceClaimed: false`, `xmlOfficialTransmissionEnabled: false`, terminologias rotuladas (`exemplo_sintetico_nao_oficial` × `oficial_verificado`), tabelas contratuais desacopladas da TUSS, prévia XML preparatória versionada e resumo imprimível demonstrativo.
   - **Integração Backend (`backend_dev`)**: cliente HTTP centralizado (`src/lib/apiClient.ts` com `credentials: 'include'` e `X-CSRF-Token` exclusivamente em memória), cliente de autenticação (`src/services/backendAuthClient.ts`) e adaptador do fluxo vertical (`src/services/verticalSliceAdapter.ts` + `backendVerticalSliceClient.ts`) com paginação explícita, busca sob demanda de pacientes além de 100 registros e consulta de agenda por intervalo de datas.
   - **Isolamento de Módulos Não Migrados (`HT-TEC-008` / `HT-TEC-009`)**: em modo backend, módulos ainda não migrados (inclusive `/convenios`, `/organizacao` e `/equipe`) exibem `ModuleBackendUnavailableBanner` (e Dashboard/Analytics exibem estado de indisponibilidade sem zeros artificiais), sem mistura com `LocalStorage`.
   - **Proteção `production`**: `src/lib/persistenceMode.ts` e `src/lib/storage.ts` (`assertLocalStorageAllowed()`) **proíbem fallback silencioso para `LocalStorage`**.

2. **Contratos Compartilhados (`shared/`)**:
   - `shared/version.ts`: fonte única de verdade da versão (`APP_VERSION = '0.11.9'`, `DATA_SCHEMA_VERSION = '2.14.0'`, `HT-BUG-007`).
   - `shared/apiContracts.ts`: envelopes `ApiSuccessResponse` / `ApiErrorResponse`, códigos de erro, `PersistenceMode` e paginação (`DEFAULT_PAGE_SIZE = 25`, `MAX_PAGE_SIZE = 100`).
   - `shared/authContracts.ts`: contratos públicos de identidade (`User`, `Employee`, `ServiceLocation`, `UserOrganizationMembership`), sessões, recuperação de senha, MFA TOTP, auditoria e **50 códigos de permissão**.
   - `shared/rbacCatalog.ts`: catálogo canônico de **9 papéis × 50 permissões granulares** (28 do Pacote 016 + 11 do Pacote 017 + 11 `insurance.*` do Pacote 018), resolução efetiva de permissões, isolamento clínico do papel `financial`, proteção anti-escalonamento e proteção do último administrador da organização.
   - `shared/deterministicUuid.ts`: mapeamento determinístico UUID v5 (RFC 4122).

3. **Backend Modular Node.js + Express + PostgreSQL (`server/src/`)**:
   - **`config/`**: `env.ts`, `loadEnvFile.ts` (Node 22 nativo), `testDbConfig.ts` (`healthtech_test`) e `logger.ts` (JSON estruturado com redação automática ampliada de PII, dados clínicos, cookies, senhas e tokens).
   - **`security/`**: `passwordHash.ts` (`scrypt` + salt aleatório individual + `timingSafeEqual`), `rateLimiter.ts` e `csrfAndCookies.ts` (cookie `HttpOnly` `ht_session`, `SameSite=Lax`, `Secure` em produção, tokens opacos SHA-256 e `X-CSRF-Token`).
   - **`database/pool.ts`**: estratégia única de acesso ao banco via `pg` com SQL 100% parametrizado e `withTenantTransaction` definindo `set_config('app.current_organization_id', $1, true)` por transação.
   - **`middleware/`**: `requestLogger.ts`, `tenantContext.ts` (deriva tenant exclusivamente da sessão autenticada; bloqueia bypass dev/test em `production`), `authorize.ts` (`requirePermission` deny-by-default), `validate.ts` e `errorHandler.ts`.
   - **`repositories/`**: contratos granulares por entidade (`contracts.ts`, `authStore.ts` com `InMemoryAuthStore` e `PostgresAuthStore`), implementação PostgreSQL (`postgres/postgresRepositories.ts`) e adaptador em memória exclusivamente para testes (`memory/inMemoryBackend.ts`).
   - **`services/`**: `authService.ts` e `backupImportService.ts` (compatível com backups até `schemaVersion: 2.14.0`).
   - **`routes/`**: `healthRoutes.ts`, `authRoutes.ts` e `v1Routes.ts`.

4. **Banco de Dados Relacional (`database/`)**:
   - `database/migrations/001` a `012`: esquema relacional de negócio (`001..008`) + identidade/sessões/RBAC/auditoria (`009..010`) + gestão organizacional/equipes/recursos (`011`) + convênios, TISS/TUSS preparatório, beneficiários, elegibilidade manual, autorizações, guias, lotes, prévia XML, glosas, recursos e conciliação (`012`), com FKs compostas `(organization_id, id)`, índices únicos antiduplicação, `ENABLE + FORCE ROW LEVEL SECURITY` e role `healthtech_app` (`NOBYPASSRLS`). *(Validação contra PostgreSQL 16+ real pendente — ver `docs/PROGRAMMER_HANDOFF.md`.)*
   - `database/scripts/migrate.ts`, `database/seeds/seed.ts`, `database/scripts/importBackupCli.ts` e `docker-compose.yml` (`127.0.0.1:5432`).

## 2. Documentação Complementar
- `docs/AUTHENTICATION.md` · `docs/SESSION_MANAGEMENT.md` · `docs/SECURITY_MODEL.md`
- `docs/SECURITY_TEST_PLAN.md` · `docs/PROGRAMMER_HANDOFF.md` · `docs/SECURITY_GAPS.md`
- `docs/DATABASE_SCHEMA.md` · `docs/DATA_MODEL.md` · `docs/MODULE_INVENTORY.md`
- `docs/API_CONTRACTS.md` · `docs/TRANSACTION_RULES.md`
- `docs/TENANCY_MODEL.md` · `docs/PERMISSION_MATRIX.md` · `docs/TEST_REPORT.md`


