# Esquema Relacional PostgreSQL — HealthTech V0.8.7 (Pacote 015)

> **Status de validação**: Todas as 8 migrations (`database/migrations/001` a `008`) foram estruturadas e verificadas quanto à sintaxe, restrições e cobertura do modelo real da aplicação. A **execução real contra PostgreSQL 16** permanece pendente de ambiente local (PostgreSQL não está instalado no ambiente de preview do Google AI Studio).

---

## 1. Estratégia Única de Acesso ao Banco (Justificativa)
- **Driver escolhido**: `pg` (`node-postgres`) com **SQL explícito 100% parametrizado (`$1, $2, ...`)**.
- **Justificativa**: Evita geração opaca de SQL, elimina lock-in de ORM e oferece controle direto sobre os recursos nativos do PostgreSQL exigidos pelo sistema de saúde:
  - Chaves estrangeiras compostas `(organization_id, entity_id)` impedindo referências entre organizações;
  - `ENABLE + FORCE ROW LEVEL SECURITY` com `set_config('app.current_organization_id', $1, true)` por transação;
  - Bloqueios pessimistas (`SELECT ... FOR UPDATE`) em agenda, contas e saldos de estoque;
  - Tipos exatos (`BIGINT` em centavos e `QTY_SCALE = 10_000`, nunca ponto flutuante monetário);
  - Triggers SQL de imutabilidade para evoluções finalizadas, orçamentos bloqueados e ledgers append-only.

---

## 2. Classificação de Tabelas (Global × Tenant Root × Tenant-Scoped)

| Classificação | Tabelas | Política RLS |
|---|---|---|
| **GLOBAL** (sem `organization_id`) | `schema_migrations`, `users` | Sem RLS por tenant (`users` representa identidade global vinculável a múltiplas organizações via `user_organization_memberships`). |
| **TENANT ROOT** | `organizations` | `ENABLE + FORCE RLS`: `id = app_current_organization_id()`. |
| **TENANT-SCOPED (73 tabelas)** | Todas as tabelas de clínicas, profissionais, vínculos, estruturas econômicas, pacientes, agenda, prontuário, financeiro, precificação, cirurgias, estoque/compras, CRM, metas/alertas, `legacy_id_mappings`, `idempotency_keys`, `audit_events` | `ENABLE + FORCE RLS`: `organization_id = app_current_organization_id()` tanto em `USING` quanto em `WITH CHECK`. |

---

## 3. Diagrama Relacional Simplificado (Fluxo Vertical + Núcleos)

```mermaid
erDiagram
  organizations ||--o{ clinics : "owns"
  organizations ||--o{ user_organization_memberships : "grants"
  users ||--o{ user_organization_memberships : "has"
  clinics ||--o{ professionals : "primary"
  clinics ||--o{ patients : "registers"
  professionals ||--o{ professional_availabilities : "defines"
  professionals ||--o{ appointments : "performs"
  patients ||--o{ appointments : "books"
  patients ||--o{ clinical_notes : "has"
  clinical_notes ||--o{ clinical_note_amendments : "amends (append-only)"
  patients ||--o{ budgets : "receives"
  budgets ||--o| receivable_titles : "converts_once"
  receivable_titles ||--o{ receipt_records : "settles"
  financial_accounts ||--o{ financial_movements : "ledger (append-only)"
  inventory_products ||--o{ inventory_stock_balances : "tracks (qty>=0)"
  inventory_products ||--o{ inventory_movements : "ledger (append-only)"
```

---

## 4. Privilégios Mínimos e Triggers de Integridade
- **Role `healthtech_app`**: `LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS`. Nunca contorna RLS.
- **Privilégios revogados em `healthtech_app`**:
  - `UPDATE` e `DELETE` revogados em `audit_events`, `clinical_note_amendments`, `financial_movements`, `inventory_movements` e `pricing_calculation_snapshots`.
  - `DELETE` revogado em `patients`, `appointments`, `clinical_notes`, `budgets`, `receivable_titles`, `payable_titles`, `surgical_cases` e `surgical_operative_records`.
- **Triggers SQL ativos**:
  - `prevent_append_only_mutation()` em tabelas append-only;
  - `prevent_finalized_clinical_mutation()` em `clinical_notes`, `clinical_form_records` e `surgical_operative_records`;
  - `prevent_locked_budget_mutation()` em `budgets`.
