# Dívida Técnica e Evoluções Futuras — Clinorbe V0.13.0

> **Consolidação após `I014`–`I017`, Estabilizações `EST-001`/`EST-002` e Hardening de Autenticação `HT-DEV-SEG-001` (`v0.13.0`).** Classificação estrita por criticidade (`P0` a `P3`), diferenciando itens **implementados e testados em memória/loopback (385/385)** de itens **pendentes de validação em PostgreSQL 16+ real (`npm run test:pg`)**, **validação real contra Cloudflare Turnstile em navegador/ambiente homologado**, **revisão jurídica/DPA** e **integrações externas**. Ver também `docs/CUSTOMER_ZERO_VALIDATION.md` e `docs/AUTHENTICATION.md`.

---

## 1. Dívidas Técnicas Classificadas por Prioridade

### P0 — Bloqueadores Absolutos para Uso com Dados Reais (Produção)
*(Barreiras obrigatórias antes de qualquer publicação ou uso com dados reais.)*

| ID | Descrição | Estado na V0.13.0 | Destino Previsto |
| --- | --- | --- | --- |
| **DT-P0-01** | Validação efetiva do schema PostgreSQL (`001..024`), `FORCE RLS`, locks, `security_audit_events`, `document_audit_events` e `backup_import_audit_logs` append-only, triggers imutáveis, proteção do último admin, índice único condicional de CPF por organização (`021`), colunas de teleconsulta/preferências (`022`), constraints `NOT VALID` de integridade de teleconsulta e segurança de URL (`023`), tabela `turnstile_consumed_tokens` de proteção atômica contra replay (`024`) e rollback contra PostgreSQL 16+ real (`npm run test:pg`) | **Código, 24 migrations e 9 testes PG prontos; execução pendente** (sem PostgreSQL no AI Studio — ver `docs/PROGRAMMER_HANDOFF.md`) | Execução obrigatória em ambiente com PostgreSQL local/CI |
| **DT-P0-02** | Endurecimento operacional de produção para autenticação/MFA/convites: rate limiter distribuído para múltiplas instâncias (atual `SlidingWindowRateLimiter` é em memória por instância), SMTP real para recuperação de senha e convites, criptografia KMS e TOTP RFC 6238 no login, validação interativa contra o provedor Cloudflare Turnstile real em navegador/homologação e revisão jurídica/DPA do processamento anti-bot | **Fundação endurecida (`0.9.1`–`0.13.0`)** (`scrypt`, sessões opacas `HttpOnly`, CSRF, RBAC 9×60, Cloudflare Turnstile Managed + `siteverify` + proteção atômica SHA-256 anti-replay em PostgreSQL + proxy confiável + bloqueio de `demo_local` e chaves de teste em produção); rate limiter distribuído, SMTP real, KMS/TOTP, teste live Turnstile e revisão jurídica pendentes | Pós-validação PG / Pré-produção |
| **DT-P0-03** | Migração dos módulos restantes da UI para API REST v1 (Central de Documentos `/documentos` + anexos/assinaturas/compartilhamentos, Convênios & Faturamento `/convenios`, Organização & Unidades, Equipes & Tarefas, Dashboard, Analytics, Prontuário/Anamnese/Odontograma, Planos, Financeiro completo, Precificação, Cirurgias, Estoque/Execuções, CRM + personalização visual da agenda) | **Parcial** (Auth/Segurança + fluxo vertical de 6 domínios integrados; módulos não migrados explicitamente bloqueados sem fallback silencioso para `LocalStorage` nem zeros artificiais) | Ciclos futuros de migração backend |
| **DT-P0-04** | Exportação SIEM/WORM e definição jurídica/regulatória formal das políticas de retenção (prazos atualmente `null` = revisão jurídica pendente) | **Tabelas append-only `security_audit_events` (`010`), `document_audit_events` (`014`) e `backup_import_audit_logs` (`021`) + políticas configuráveis implementadas**; exportação SIEM/WORM e validação jurídica pendentes | Pré-produção |
| **DT-P0-05** | Object Storage privado + inspeção antimalware assíncrona real para binários de anexos clínicos/cirúrgicos, galeria e demonstrativos de operadoras | **Contratos e armazenamento demonstrativo IndexedDB implementados (`0.12.5`–`0.12.27`)** (`ObjectStorageProviderContract`, `UnconfiguredObjectStorageProvider`, validação por magic bytes, SHA-256 e limites configuráveis); provedor real externo e scanner antimalware não configurados por restrição R$ 0,00 | Infraestrutura de produção |
| **DT-P0-06** | Homologação regulatória TISS/TUSS e provedor real de assinatura eletrônica/digital qualificada (ICP-Brasil/SBIS) para documentos clínicos, prescrições, contratos e termos de consentimento | **Arquitetura preparatória implementada (`0.11.2`–`0.12.27`)** (`ElectronicSignatureProviderContract`, `UnconfiguredSignatureProvider`, aviso permanente `"Assinatura demonstrativa — sem validade jurídica."`, `tissOfficialComplianceClaimed: false`, `xmlOfficialTransmissionEnabled: false`) | Homologação jurídica e regulatória |

