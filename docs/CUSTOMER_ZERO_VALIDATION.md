# Clinorbe — Relatório de Validação Integrada Customer Zero (`V0.12.31`)

> **Escopo**: Consolidação integral dos incrementos Customer Zero `I001`–`I017` e das estabilizações **`HT-DEV-CZ-EST-001` (`v0.12.30`)** e **`HT-DEV-CZ-EST-002` / `R01` (`v0.12.31`)**, preservando integralmente o baseline `v0.12.29`, `HT-UX-CZ-001`, `HT-UX-CZ-002` e `DATA_SCHEMA_VERSION = 2.16.0`.
> **Data de referência**: 2026-12-07 | **Versão da aplicação**: `0.12.31` | **Versão do esquema local**: `2.16.0` (sem reset de `LocalStorage`).
> **Aviso crítico de prontidão**: O Clinorbe `V0.12.31` encontra-se em estágio **demonstrativo / validação controlada (`demo_local` + backend de desenvolvimento `backend_dev`)** e **NÃO está pronto para uso em produção com dados reais de pacientes** até o cumprimento dos bloqueadores P0 listados na Seção 7.

---

## 1. Matriz Real de Maturidade dos Módulos

| Módulo | Incrementos / Pacotes | Estado Real (`demo_local`) | Estado Real (`backend_dev` / PostgreSQL) | Observações Honestas |
|---|---|---|---|---|
| **Core, Marca Clinorbe e Pacientes** | `001`–`007`, `I001`, `I003`, `I003-AD01`, `I017` (`HT-UX-CZ-002`) | Implementado e validado em testes automatizados | Fluxo vertical API v1 + `postgresRepositories.ts` + Migration `021` (CPF único por org) | Duplicidade de CPF bloqueada na mesma organização (`409 DUPLICATE_CPF`); telefone familiar compartilhado permitido sem mesclagem automática. |
| **Agenda, Disponibilidade, Bloqueios e Personalização** | `003`–`007`, `I002`, `I004`, `I017` (`HT-UX-CZ-001`) | Implementado e validado em testes automatizados | Agendamentos e disponibilidade integrados na API v1; bloqueios/lista de espera/preferências visuais explicitamente desabilitados em `backend_dev` | Personalização de cartões agora exige confirmação explícita (**Salvar personalização** / **Cancelar**), com pré-visualização ao vivo e alerta de descarte. |
| **Prontuário, Evoluções, Anamnese Unificada e Alertas** | `008`, `I001`, `I004`, `I005` | Implementado (5 especialidades incluindo `ANAM-DTM`, 4 estados clínicos, versionamento e imutabilidade) | Evoluções na API v1; anamnese unificada/alertas com migrations SQL preparadas (`016`), rotas REST pendentes | Campos ausentes/desconhecidos jamais presumidos como ausência de doença ou maioridade. |
| **Odontograma FDI e Planos de Tratamento** | `008`, `I006` | Implementado (FDI, 4 estados, alternativas terapêuticas, fases, DFS para ciclos de dependência) | Migration SQL `017` preparada; rotas REST pendentes | Geração de etapas a partir de achados confirmados mantendo indicação clínica independente de aceite comercial. |
| **Orçamentos, Precificação, Financeiro e Rentabilidade** | `009`, `010`, `I007`, `I008` | Implementado (centavos inteiros, aceite parcial, 5 blocos financeiros, inadimplência, preço de trabalho, estimado × real) | Contas financeiras e orçamentos básicos na API v1; motor completo/recebíveis/repasses pendentes de migração REST (`017`/`018`) | Projeção voltada ao paciente nunca vaza custos internos ou margens. |
| **Cirurgias, Estoque e Execução de Procedimentos** | `011`, `012`, `I009` | Implementado (consumo por ficha técnica, próprio × parceiro, lotes/validades, retirada externa/maleta sem baixa dupla) | Estoque básico na API v1 (`SELECT ... FOR UPDATE`); execuções/retiradas externas com migration `018`, rotas REST pendentes | Agendamento e aceite de orçamento jamais baixam estoque automaticamente. |
| **CRM Comercial e Follow-up de Pacientes** | `013`, `I010` | Implementado (integração cadastro rápido, aceite parcial sem inflação de métricas, follow-ups idempotentes por `sourceEventKey`, redação RBAC) | Migration `019` preparada; rotas REST pendentes | Sem disparo automático de WhatsApp/e-mail real; fluxo manual/assistido explícito. |
| **Convênios e Faturamento TISS/TUSS Preparatório** | `018`, `018-AD01`, `I011` | Implementado (`executionRecordId` validado, anti-duplicidade, glosa, recurso, recuperação, conciliação e integração aos 5 blocos) | Migrations `012`/`019` preparadas; rotas REST pendentes | **Fluxo explicitamente manual/demonstrativo**: sem conectividade com operadoras, sem homologação TISS/ANS e sem transmissão XML oficial. |
| **Central de Documentos, Anexos e Assinaturas** | `019-A`, `019-P1`, `019-P2`, `I012` | Implementado (modelos por especialidade/profissional, ciclo `rascunho`/`finalizado`/`cancelado`/aditivo, impressão A4, IndexedDB) | Migrations `013`/`014`/`020` preparadas; rotas REST e Object Storage real pendentes | **Assinatura exclusivamente demonstrativa (sem validade jurídica ICP-Brasil/SBIS)**. |
| **Organização, Equipes, RBAC e Multi-Locais** | `016`, `017`, `I013` | Implementado (9 papéis × 60 permissões, 6 perfis configuráveis, matriz granular, URL direta, próprio × parceiro externo) | Auth `scrypt`, sessões `HttpOnly`, CSRF, bloqueio autoatribuição `403`, último admin `409`, revogação imediata de sessões e migration `020` | Controle RBAC em `demo_local` é apenas simulação visual/serviço local; enforcement real ocorre exclusivamente no servidor. |
| **Persistência, Backup, Integridade e Rollback** | `I016` (`v0.12.26`), `I014`, `I015`, `EST-001` (`v0.12.30`) | Implementado (SHA-256 canônico, preview detalhado, rollback via backup de segurança, anti-stale fingerprint, sync cross-tab, rejeição de agendamentos contraditórios e URLs inseguras) | Pipeline servidor 10 etapas (`backupImportService.ts` persistindo `modality` e `teleconsultation_json`) + Migrations `021`/`022`/`023` | Migrations `001`–`023` ainda **não executadas contra PostgreSQL 16+ real**. |
| **Painel Executivo e Analytics** | `014`, `I014` (`v0.12.28`), **`EST-001` (`HT-BUG-CZ-003`)** | Implementado e estabilizado (personalização explícita Salvar/Cancelar/preview isolada por usuário/org, validação estrita de períodos customizados em pt-BR sem fallback silencioso de 30 dias, aceite parcial sem duplicar revisões, clínica parceira × remuneração, estimado × apurado, RBAC e drill-down filtrado) | Desabilitado explicitamente em `backend_dev` (zero números fabricados); coluna `dashboard_preferences_json` preparada na Migration `022` | Períodos ausentes, inválidos ou invertidos pausam os indicadores com alerta claro e ação explícita **Usar período padrão**. |
| **Teleconsulta Básica** | `I015` (`v0.12.29`), **`EST-001` (`HT-TEC-CZ-001`/`002`)** | Implementado e endurecido (consistência estrita tipo/modalidade/status/metadados, validação endurecida de URL HTTPS externa rejeitando IPs literais, hosts locais, credenciais e ambiguidades, exibição do domínio real de destino e aviso de confiabilidade HTTPS, preservação de legados históricos/cancelados, cópia manual e integração clínica) | Integrado na API REST v1 (`/api/v1/appointments` `POST`/`PATCH` com validação de estado mesclado e HTTP `422`), `postgresRepositories.ts` e Migrations `022`/`023` (`NOT VALID`) | **Escopo estritamente básico**: sem vídeo embarcado, gravação, transcrição, APIs externas, prefetch/preview remoto, envio automático de mensagens ou declaração de conformidade regulatória. |

