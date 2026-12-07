# Clinorbe — Guia de Handoff Técnico para Validação Especializada (`V0.12.29`)

Este documento orienta o engenheiro responsável por validar o backend, o banco PostgreSQL 16+ (incluindo todas as migrations `001` a `022`, com destaque para `015` a `022` dos incrementos Customer Zero `I001`–`I017`), os controles de autenticação/segurança/RBAC, os contratos preparatórios de Object Storage (`ObjectStorageProviderContract`), Assinatura Eletrônica (`ElectronicSignatureProviderContract`) e Conciliação Transacional (`InsuranceBillingTransactionalContract`), e os pré-requisitos regulatórios fora do ambiente sandbox do Google AI Studio. Consulte também `docs/CUSTOMER_ZERO_VALIDATION.md`.

## 1. O Que Já Está Implementado e Testado no Ambiente Atual

- Frontend React + TypeScript (**Clinorbe `V0.12.29`**, `schemaVersion: 2.16.0` sem reset do `LocalStorage`) com modo padrão `demo_local` contemplando integralmente `I001`–`I017`, incluindo **`I014` (`v0.12.28` — Painel Executivo Configurável com pré-visualização, Salvar/Cancelar explícitos, isolamento por usuário/organização, aceite parcial e RBAC)**, **`I015` (`v0.12.29` — Teleconsulta Básica com link HTTPS manual estritamente validado, consentimento, responsável, cópia manual e integração clínica)**, `I016` (`v0.12.26`) e `I017` (`v0.12.27` — `HT-UX-CZ-001` e `HT-UX-CZ-002`).
- Backend Express + TypeScript com **22 migrations SQL idempotentes (`001` a `022`)** — incluindo `021_persistence_backup_and_cpf_uniqueness.sql` e `022_dashboard_preferences_and_teleconsultation.sql` (`appointments.modality`, `appointments.teleconsultation_json` com constraint estrita `https://`, `user_workspace_preferences.dashboard_preferences_json` e `agenda_preferences_json`) — repositórios PostgreSQL parametrizados com validação de CPF único por organização (`409 DUPLICATE_CPF`) e teleconsulta HTTPS (`422 VALIDATION_ERROR`), autenticação `scrypt`, sessões opacas revogáveis (`ht_session` HttpOnly), CSRF, RBAC deny-by-default (`9` papéis × `60` permissões) e pipeline servidor de importação com verificação SHA-256.
- Suíte automatizada executável sem infraestrutura externa: `npm run lint` (0 erros), `npm run build` (OK), `npm test` (**362 / 362 aprovados** em 30 arquivos executáveis / 45 suítes nomeadas, incluindo `tests/executiveDashboardAndTeleconsultation.test.ts`, `tests/persistenceBackupRecovery.test.ts` e `tests/customerZeroIntegratedValidation.test.ts`).

## 2. O Que Está PENDENTE de Validação Real em PostgreSQL

Nenhuma execução contra servidor PostgreSQL real ocorreu no ambiente do Google AI Studio. O programador deve executar e certificar os passos abaixo em máquina local com Docker/PostgreSQL 16+:

### Passo 1 — Subir PostgreSQL Local Isolado (`healthtech_dev` e `healthtech_test`)
```bash
docker compose up -d postgres
```
O script `database/init/01_init_local_dbs.sh` cria os bancos `healthtech_dev` e `healthtech_test` e a role `healthtech_app` (`NOSUPERUSER NOBYPASSRLS`).

### Passo 2 — Configurar `.env` (Desenvolvimento) e `.env.test` (Testes)
Crie `.env` (nunca versionar) baseado nos comentários de `.env.example` e crie `.env.test` apontando **exclusivamente** para `healthtech_test`:
```dotenv
# .env.test (exemplo estritamente local)
TEST_DATABASE_ADMIN_URL=postgres://healthtech_admin:TROQUE_SENHA_LOCAL@127.0.0.1:5432/healthtech_test
TEST_DATABASE_URL=postgres://healthtech_app:TROQUE_SENHA_LOCAL@127.0.0.1:5432/healthtech_test
```

### Passo 3 — Executar Migrations `001..022` e Seeds
```bash
npm run db:migrate
npm run db:migrate   # Segunda execução deve reportar 0 migrations aplicadas (idempotência)
npm run db:seed
npm run db:seed      # Segunda execução deve ser idempotente
```

