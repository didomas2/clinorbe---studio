# Contratos de Persistência e Preparação para Backend — HealthTech V0.7.13

> **Escopo:** Documentação arquitetural gerada no Pacote `HT-DEV-PRM-014-A` (Incremento `014-A.5` / `014-A.6`, `schemaVersion: "2.12.0"`). O protótipo atual persiste exclusivamente em `LocalStorage` com dados sintéticos, mas toda a camada de serviços foi desacoplada da implementação concreta via `src/repositories/persistenceAdapter.ts` e contratos tipados em `src/repositories/contracts.ts`.

---

## 1. Desacoplamento da Camada de Persistência

- **Único ponto de acesso a `window.localStorage`:** `src/lib/storage.ts`.
- **Implementação concreta de protótipo:** `src/repositories/localStorageRepository.ts` (migrações versionadas `1.0.0 → 2.12.0` com backup obrigatório pré-migração e abort-on-failure).
- **Adaptador central de injeção:** `src/repositories/persistenceAdapter.ts` expõe `clinicStoreRepository`, `sessionRepository`, `safetyBackupRepository`, `configurePersistenceAdapters(...)` e `resetPersistenceAdapters()`.
- **Serviços e contextos 100% desacoplados:** `clinicService`, `patientService`, `settingsService`, `treatmentService`, `backupService`, `pricingService`, `surgeryService`, `inventoryService`, `crmService`, `analyticsService` e `SessionContext` consomem exclusivamente `persistenceAdapter.ts` e nunca importam `localStorageRepository.ts` ou `safeWriteLocalStorage`.

---

## 2. Contratos Tipados Backend-Ready (`src/repositories/contracts.ts`)

### 2.1 Operações CRUD, Paginação e Filtros
- `DomainRepositoryContract<TEntity, TCreateInput, TUpdateInput>`:
  - `list(filter: EntityQueryFilter, pagination?: PaginationParams): Promise<RepositoryResult<PaginatedResult<TEntity>>>`
  - `getById(organizationId: EntityId, id: EntityId): Promise<RepositoryResult<TEntity | null>>`
  - `create(organizationId: EntityId, input: TCreateInput, meta?: OptimisticConcurrencyMeta): Promise<RepositoryResult<TEntity>>`
  - `update(organizationId: EntityId, id: EntityId, input: TUpdateInput, meta?: OptimisticConcurrencyMeta): Promise<RepositoryResult<TEntity>>`
  - `archive?(organizationId: EntityId, id: EntityId, meta?: OptimisticConcurrencyMeta): Promise<RepositoryResult<void>>`
- `EntityQueryFilter` padroniza `organizationId` (obrigatório), `clinicId`, `search`, `status`, `dateFrom`, `dateTo`, `sortBy` e `sortOrder`.
- `PaginationParams` / `PaginatedResult<T>` evitam carga integral de coleções (`patients`, `appointments`, `financialMovements`, `inventoryMovements`, `crmLeads`) quando o backend relacional for implementado.

### 2.2 Códigos de Erro Padronizados (`RepositoryErrorCode`)
- `VALIDATION_ERROR` (HTTP 400/422)
- `NOT_FOUND` (HTTP 404)
- `CONFLICT` (HTTP 409 — ex.: conflito de agenda, conversão duplicada de orçamento, baixa duplicada de consumo cirúrgico)
- `VERSION_CONFLICT` (HTTP 409/412 — concorrência otimista / lost update)
- `DUPLICATE_OPERATION` (HTTP 409 — chave de idempotência já processada)
- `FORBIDDEN` (HTTP 403 — violação de RBAC ou tenant)
- `STORAGE_QUOTA_EXCEEDED` (específico de protótipo local)
- `PERSISTENCE_UNAVAILABLE` (HTTP 503)
- `INTEGRITY_ERROR` (violação de FK/constraint/check)
- `UNKNOWN_ERROR` (HTTP 500)

---

## 3. Operações Compostas que Exigem Transação ACID no Backend

Formalizadas em `CompositeOperationDescriptor` (`CompositeTransactionalOperationKind`), as operações abaixo modificam múltiplas entidades simultaneamente e **exigem transação SQL com rollback atômico** no backend futuro:

| Operação (`CompositeTransactionalOperationKind`) | Entidades Afetadas | Risco sem Transação ACID |
| --- | --- | --- |
| `budget_to_receivables` | `Budget`, `ReceivableTitle`, `ReceivableInstallment` | Duplicação de títulos ou orçamento marcado como convertido sem título criado |
| `receivable_receipt_and_cash` | `ReceivableTitle`, `ReceivableInstallment`, `ReceiptRecord`, `CardSettlementRecord`, `FinancialMovement` | Baixa de parcela divergente do extrato de caixa |
| `payable_payment_and_cash` | `PayableTitle`, `PaymentRecord`, `FinancialMovement` | Pagamento registrado sem saída no caixa ou vice-versa |
| `account_transfer` | `AccountTransfer`, 2x `FinancialMovement` (`out` + `in`) | Transferência unilateral corrompendo saldo entre contas |
| `financial_reversal` | `FinancialReversal`, `FinancialMovement`, entidade alvo (`ReceiptRecord`/`PaymentRecord`/`AccountTransfer`) | Estorno parcial sem reversão do status da parcela/título |
| `clinical_consumption_and_reservation` | `InventoryMovement`, `InventoryReservation`, `InventoryLot`, `InventorySerialItem`, `InventoryConsumptionPendingItem` | Baixa duplicada, estoque negativo ou reserva presa |
| `purchase_receipt_and_stock_entry` | `PurchaseOrder`, `PurchaseReceipt`, `InventoryLot`, `InventoryMovement`, opcionalmente `PayableTitle` | Recebimento físico desconectado de custo médio e pedido |
| `crm_lead_to_patient_and_appointment` | `CrmLead`, `Patient`, `CrmOpportunity`, `Appointment` | Vínculo parcial quebrando atribuição de origem |
| `demo_backup_import` | Snapshot completo + cópia de segurança prévia | Corrupção parcial da base em falha de escrita |

---

## 4. Estratégia de Identificadores (UUID)

- `src/lib/uuid.ts` gera identificadores via `crypto.randomUUID()` (com fallback RFC-4122 v4 quando indisponível).
- Registros novos criados pelo usuário já recebem UUID v4 válido, estável entre exportação/importação JSON e compatível com colunas `UUID` em PostgreSQL.
- **Ponto de atenção para migração (Dívida Técnica documentada):** os dados sintéticos de seed utilizam identificadores legíveis determinísticos (ex.: `org-demo-001`, `pat-demo-001`, `prof-demo-01`). Na migração para produção, a base produtiva iniciará limpa (sem seed sintético) usando `UUID` nativo gerado no servidor ou validado no cliente, mantendo compatibilidade estrita com `isUuidFormat()`.

---

## 5. Concorrência Otimista, Idempotência e Anexos

### 5.1 Concorrência Otimista e Idempotência (`OptimisticConcurrencyMeta`)
- Toda entidade mutável deverá possuir coluna `row_version BIGINT NOT NULL DEFAULT 1` (ou `ETag` / `expectedUpdatedAt`) validada na cláusula `UPDATE ... WHERE id = $1 AND organization_id = $2 AND row_version = $3`.
- Operações sensíveis (recebimentos, pagamentos, estornos, transferências, conversão de orçamento, baixa de consumo cirúrgico, recebimento de compras) deverão aceitar `Idempotency-Key` com tabela dedicada no backend para impedir duplicação em retentativas de rede.

### 5.2 Anexos e Binários (`AttachmentMetadataReference`)
- O protótipo **não armazena arquivos binários (PDFs, imagens, tomografias, termos assinados) no `LocalStorage`** — registra apenas metadados descritivos (`ClinicalAttachmentRecord`).
- Em produção, os binários deverão residir exclusivamente em Object Storage privado (ex.: S3/GCS/R2) criptografado em repouso, com upload/download via URLs assinadas de curta duração, hash `sha256Hex`, verificação de MIME/tamanho no servidor e controle de acesso por `organization_id` e permissão clínica.