---

## 2. Requisitos Concluídos vs. Incompletos (Plano Diretor V2.4)

### Concluídos e Verificados em Testes Automatizados
- **`I001`–`I013`** (`v0.12.10`–`v0.12.23`): Marca Clinorbe, integridade clínica/pacientes, agenda semanal e locais autorizados, cadastro rápido de pacientes, fluxo clínico completo de atendimento, anamnese unificada (5 especialidades, 4 estados, versionamento) + alertas clínicos, odontograma FDI + planos terapêuticos, orçamentos com aceite parcial + contratos sem vazamento de custos internos, precificação/financeiro/rentabilidade + 5 blocos, estoque/execução por ficha técnica/maleta externa, CRM comercial + follow-ups configuráveis, convênios/faturamento integrado, documentos clínicos consolidados + impressão A4 e governança de equipes/permissões/multi-locais.
- **`I016` (`v0.12.26`)**: Persistência validada em todos os módulos (incluindo `procedureExecutions` e `externalMaterialWithdrawals`), integridade referencial/cross-tenant expandida (`storeIntegrityRules.ts`), checksum SHA-256 canônico em backups (`integrityHash.ts` + `backupService.ts` + `backupImportService.ts`), preview de restauração com contagem por módulo, confirmação explícita, rollback recuperável de backup de segurança, proteção contra escritas concorrentes/stale e quota, separação estrita `demo_local` × `backend_dev`, RBAC nas operações de backup e migration SQL local `021`.
- **`I017` (`v0.12.27`)**:
  - **`HT-UX-CZ-001`**: Painel de personalização dos cartões da agenda refatorado com rascunho local, pré-visualização ao vivo do cartão, badge de alterações não salvas, botões explícitos **Salvar personalização** / **Cancelar** / **Restaurar padrão**, toast de confirmação e aviso antes de descartar alterações pendentes.
  - **`HT-UX-CZ-002`**: Alertas de duplicidade de pacientes aprimorados com detalhes dos cadastros correspondentes (nome, código interno, telefone, CPF, nascimento/idade, situação e motivo), botão **Usar cadastro existente** na Agenda e na tela de Pacientes, confirmação explícita via checkbox para nome/telefone familiar compartilhado (sem mesclagem automática), bloqueio de CPF duplicado na mesma organização (domínio, serviço local, backend em memória `409 DUPLICATE_CPF`, repositório PostgreSQL e índice condicional não destrutivo na migration `021`), permitindo mesmo CPF entre organizações distintas e edição segura de conflitos legados.