### Passo 4 — Executar Suíte Real de Integração PostgreSQL
```bash
npm run test:pg
```
Critérios de aceite obrigatórios:
1. Todos os **9 testes** de `tests/postgresIntegration.test.ts` executados e **APROVADOS** (zero `SKIP`), além da verificação explícita de aplicação idempotente das migrations `015` a `022`.
2. `rolsuper = false` e `rolbypassrls = false` confirmados na role `healthtech_app`.
3. `FORCE ROW LEVEL SECURITY` impedindo leitura/escrita cross-tenant entre Org A e Org B em todas as tabelas (`001..022`, incluindo `backup_import_audit_logs` da `021`).
4. `DELETE`/`UPDATE` rejeitados em `security_audit_events`, `document_audit_events` e `backup_import_audit_logs`; imutabilidade de `fee_calculation_records` e `clinical_documents` finalizados/cancelados; trigger `trg_prevent_removing_last_active_org_admin` ativa; bloqueio `409 DUPLICATE_CPF` na mesma organização; e rejeição `422 VALIDATION_ERROR` em teleconsultas com URL não HTTPS.
5. Lock concorrente `SELECT ... FOR UPDATE` impedindo estoque negativo e `VERSION_CONFLICT` impedindo lost updates.

### Passo 5 — Validação End-to-End com Navegador (`backend_dev` e `demo_local`)
1. Em `demo_local`: executar o checklist manual completo em `docs/CUSTOMER_ZERO_VALIDATION.md` (personalização explícita da agenda `HT-UX-CZ-001`, duplicidade e CPF `HT-UX-CZ-002`, painel executivo `I014`, teleconsulta básica `I015`, backup/preview/rollback `I016`, documentos A4 e RBAC).
2. Em `backend_dev`: confirmar bloqueio explícito de módulos não migrados e backup local sem fallback silencioso para `LocalStorage`, além dos checks de sessão `HttpOnly`, CSRF, `409 DUPLICATE_CPF`, `422` em teleconsulta não HTTPS, `403 SELF_PRIVILEGE_ASSIGNMENT_BLOCKED` e `409 LAST_ORG_ADMIN_PROTECTED`.

## 3. Contratos Preparatórios para Integração em Produção

- **Object Storage Privado e Antimalware**: implementar `ObjectStorageProviderContract` (`src/types/documentFilesAndControl.ts`, atualmente `UnconfiguredObjectStorageProvider`) em serviço backend com bucket privado criptografado, quarentena + scanner antimalware assíncrono e URLs pré-assinadas curtas.
- **Assinatura Eletrônica / Digital**: implementar `ElectronicSignatureProviderContract` (`src/types/documentFilesAndControl.ts`, atualmente `UnconfiguredSignatureProvider`) em backend com callbacks autenticados, verificação criptográfica real (ICP-Brasil/avançada) e download de envelope assinado.
- **Convênios / TISS-TUSS**: importar tabelas TUSS oficiais da ANS, validar schemas XSD oficiais dos 5 componentes TISS e implementar `InsuranceBillingTransactionalContract` em transação SQL real.

## 4. Pendências Conhecidas para Pacotes Futuros (Não Iniciar Sem Autorização — Escopo Encerrado em `V0.12.29`)

- **Escopo avançado fora de teleconsulta básica**: vídeo embarcado, gravação, transcrição, disparo automático de mensagens/links e certificação regulatória de telemedicina permanecem fora do escopo atual.
- **Portal do Paciente**: consumir a flag preparatória `availableForFuturePatientPortal` de `DocumentShareRecord` com autenticação dedicada do paciente e downloads autorizados no backend (não iniciado nesta versão).
- Migração dos módulos restantes (`documents`, `attachments`, `insurance`, `organization`, `team`, `clinical-records`, `finance`, `pricing`, `surgery`, `inventory`, `crm`, `analytics`) para persistência 100% backend.
- Rate limiting distribuído (Redis), e-mail transacional real (SMTP/provedor autorizado), MFA TOTP completo (RFC 6238 + KMS), SIEM/WORM, backup/restore testado em produção, revisão jurídica dos prazos de retenção (`configuredYears`) e testes de intrusão independentes.