### P1 — Itens de Auditoria e Estabilização Resolvidos (`0.9.0`–`0.12.30`) e Remanescentes

| ID | Descrição | Estado Atual na V0.12.30 | Ação Recomendada |
| --- | --- | --- | --- |
| **HT-BUG-CZ-003** | Fallback silencioso para últimos 30 dias em intervalos de data customizados ausentes, inválidos ou invertidos no Dashboard e Analytics | **Resolvido (`0.12.30`)** — validação explícita em pt-BR (`validateDashboardPeriodRange()`), pausa segura dos indicadores sem números enganosos e proteção de comparação anterior e drill-down filtrado | Manter cobertura de regressão e confirmar visualmente no checklist manual |
| **HT-TEC-CZ-001** | Inconsistência potencial entre `type`, `modality`, `status` e `teleconsultation` em agendamentos (UI, API `POST`/`PATCH`, repositórios, backup e banco) | **Resolvido (`0.12.30`)** — validação unificada em estado mesclado (incluindo preservação de legados históricos/cancelados e bloqueio de reativação sem metadados), persistência de `modality`/`teleconsultation_json` em `backupImportService.ts` e migration `023` (`NOT VALID` + rollback documentado) | Aplicar e auditar migration `023` em PostgreSQL 16+ antes de `VALIDATE CONSTRAINT` |
| **HT-TEC-CZ-002** | Validação de URLs externas de teleconsulta suscetível a IPs literais, hosts locais, credenciais ou representações ambíguas, sem destaque do domínio real | **Resolvido (`0.12.30`)** — validação endurecida sem requisições de rede (`validateTeleconsultationUrl` / `inspectSafeTeleconsultationUrl`), destaque do **Domínio real de destino**, `rel="noopener noreferrer"` e aviso de limites de confiança do HTTPS | Manter políticas de URL sincronizadas entre aplicação e migration `023` |
| **HT-BUG-011** | Transições arbitrárias em `transitionGuideStatus()` sem matriz explícita nem validação de registros operacionais/financeiros | **Resolvido (`0.11.10`)** — matriz explícita (`ALLOWED_GUIDE_MANUAL_TRANSITIONS` / `validateGuideStatusTransition`) bloqueando saltos para status operacionais/financeiros e cancelamentos/reativações inconsistentes | Replicar no futuro repositório/serviço REST v1 de convênios |
| **HT-BUG-012** | Conciliação financeira desconectada de recebimentos, movimentações de caixa, retenções, múltiplas parcelas, estornos e idempotência | **Resolvido (`0.11.10`)** — `recordReconciliation()` integrada a `ReceiptRecord`, `FinancialMovement` (estritamente para depósito real), `FinancialReversal`, alocação/estorno multiparcela e idempotência + contrato `InsuranceBillingTransactionalContract` | Implementar transação SQL atômica no futuro repositório PostgreSQL |
| **HT-BUG-013** | Geração de contas a receber de convênios sem política explícita de elegibilidade/reconhecimento nem suporte a parcelamento | **Resolvido (`0.11.10`)** — validadores explícitos (`evaluateGuideReceivableEligibility`, `evaluateBatchReceivableEligibility`, `evaluateCopaymentReceivableEligibility`) bloqueando rascunhos, itens não realizados e guias/lotes inválidos, com suporte a `installmentCount` | Replicar política no endpoint REST v1 de faturamento |
| **HT-BUG-014** | Validação incompleta de compatibilidade de autorizações (cobertura, procedimento, execução) com risco de consumo indevido | **Resolvido (`0.11.10`)** — validação estrita de `organizationId`, `patientId`, `patientInsuranceId`, `operatorId`, `planId`, `procedureId`, validade e bloqueio de consumo quando `servicePerformed === false` (sem bloquear assistência clínica) | Manter invariantes na futura camada backend |
| **HT-TEC-010** | Identidade de evento faturável dependente de `billableItemKey` livre gerado pela interface (incluindo `Date.now()`) | **Resolvido (`0.11.10`)** — `canonicalEventKey` determinística derivada dos vínculos de origem reais (`buildCanonicalBillableEventIdentity`) com remoção do gerador `Date.now()` da UI | Criar índice único correspondente em futura migration backend quando o fluxo migrar |
| **HT-BUG-008** | Sincronização entre Agenda e reservas de salas exclusivas / recursos compartilháveis | **Resolvido (`0.11.0`)** — `validateAndPlanAppointmentResourceSync` aplicada atomicamente em criação, edição, reagendamento/drag-and-drop e cancelamento | Replicar quando rotas REST v1 de reservas forem migradas |
| **HT-BUG-009** | Cálculo de capacidade simultânea de recursos compartilháveis com falso positivo em intervalos contíguos ou múltiplos eventos | **Resolvido (`0.11.0`)** — algoritmo sweep-line exato (`calculatePeakSimultaneousReservations`), permitindo intervalos contíguos | Manter cobertura em testes de regressão |
| **HT-BUG-010** | Reativação de reserva cancelada sem revalidação de conflitos ou capacidade | **Resolvido (`0.11.0`)** — revalidação obrigatória em `resourceService.ts` antes de reativar | Manter invariante no futuro endpoint REST |
| **HT-DOC-001** | Sincronização de versão, inventário de módulos, RBAC e contagem de testes na documentação | **Resolvido (`0.11.0`, `0.11.9` e `0.11.10`)** — todos os documentos sincronizados para `V0.11.10` / `2.14.0` / `9×50` / `214` testes | Manter sincronização obrigatória a cada pacote |
| **HT-BUG-007** | Divergência de versão hardcoded entre `package.json`, cabeçalhos, backups e testes | **Resolvido (`0.9.0`)** — centralizado em `shared/version.ts` (`APP_VERSION`, `APP_VERSION_LABEL`) | Consumir sempre `shared/version.ts` |
| **HT-TEC-007** | Truncamento implícito além de 100 pacientes/agendamentos no adaptador vertical | **Resolvido (`0.9.0`)** — metadados explícitos de paginação (`ClinicBackendSnapshotMeta`), busca sob demanda no servidor em `AppointmentFormModal` e filtro por intervalo de datas na Agenda | Replicar paginação/busca sob demanda nos próximos módulos migrados |
| **HT-TEC-008** | Risco de operação ambígua em módulos não migrados durante modo backend | **Resolvido (`0.9.0`)** — isolamento explícito via `ModuleBackendUnavailableBanner` (incluindo `/convenios`) e guarda de `LocalStorage` | Migrar módulos progressivamente nos Pacotes 019+ |
| **HT-TEC-009** | Exibição de zeros artificiais em Dashboard/Analytics quando em modo backend | **Resolvido (`0.9.0`)** — estado explícito de indisponibilidade sem cálculos sobre cache local vazio | Conectar endpoints agregados quando Analytics migrar |
| **HT-TEC-003** | Proibição de `getStore()`/`saveStore()` no backend relacional | **Resolvido (`0.8.2`)** — repositórios granulares por entidade | Manter em todos os novos módulos |
| **HT-TEC-004** | Integração efetiva do fluxo vertical frontend↔backend | **Resolvido (`0.8.8`, ampliado em `0.9.0`–`0.9.6`)** | Estender para demais módulos |
| **HT-TEC-005** | Isolamento estrito do banco de testes `healthtech_test` | **Implementado (`0.8.8`, ampliado para 9 testes em `0.11.9`)**; execução real pendente de PG | Executar `npm run test:pg` em ambiente local |
| **HT-TEC-006** | Carregamento nativo de `.env` / `.env.test` (Node 22) | **Resolvido (`0.8.8`)** | Manter separação `.env` vs `.env.test` |
| **DT-P1-01** | Tamanho remanescente de `src/services/clinicService.ts` | Mantido controlado nos Pacotes 017 e 018 (novos domínios isolados em `organizationService.ts`, `teamService.ts`, `resourceService.ts`, `insuranceService.ts` e `insuranceBillingService.ts`) | Extrair serviços legados remanescentes conforme migração para API |
| **DT-P1-02** | Endpoints REST v1 e repositórios PostgreSQL para tabelas das migrations `011`, `012`, `013` e `014` + edição de Clínica/Profissional, Bloqueios e Lista de Espera | Migrations `011`, `012`, `013` e `014` criadas; rotas HTTP `/api/v1/organization/*`, `/api/v1/teams/*`, `/api/v1/resources/*`, `/api/v1/insurance/*`, `/api/v1/documents/*` e `/api/v1/attachments/*` pendentes | Implementar rotas e repositórios PostgreSQL no ciclo de migração backend |