- **`I014` (`v0.12.28` — Recuperado)**: Painel executivo estendido sem reconstrução com personalização explícita (**Salvar personalização** / **Cancelar** / **Restaurar padrão** + pré-visualização), isolamento por `(organizationId, userId)`, filtros (período, profissional, local, pagador), aceite parcial sem duplicidade de revisões, separação clínica parceira × remuneração, distinção rentabilidade estimada × apurada, comparações de período anterior, explicações de fórmula, navegação filtrada e enforcement RBAC rigoroso.
- **`I015` (`v0.12.29` — Recuperado)**: Teleconsulta básica integrada à agenda e ao prontuário com validação estrita de link HTTPS externo manual, consentimento, participação de responsável (sem presumir maioridade para data de nascimento ausente), cópia manual de detalhes, abertura de link sem alterar status/comparecimento, cobertura em backup/integridade, API REST `/api/v1/appointments` (HTTP `422` para URLs inseguras) e migration SQL local `022`.

### Incompletos ou Fora do Escopo Atual
- **Capacidades avançadas fora do escopo de teleconsulta básica**: infraestrutura própria de vídeo/áudio, gravação, transcrição, disparo automático de mensagens/links, APIs externas de telemedicina e declarações de conformidade regulatória.
- **Migração completa para Backend REST v1 + PostgreSQL**: apenas o fluxo vertical (Auth/Segurança + 6 domínios essenciais, agora incluindo teleconsulta em `/api/v1/appointments`) possui endpoints REST v1 completos; demais módulos permanecem isolados com bloqueio explícito em `backend_dev` (sem fallback silencioso para `LocalStorage`).
- **Execução real de PostgreSQL 16+ (`npm run test:pg`)**: pendente em ambiente externo com banco instalado.
- **Verificação manual visual em navegador desktop/mobile**: pendente de validação interativa pelo fundador/QA.

---

## 3. Testes Executados vs. Testes Pendentes

