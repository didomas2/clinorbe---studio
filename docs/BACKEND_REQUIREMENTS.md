# Requisitos Técnicos para Futuro Backend e Produção — HealthTech V0.7.13

> **Finalidade:** Consolidar critérios técnicos neutros de fornecedor para a decisão arquitetural e implementação futura (Pacote 015+), sem contratar infraestrutura nem gerar custos nesta etapa (`V0.7.13`).

---

## 1. Banco de Dados Relacional

- **Requisitos obrigatórios:**
  - Conformidade ACID plena para transações multi-entidade (financeiro, conversão de orçamento, estoque/reservas, compras, vínculo CRM → paciente).
  - Suporte nativo a `UUID`, chaves estrangeiras compostas `(organization_id, id)`, `BIGINT` para centavos inteiros (`MoneyCents`), `NUMERIC` para quantidades fracionárias (até 4 casas decimais) e `DATE` civil sem conversão indevida de fuso horário.
  - Suporte a Row-Level Security (RLS) ou isolamento forte por `organization_id`, índices parciais para antiduplicidade (ex.: `UNIQUE (organization_id, budget_id)` em `receivable_titles` não cancelados; `UNIQUE (organization_id, surgical_material_item_id)` em baixas ativas de estoque).
  - Migrações versionadas declarativas, auditáveis e reversíveis.
- **Critério de avaliação:** PostgreSQL gerenciado (ex.: Cloud SQL, RDS, Neon ou Supabase Postgres) atende nativamente a todos os requisitos acima.

---

## 2. Backend / Camada de API

- **Arquitetura recomendada:** API REST/JSON (ou RPC tipado) stateless em TypeScript/Node.js (facilitando o **reaproveitamento direto de toda a camada pura `src/domain/`** já testada por 110 testes automatizados).
- **Obrigações da API:**
  - Reexecutar todas as validações de domínio (`src/domain/validation/centralValidationRules.ts`, regras financeiras, agenda, estoque e integridade) no servidor — nunca confiar no frontend.
  - Expor contratos paginados, filtros padronizados e códigos de erro semânticos (`src/repositories/contracts.ts`).
  - Suportar `Idempotency-Key` em mutações financeiras e de estoque, além de `ETag` / `row_version` para concorrência otimista.
  - Implementar rate limiting, validação estrita de schema de entrada (ex.: Zod) e proteção CORS/CSRF conforme modelo de sessão adotado.

---

## 3. Autenticação, Sessões e Autorização (RBAC)

- **Autenticação:** Provedor consolidado ou módulo próprio aderente a padrões modernos (senhas com Argon2id/scrypt, MFA/TOTP obrigatório para perfis clínicos e administrativos, recuperação segura de conta, revogação de sessões, proteção contra força bruta).
- **Sessões:** Cookies `HttpOnly`, `Secure`, `SameSite=Lax/Strict` ou tokens de curta duração com refresh token rotation. Jamais armazenar credenciais ou tokens sensíveis em `LocalStorage`.
- **RBAC & Multi-Tenancy:** Implementação server-side da matriz `docs/PERMISSION_MATRIX.md` e do modelo `docs/TENANCY_MODEL.md`, derivando `user_id` e `organization_id` exclusivamente do contexto autenticado.

---

## 4. Armazenamento de Arquivos e Anexos

- **Object Storage privado** (compatível com S3/GCS) com criptografia em repouso (SSE-KMS) e bloqueio de acesso público.
- Upload/download mediado por URLs assinadas temporárias emitidas após checagem de permissão no backend.
- Validação de MIME type real (magic bytes), limite de tamanho, verificação antimalware em fila assíncrona e armazenamento apenas de metadados (`AttachmentMetadataReference`) no banco relacional.

---

## 5. Auditoria, Logs e Monitoramento

- **Trilha de Auditoria Imutável (append-only):**
  - Registrar `who` (`user_id`, papel, `organization_id`), `when` (timestamp UTC), `what` (`entity_type`, `entity_id`, ação, diff/resumo seguro sem vazar dados sensíveis em logs de infraestrutura), `ip`/`user_agent` e justificativa (estornos, encaixes, retificações, ajustes de estoque).
  - Registrar também **logs de acesso/leitura a prontuários clínicos** (LGPD / rastreabilidade assistencial).
- **Observabilidade:** logs estruturados JSON (sem PHI/PII em texto aberto), métricas de latência/erro (RED), healthchecks, alertas de falha de banco/fila e rastreamento distribuído.

---

## 6. Backups, Recuperação de Desastres (DR) e Continuidade

- Backups automáticos diários criptografados + Point-in-Time Recovery (PITR) via WAL/binlog.
- Retenção mínima compatível com exigências legais de guarda de prontuários em saúde e obrigações fiscais/financeiras (política definida com assessoria jurídica antes da produção).
- **Testes periódicos de restauração** automatizados em ambiente isolado (backup não testado não é garantia de recuperação), com definição formal de RPO e RTO.

---

## 7. Segurança, Conformidade e Escalabilidade

- **Transporte e Repouso:** TLS 1.2+/1.3 obrigatório, HSTS, CSP rigoroso, criptografia de banco e backups, gestão de segredos em Secret Manager (nunca em repositório).
- **Conformidade Regulatória (Pré-requisitos para dados reais):**
  - Adequação integral à **LGPD** (bases legais, DPO, RIPD, direitos do titular, consentimento explícito para comunicações promocionais, resposta a incidentes).
  - Avaliação de requisitos **CFM / CFO / SBIS-CFM** (NGS2, assinatura digital ICP-Brasil quando aplicável a documentos/prescrições futuras, guarda de 20 anos de prontuário quando em produção).
- **Escalabilidade e Custos:**
  - Arquitetura dimensionada para começar enxuta (instância API stateless + PostgreSQL gerenciado + Object Storage) com escala horizontal sem reescrita, evitando over-engineering prematuro e monitorando custo por organização ativa.
