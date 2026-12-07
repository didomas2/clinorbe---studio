# Guia de Migrations, Seeds e Importação Demonstrativa — HealthTech V0.8.7

## 1. Ordem das Migrations SQL (`database/migrations/`)
1. `001_roles_and_extensions.sql` — extensão `pgcrypto`, role `healthtech_app` (`NOBYPASSRLS`), tabela `schema_migrations`, função `app_current_organization_id()` e funções de trigger de imutabilidade.
2. `002_organizations_and_core.sql` — `organizations`, `users`, `user_organization_memberships`, `clinics`, `professionals`, `professional_clinic_links`, `care_structure_profiles`, `legacy_id_mappings`, `idempotency_keys`, `audit_events`.
3. `003_patients_and_agenda.sql` — `patients`, `patient_guardians`, `patient_guardian_history`, `professional_availabilities`, `schedule_blocks`, `procedures`, `treatment_plans`, `treatment_plan_stages`, `appointments`, `waitlist_entries`.
4. `004_clinical_records.sql` — `medical_histories`, `clinical_templates`, `clinical_notes` (+ trigger), `clinical_note_amendments` (+ trigger), `clinical_form_records` (+ trigger), `patient_clinical_alerts`, `odontogram_records`, `vital_signs_records`, `clinical_documents`, `clinical_attachments`.
5. `005_finance_and_pricing.sql` — contas, categorias, centros de custo, fornecedores, `budgets` (+ trigger), `receivable_titles` (índice único parcial `budget_id`), parcelas, recebimentos, `payable_titles`, `financial_movements` (+ trigger append-only), transferências, estornos, comissões e tabelas de precificação (+ `pricing_calculation_snapshots` imutável).
6. `006_surgery_and_inventory.sql` — cirurgias, transoperatório (+ trigger), pós-op, produtos, locais, lotes, `inventory_stock_balances` (`quantity_scaled >= 0`), `inventory_movements` (+ trigger append-only), reservas e compras.
7. `007_crm_and_analytics.sql` — canais, estágios, leads, oportunidades, campanhas, investimentos, preferências de opt-out, metas gerenciais, estados de alertas e preferências do dashboard.
8. `008_rls_and_indexes.sql` — `ENABLE + FORCE ROW LEVEL SECURITY` nas 73 tabelas tenant-scoped + `organizations`, índices operacionais e privilégios mínimos para `healthtech_app`.

### Segurança e Recuperação
- O runner (`npm run db:migrate`) valida o checksum SHA-256 de cada arquivo já aplicado e executa cada nova migration em transação própria (`BEGIN` / `COMMIT` / `ROLLBACK`).
- **Nunca altere migrations já aplicadas**; crie sempre novas migrations incrementais.
- **Nunca execute drops ou truncates destrutivos automaticamente**.

---

## 2. Seeds Demonstrativos Idempotentes (2 Organizações)
- Comando: `npm run db:seed` (`database/seeds/seed.ts`).
- Cria **duas organizações sintéticas distintas** (`Organização Demo Alpha` e `Organização Demo Beta`) com UUIDs determinísticos (`DEMO_POSTGRES_SEED_IDS`), clínicas, profissionais, pacientes, contas, orçamento, estoque e canal CRM.
- Todas as inserções usam `ON CONFLICT DO NOTHING`, garantindo idempotência em execuções repetidas.

---

## 3. Importação de Backup JSON Local (10 Etapas)
- Serviço: `server/src/services/backupImportService.ts` | CLI: `npm run db:import-backup -- <arquivo.json> [--confirm]`.
- **Etapas**: (1) Leitura JSON → (2) Validação de formato → (3) Validação de `schemaVersion` → (4) Mapeamento determinístico UUID v5 (`shared/deterministicUuid.ts` preservando UUIDs válidos e mapeando IDs legados como `org-demo-01` para UUIDs reprodutíveis registrados em `legacy_id_mappings`) → (5) Validação de integridade referencial → (6) Simulação sem persistência (dry-run) → (7) Relatório de inconsistências → (8) Confirmação explícita obrigatória (`--confirm`) → (9) Importação transacional → (10) Conciliação antes/depois.
- **Preservação**: Não importa automaticamente ao iniciar o app e **jamais apaga o `LocalStorage`**.