| Suite / Comando | Resultado Real | Quantidade | Observação |
|---|---|---:|---|
| `npm test` (31 arquivos executáveis / 46 suítes) | **APROVADO** | **373 / 373** | 0 falhas, 0 cancelamentos. Inclui `persistenceBackupRecovery.test.ts` (8), `customerZeroIntegratedValidation.test.ts` (4 — revalidando `HT-UX-CZ-001` e `HT-UX-CZ-002`), `executiveDashboardAndTeleconsultation.test.ts` (11 — `HT-BUG-CZ-003`, `HT-TEC-CZ-001` e `HT-TEC-CZ-002`) e `functionalStabilizationEst002.test.ts` (7 — `HT-DEV-CZ-EST-002`). |
| `npm run lint` (`tsc --noEmit`) | **APROVADO** | **0 erros** | Cobre `src/`, `shared/`, `server/`, `database/` e `tests/`. |
| `npm run build` (`vite build`) | **APROVADO** | **OK** | Bundle SPA compilado sem erros. |
| `npm run test:pg` (`tests/postgresIntegration.test.ts`) | **NÃO EXECUTADO (`SKIP`)** | **1 suíte / 9 testes pendentes** | PostgreSQL local ausente no ambiente sandbox; execução obrigatória em máquina externa com PostgreSQL 16+ (migrations `001`–`023`). |
| Testes E2E automatizados em navegador (Playwright/Cypress) | **NÃO EXISTE / PENDENTE** | — | Validação visual interativa depende do checklist manual na Seção 6. |

---

## 4. Defeitos Conhecidos e Dívida Técnica

### Defeitos Corrigidos em `v0.12.26`–`v0.12.31`
1. **Perda de `procedureExecutions` e `externalMaterialWithdrawals` em backup/restore (`I016`)**: corrigido em `localStorageRepository.ts`, `backupService.ts`, `backupImportService.ts` e `storeIntegrityRules.ts`.
2. **Falha intermitente de domingo em `tests/quickPatientRegistration.test.ts` (teste 10)** e **colisão de segunda/terça-feira com a seed às 09:00 em `customerZeroIntegratedValidation.test.ts` e `inventoryExecutionAndIntegration.test.ts`**: corrigidos com horários determinísticos livres de conflito.
3. **`HT-UX-CZ-001` (auto-save implícito na personalização da agenda)**: substituído por rascunho + pré-visualização + ações explícitas **Salvar personalização** / **Cancelar** + alerta de descarte (revalidado em `v0.12.30` e `v0.12.31`, preservando `locationFilter` ativo).
4. **`HT-UX-CZ-002` (aviso simples de duplicidade e ausência de bloqueio de CPF duplicado na mesma organização)**: corrigido ponta a ponta no frontend, domínio, backend em memória, repositório PostgreSQL e migration SQL `021` (revalidado em `v0.12.30` e `v0.12.31`).
5. **Desvio de fuso horário entre 21:00–23:59 (UTC-3) ao extrair data civil de timestamps UTC (`acceptedAt`/`completedAt`)**: corrigido com `toCivilDateInTimezone()` em `src/lib/date.ts`, `financialReportingRules.ts` e `executiveDashboardRules.ts`.
6. **`HT-BUG-CZ-003` (fallback silencioso para últimos 30 dias em períodos customizados inválidos/invertidos no Dashboard e Analytics)**: corrigido com `validateDashboardPeriodRange()`, alertas explícitos em pt-BR, pausa segura de indicadores e proteção de `computePreviousComparisonPeriod()` e `buildFilteredDrilldownRoute()`.
7. **`HT-TEC-CZ-001` (inconsistência potencial entre `type`, `modality`, `status` e `teleconsultation`, inclusive via `PATCH` e importação PG)**: corrigido no domínio, UI, integridade de backup, HTTP `POST`/`PATCH`, repositórios em memória/PostgreSQL, `backupImportService.ts` e migration SQL `023` com constraints `NOT VALID` (preservando registros históricos/cancelados legados, sem alterar `001`–`022`).
8. **`HT-TEC-CZ-002` (validação insuficiente de URLs externas ambíguas, IPs literais e hosts locais em teleconsultas)**: corrigido com validação endurecida sem requisições de rede, exibição destacada do domínio real de destino (inclusive no workspace clínico em `v0.12.31`) e aviso explícito sobre limites de confiança do HTTPS.
9. **`HT-DEV-CZ-EST-002` (estabilização funcional transversal em `v0.12.31`)**: corrigidos limpeza de `serviceLocationId`/`roomId`/`patientInsuranceId` e bloqueio otimista `expectedRowVersion` + RBAC na agenda; RBAC de visualização/criação clínica no perfil do paciente e `ClinicalNotesPanel`/`saveClinicalNote`; fallback real de clipboard na teleconsulta; transições de status, modal de aceite explícito, conversão condicionada a `aceito`, guarda contra dupla submissão e RBAC em orçamentos; bloqueio de etapas em planos cancelados; validação de vínculos cross-patient e cronologia em estoque/retiradas externas; bloqueio de glosa em guia cancelada e recurso em glosa encerrada; separação estrita `documents.finalize` × `documents.generate` + propagação de `effectivePermissions` na Central de Documentos; e restauração da inicialização do servidor Vite 8 (`allowedHosts: true`).