### P2 — Melhorias de Manutenção, Qualidade e Automação

| ID | Descrição | Estado Atual na V0.13.0 | Ação Recomendada |
| --- | --- | --- | --- |
| **DT-P2-01** | Testes automatizados E2E em navegador real (Playwright / Testing Library) | **385 testes automatizados** cobrem regras puras, serviços, API HTTP, auth, sessões, Turnstile/hardening (`HT-DEV-SEG-001`), RBAC, multi-tenancy, `I001`–`I017` e `EST-001`/`EST-002`; verificação visual e teste live do widget Turnstile em navegador seguem pendentes | Introduzir E2E em browser no pipeline CI |
| **DT-P2-02** | Bundle principal Vite único (`dist/assets/index-*.js`) sem code-splitting por rota | Build limpo e funcional no AI Studio; aviso informativo de chunk > 500 kB | Aplicar `React.lazy` nas rotas de módulos pesados |
| **DT-P2-03** | Centralização gradual de validadores existentes para delegar a `centralValidationRules.ts` | `centralValidationRules.ts` criada e testada; validadores anteriores preservam compatibilidade | Consolidar gradualmente nos domínios legados |
| **DT-P2-04** | Capacidades avançadas de telemedicina (vídeo embarcado, gravação, transcrição, disparo automático de convites) | `I014` (Painel Executivo) e `I015` (Teleconsulta **Básica** com link HTTPS manual) concluídos em `v0.12.28`–`v0.12.29`; recursos avançados de vídeo/gravação/mensageria seguem fora do escopo | Avaliar em ciclo dedicado futuro com infraestrutura e revisão regulatória |

