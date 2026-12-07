# Regras Transacionais, Concorrência e Idempotência — HealthTech V0.8.7

Este documento especifica as garantias transacionais implementadas no servidor (`server/src/database/pool.ts`, `server/src/repositories/postgres/postgresRepositories.ts`) e no esquema SQL (`database/migrations/`).

---

## 1. Isolamento de Tenant por Transação
Toda operação do backend PostgreSQL executa dentro de `db.withTenantTransaction(organizationId, fn)`:
1. Abre transação (`BEGIN ISOLATION LEVEL ...`).
2. Executa `SELECT set_config('app.current_organization_id', $1, true)` (escopo estritamente local à transação).
3. Executa apenas consultas parametrizadas com a role `healthtech_app` (`NOBYPASSRLS`).
4. Executa `COMMIT` em sucesso ou `ROLLBACK` integral em qualquer erro intermediário.

## 2. Operações Compostas Transacionais (ACID)
| Operação | Entidades Atualizadas na Mesma Transação | Proteção contra Concorrência / Duplicidade |
|---|---|---|
| **Criação de Paciente** | `organizations` (`FOR UPDATE`), `patients`, `audit_events` | Serializa geração de `internal_code` por organização; impede lost update em criações simultâneas. |
| **Agendamento** | `professionals` (`FOR UPDATE`), `schedule_blocks`, `appointments`, `audit_events` | Serializa verificação de conflito por profissional/data; respeita bloqueio restritivo; permite encaixe apenas com `allowOverbooking=true`. |
| **Conversão de Orçamento** | `budgets` (`FOR UPDATE`), `receivable_titles`, `audit_events` | Bloqueia orçamento aceito e índice único parcial `uq_receivable_titles_org_budget` impede conversão duplicada. |
| **Recebimento de Parcela/Título** | `idempotency_keys` (`FOR UPDATE`), `receivable_titles` (`FOR UPDATE`), `financial_accounts` (`FOR UPDATE`), `financial_movements` | `Idempotency-Key` garante replay seguro sem duplicar movimentação de caixa. |
| **Transferência entre Contas** | `financial_accounts` (ordenados por `id ASC FOR UPDATE` anti-deadlock), 2× `financial_movements`, `account_transfers` | Falha entre débito e crédito aciona `ROLLBACK` integral de saldos e movimentos. |
| **Consumo de Estoque** | `inventory_stock_balances` (`FOR UPDATE`), `inventory_movements` | Constraint `quantity_scaled >= 0` + lock pessimista garantem que duas requisições concorrentes sobre 1 unidade autorizem apenas 1 consumo. |
| **Evolução Finalizada + Retificação** | `clinical_notes` (`FOR UPDATE`), `clinical_note_amendments`, `audit_events` | Trigger `trg_clinical_notes_immutable` + validação server-side impedem sobrescrita pós-finalização. |

## 3. Controle Otimista de Concorrência (`row_version`)
- Entidades mutáveis possuem `row_version BIGINT NOT NULL DEFAULT 1`.
- Operações `PATCH` exigem `expectedRowVersion` (e enviam/recebem cabeçalho `If-Match` / `ETag`).
- Divergência de versão retorna `HTTP 409 VERSION_CONFLICT` sem sobrescrever alterações concorrentes.

## 4. Funcionamento Offline
- Sincronização offline completa **não** faz parte do Pacote 015 e está registrada como evolução futura.
- Em falha de conexão entre frontend e backend, o `apiClient` retorna erro explícito (`NETWORK_ERROR` / `TIMEOUT`), nunca exibe sucesso falso e nunca grava dados clínicos no `LocalStorage` como fallback silencioso em modo `production`.