### Dívidas Técnicas Remanescentes
- **DT-P0-01**: Execução e certificação real das migrations `001`–`023` (incluindo auditoria de legados e `VALIDATE CONSTRAINT` opcional da `023`) e `npm run test:pg` em PostgreSQL 16+.
- **DT-P0-02**: Provedores reais de produção (SMTP transacional, rate limiting distribuído com Redis, MFA TOTP completo + KMS).
- **DT-P0-03**: Migração integral dos módulos restantes da UI para endpoints REST v1 e repositórios PostgreSQL granulares.
- **DT-P0-04**: Exportação SIEM/WORM e definição jurídica oficial dos prazos de retenção documental.
- **DT-P0-05**: Object Storage privado criptografado + antimalware assíncrono para anexos clínicos.
- **DT-P0-06**: Homologação regulatória TISS/TUSS/ANS e assinatura digital qualificada ICP-Brasil/SBIS.
- **DT-P2-01 / DT-P2-02**: Automação E2E em navegador real e code-splitting por rota (`React.lazy`).

---

## 5. Limitações de Segurança e Infraestrutura

- **Modo `demo_local` não é ambiente seguro para dados reais**: persiste em `LocalStorage` e `IndexedDB` do navegador sem criptografia de servidor; a troca de papel no topo é simulação demonstrativa.
- **Separação estrita preservada**: em `backend_dev`, operações não migradas (incluindo backup/restauração local e personalização visual da agenda) são bloqueadas explicitamente, sem fallback silencioso para `LocalStorage`.
- **Auditoria e integridade**: eventos de auditoria e logs de importação de backup possuem políticas append-only (`REVOKE UPDATE, DELETE` + triggers + `FORCE ROW LEVEL SECURITY` nas migrations SQL), mas ainda exigem validação real em PostgreSQL 16+.
- **Sem serviços externos pagos ou integrações reais**: sem envio automático de WhatsApp/SMS/e-mail, sem assinatura digital qualificada, sem transmissão TISS/ANS, sem infraestrutura de vídeo/gravação/transcrição em teleconsulta e sem deploy de produção.

---

## 6. Checklist de Aceite Manual em Navegador (Fundador)

1. **Agenda — Personalização de Cartões (`HT-UX-CZ-001`)**:
   - Abrir `/agenda` → clicar em **Personalizar**.
   - Alterar visualização padrão, critério de cores, cor de um item e campos visíveis → confirmar que o badge **Alterações não salvas** aparece e a **Pré-visualização do cartão** atualiza ao vivo.
   - Clicar em **Cancelar** ou **X** → confirmar o alerta de descarte (**Continuar editando** / **Descartar e fechar**) e verificar que a agenda não foi alterada ao descartar.
   - Repetir alteração e clicar em **Salvar personalização** → confirmar toast de sucesso, recarregar a página (`F5`) e validar que as preferências persistiram.
2. **Pacientes e Agendamento — Duplicidade e CPF (`HT-UX-CZ-002`)**:
   - Cadastrar um paciente com CPF válido (ex.: `234.567.890-12`) e telefone `(82) 99111-2222`.
   - Tentar cadastrar outro paciente com o **mesmo CPF** → confirmar alerta vermelho bloqueante com os detalhes do cadastro existente, botão **Usar cadastro existente** e envio bloqueado.
   - Em `/pacientes` e em `/agenda` (Novo Agendamento → Cadastro Rápido), informar o **mesmo telefone** para um familiar com nome distinto e sem CPF → confirmar alerta âmbar detalhado, explicação de telefone familiar compartilhado (sem mesclagem automática), checkbox de confirmação explícita e criação bem-sucedida de registro separado preservando campos do agendamento.
   - Clicar em **Usar cadastro existente** a partir de `/pacientes` (abre `/pacientes/:id`) e a partir de `/agenda` (seleciona o paciente preservando data/horário/profissional/observações).