### P3 — Refinamentos Estéticos e Ergonômicos de Baixo Risco

| ID | Descrição | Ação Recomendada |
| --- | --- | --- |
| **DT-P3-01** | Internacionalização além de `pt-BR` / `BRL` | Configurações centralizadas em `src/lib/locale.ts`; extrair dicionário i18n apenas se houver expansão internacional |
| **DT-P3-02** | Atalhos de teclado e navegação rápida em agenda/prontuário/faturamento para recepção intensiva | Evolução ergonômica incremental pós-MVP de produção |

---

## 2. Itens Corrigidos e Eliminados em Ciclos Anteriores (`HT-DEV-PRM-014-A`)

- **Dependências não utilizadas removidas (`014-A.1`):** `@google/genai`, `dotenv`, `express`, `motion`, `autoprefixer`, `@types/express` e placeholder `GEMINI_API_KEY`.
- **Proteção de orçamentos aceitos (`014-A.2`):** corrigida `isBudgetEditable` para bloquear edição silenciosa de orçamentos já aceitos antes da conversão financeira.
- **Integridade referencial ampliada (`014-A.2`):** cobertura de `Patient/Professional` tenant, `OdontogramRecord`, `VitalSignsRecord`, `PatientClinicalAlertsRecord`, etapas de `TreatmentPlan`, conversão única `Budget → Receivable` e match de paciente em `CrmOpportunity → Budget`, além do scanner somente leitura `findHistoricalInconsistencies`.
- **Desacoplamento de serviços (`014-A.3` + `014-A.5`):** extração de 4 serviços dedicados e roteamento de 100% dos serviços e `SessionContext` via `src/repositories/persistenceAdapter.ts`.
- **Cobertura integrada (`014-A.4`):** 10 novos testes integrados cobrindo Cenários A–H e validações centralizadas.

---

## 3. Sugestões de Evolução Funcional Futura *(Separadas de Dívida Técnica)*

As capacidades abaixo **não são dívidas técnicas nem bugs** — são módulos funcionais planejados para ciclos posteriores:
- Transmissão TISS homologada (XSD oficial ANS, webservices de operadoras e importação de TUSS oficial verificada).
- Emissão fiscal (NFS-e) e conciliação bancária automática (OFX / Open Finance).
- Prescrição eletrônica e assinatura digital qualificada (ICP-Brasil).
- Portal do paciente, agendamento online e notificações externas (WhatsApp/e-mail/SMS).
- Telemedicina e interoperabilidade assistencial (HL7 FHIR / RNDS).

