# Ambiente de Desenvolvimento Local — HealthTech V0.9.7

> **Restrição de Custo e Segurança**: Todas as instruções abaixo executam **100% localmente** com custo **R$ 0,00** (sem nuvem, sem Firebase/Supabase remoto, sem billing) utilizando **exclusivamente dados fictícios**.

---

## 1. Pré-requisitos Locais
- **Node.js 22+** e **npm 10+** (utiliza `process.loadEnvFile` e `node:crypto` nativos, sem dependências extras).
- **PostgreSQL 16+ local** (via Docker Compose incluso ou instalação local na máquina do desenvolvedor).

## 2. Carregamento de Ambiente (`.env` vs. `.env.test` — HT-TEC-006)
- **Modo Demonstrativo (`demo_local`, padrão no Preview do Google AI Studio):**
  Não é necessário criar `.env` nem preencher nenhuma variável de ambiente. Todas as configurações não sensíveis possuem valores padrão seguros no código (`APP_PERSISTENCE_MODE=demo_local`, `VITE_APP_PERSISTENCE_MODE=demo_local`, `API_HOST=127.0.0.1`, `API_PORT=3001`, `ENABLE_LOCAL_DEV_DATA_API=false`), e nenhuma conexão PostgreSQL é inicializada.
- **Desenvolvimento Local (`npm run dev:api`, `db:migrate`, `db:seed`, `db:import-backup`):**
  Carregam automaticamente o arquivo `.env` local (se existir) sem sobrescrever variáveis já exportadas no shell.
- **Testes Reais PostgreSQL (`npm run test:pg` — HT-TEC-005):**
  Carregam **exclusivamente** `.env.test` (nunca `.env`), garantindo que credenciais de desenvolvimento não atinjam `healthtech_dev`.
- **Segurança no Frontend:** `DATABASE_URL`, `DATABASE_ADMIN_URL`, `TEST_DATABASE_URL`, `TEST_DATABASE_ADMIN_URL` e quaisquer segredos de sessão/autenticação **nunca** usam prefixo `VITE_` e jamais são expostos ao bundle do navegador.

## 3. Provisionamento Reproduzível de `healthtech_dev`, `healthtech_test` e Role `healthtech_app`

### Opção A — Via Docker Compose (Recomendada)
```bash
docker compose up -d
```
O script `database/init/01_init_local_dbs.sh` (montado em `/docker-entrypoint-initdb.d`) cria automaticamente na inicialização do volume:
1. Banco de desenvolvimento: `healthtech_dev` (owner: `healthtech_owner`).
2. Banco exclusivo de testes: `healthtech_test` (owner: `healthtech_owner`).
3. Role de aplicação com privilégio mínimo: `healthtech_app` (`LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS`) com `CONNECT` nos dois bancos.

O serviço escuta estritamente em `127.0.0.1:5432`.

### Opção B — PostgreSQL 16+ Instalado Localmente (Sem Docker)
Revise as senhas locais em `database/scripts/setupTestDb.sql` e execute como superusuário local:
```bash
psql -U postgres -f database/scripts/setupTestDb.sql
```
Confirme na saída final que a role `healthtech_app` possui `rolsuper = f` e `rolbypassrls = f`.

## 4. Configurar `.env` (Desenvolvimento) e `.env.test` (Testes Isolados)
```bash
npm install
cp .env.example .env
```
No arquivo `.env` (ignorado pelo Git), descomente apenas o bloco de desenvolvimento:
```env
APP_PERSISTENCE_MODE=backend_dev
VITE_APP_PERSISTENCE_MODE=backend_dev
ENABLE_LOCAL_DEV_DATA_API=true
DATABASE_ADMIN_URL=postgres://healthtech_owner:change_me_local_only@127.0.0.1:5432/healthtech_dev
DATABASE_URL=postgres://healthtech_app:change_me_app_local_only@127.0.0.1:5432/healthtech_dev
```

Para executar a suíte real contra PostgreSQL (`npm run test:pg`), crie um arquivo separado `.env.test` (também ignorado pelo Git):
```env
TEST_DATABASE_ADMIN_URL=postgres://healthtech_owner:change_me_local_only@127.0.0.1:5432/healthtech_test
TEST_DATABASE_URL=postgres://healthtech_app:change_me_app_local_only@127.0.0.1:5432/healthtech_test
```
> A suíte `tests/postgresIntegration.test.ts` recusa executar se `TEST_DATABASE_ADMIN_URL` estiver ausente, se qualquer URL apontar para `healthtech_dev`/produção/host remoto ou se a role conectada possuir `SUPERUSER` ou `BYPASSRLS`.

## 5. Executar Migrations (`001..010`), Seeds e Subir Serviços Locais
```bash
npm run db:migrate
npm run db:seed
```
Em modo `backend_dev`, o acesso autenticado ocorre via `/api/v1/auth/login` (cookie `HttpOnly` `ht_session` + `X-CSRF-Token` em memória). Para testes rápidos de desenvolvimento local com bypass explícito (estritamente proibido em `production`), copie o UUID impresso de `Organização Demo Alpha` para `SERVER_DEV_TENANT_ORG_ID` no `.env` e inicie em terminais separados:
```bash
# Terminal 1 — Frontend (porta 3000)
npm run dev

# Terminal 2 — Backend REST v1 (127.0.0.1:3001)
npm run dev:api
```

## 6. Executar Verificações e Testes
```bash
npm run lint          # Tipagem estática (tsc --noEmit)
npm run build         # Build de produção do frontend (vite build)
npm test              # Suíte completa: 152 testes aprovados + 7 testes PG (SKIP sem .env.test)
npm run test:api      # Testes da API HTTP e adaptadores (16 testes)
npm run test:security # Testes de segurança, auth, sessões, RBAC, multi-tenancy e paginação (26 testes)
npm run test:pg       # Testes reais contra healthtech_test (7 testes — exige .env.test e PostgreSQL 16+)
```

## 7. Encerramento Controlado
- Pressione `Ctrl+C` nos terminais do frontend e do backend (o pool `pg` é encerrado graciosamente em `SIGINT`/`SIGTERM`).
- Para parar o PostgreSQL local mantendo os dados: `docker compose stop`.
- Para o checklist completo de validação em PostgreSQL externo, consulte `docs/PROGRAMMER_HANDOFF.md`.