3. **Painel Executivo Configurável e Validação de Datas (`I014` + `HT-BUG-CZ-003`)**:
   - Abrir `/` → testar filtros de período, profissional, local e pagador → selecionar **Personalizado** e testar data vazia e intervalo invertido (início > fim) confirmando alerta explícito em pt-BR, pausa segura dos indicadores (sem fallback para 30 dias) e botão **Usar período padrão** → clicar em **Personalizar indicadores** → alterar seleção/ordem, verificar pré-visualização, testar **Cancelar** e **Salvar personalização** → recarregar (`F5`) e alternar papel para **Recepção** confirmando ocultação de indicadores financeiros e clínicos.
4. **Teleconsulta Básica, Consistência e Segurança de URL (`I015` + `HT-TEC-CZ-001` + `HT-TEC-CZ-002`)**:
   - Em `/agenda`, criar agendamento na modalidade **Teleconsulta**, tentar salvar URL `http://`, `https://127.0.0.1/sala`, `https://localhost/sala`, `https://user:pass@meet.google.com/abc` ou `javascript:` (confirmar bloqueio), informar URL `https://` externa válida + consentimento + responsável → conferir exibição do **Domínio real de destino** e aviso sobre confiabilidade HTTPS → salvar → abrir detalhes → testar **Copiar detalhes** e link externo (confirmando que status permanece inalterado) → iniciar atendimento → registrar evolução → concluir atendimento preservando os dados da teleconsulta.
5. **Fluxo Clínico, Financeiro, Estoque, CRM, Convênios e Documentos**:
   - Iniciar atendimento na agenda → evoluir prontuário → concluir atendimento → registrar anamnese/odontograma → gerar orçamento parcial → gerar contrato (verificar ausência de custos internos) → registrar recebimento parcial → confirmar consumo de material próprio/parceiro → verificar guia de convênio e impressão A4 em `/documentos`.
6. **Backup, Preview, Restauração e Rollback (`I016`)**:
   - Em `/configuracoes`, exportar backup JSON → inspecionar arquivo (presença de `payloadSha256`, preferências de painel e teleconsulta) → selecionar arquivo para restaurar → confirmar modal de pré-visualização com contagens por módulo e selo de integridade SHA-256 → confirmar restauração → testar **Restaurar cópia de segurança anterior (Rollback)** e validar recuperação intacta.

---

## 7. Bloqueadores Priorizados Antes de Dados Reais / Produção

1. **[P0 — Crítico]** Provisionar PostgreSQL 16+ real, aplicar migrations `001`–`022` com verificação de idempotência e executar `npm run test:pg` com 100% de aprovação (confirmando `FORCE RLS`, `NOSUPERUSER NOBYPASSRLS`, triggers imutáveis e locks concorrentes).
2. **[P0 — Crítico]** Migrar todos os módulos operacionais remanescentes (Prontuário/Anamnese/Odontograma, Planos, Financeiro completo, Estoque/Execuções, CRM, Convênios, Documentos/Anexos, Organização/Equipes, Dashboard/Analytics) para endpoints REST v1 autenticados com persistência PostgreSQL transacional.
3. **[P0 — Crítico]** Configurar infraestrutura real de segurança e conformidade LGPD/saúde: TLS/HTTPS, KMS, Object Storage privado + antimalware, SMTP transacional, rate limiting distribuído (Redis), MFA TOTP completo e exportação SIEM/WORM com política jurídica de retenção.
4. **[P0 — Regulatório]** Integrar provedor homologado de assinatura eletrônica/digital qualificada (ICP-Brasil/SBIS) e validar conformidade TISS/TUSS/ANS antes de faturar operadoras em produção.
5. **[P1 — Produto]** Completar validação manual em navegador desktop/mobile, introduzir testes E2E automatizados e definir em ciclo futuro (se priorizado) eventual infraestrutura própria de vídeo/telemedicina regulada.
