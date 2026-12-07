# Changelog

## [Unreleased]
### HT-ET02C-P001 — Secure Preparation for Official Version Control
- **Proteção de Propriedade Intelectual (`public/assets/aistudio/`)**: removidos 5 arquivos internos de prompts/especificações sem dependência funcional encontrados em `public/assets/aistudio/` e removido o diretório vazio correspondente, garantindo que nenhum prompt interno seja incluído no código versionado ou na saída de build (`dist/`).
- **Endurecimento do `.gitignore`**: preservadas todas as regras válidas anteriores (incluindo `!.env.example`) e adicionadas proteções organizadas contra versionamento acidental de `node_modules`, builds, cobertura, caches, logs, arquivos `.env*` e variantes locais, chaves privadas/certificados/credenciais, backups locais, exportações de dados clínicos, arquivos/dumps locais de banco de dados, configurações pessoais de IDE, arquivos temporários de sistema operacional e `public/assets/aistudio/`, mantendo integralmente versionáveis o código-fonte, migrations SQL, seeds demonstrativos, testes, documentação técnica e `bun.lock`.
- **Auditoria Estática de Segurança e Prontidão para Controle de Versão**: concluída inspeção estática de segredos, credenciais, variáveis `VITE_*`, arquivos ocultos, dados sintéticos e dependências (`bun audit`: 0 vulnerabilidades em 225 pacotes), sem alteração da versão da aplicação (`0.12.29`), do esquema de dados (`2.16.0`), das regras de negócio, da interface, das migrations SQL ou da persistência demonstrativa.

## [0.12.29] — Teleconsulta Básica (`HT-DEV-CZ-I015` — Recuperação Plano Diretor V2.4)
### Modalidade de Teleconsulta com Link HTTPS Manual, Integração ao Prontuário, API v1 e Migration `022`
- **Domínio Estrito de Teleconsulta Básica (`src/types/models.ts`, `src/lib/locale.ts`, `src/domain/agendaPreferencesRules.ts`, `src/domain/teleconsultationRules.ts`, `src/domain/appointmentRules.ts`, `src/services/clinicService.ts`)**: adicionada modalidade `modality: 'presencial' | 'teleconsulta'` (sincronizada com `type: 'teleconsulta'`) e metadados `teleconsultation` (`meetingUrl`, `platformLabel`, `patientConsentRecorded`, `patientConsentRecordedAt`, `patientConsentNotes`, `guardianParticipation`, `guardianName`, `guardianRelationship`, `notes`); validação estrita em `validateTeleconsultationUrl()` aceitando **exclusivamente** URLs `https:` válidas (rejeitando `http:`, `javascript:`, `data:`, `file:`, credenciais incorporadas, espaços/caracteres de controle, domínios inválidos ou > 500 caracteres); validação de nome obrigatório quando há participação de responsável e sinalização para menores sem presumir maioridade quando `birthDate` está ausente (`classifyPatientAge()`).
- **Fluxo Manual de Agenda, Cópia de Detalhes e Atendimento Clínico (`src/modules/appointments/AppointmentFormModal.tsx`, `src/modules/appointments/AppointmentDetailModal.tsx`, `src/modules/appointments/WeeklyCalendar.tsx`, `src/modules/appointments/DailyCalendarView.tsx`, `src/modules/clinical-records/SharedClinicalWorkspace.tsx`)**: formulário e visualização de agendamento suportam seleção de modalidade, link externo seguro via `<a href={safeUrl} target="_blank" rel="noopener noreferrer">` (sem `window.open`), cópia manual de detalhes (`buildTeleconsultationCopyText()` — **sem envio automático de mensagens**), aviso explícito de que abrir o link **não altera status nem registra comparecimento**, e integração nativa ao ciclo `startEncounter` → evolução vinculada → `completeEncounter` preservando histórico, permissões e cancelamento. **Escopo estritamente básico**: sem vídeo embarcado, gravação, transcrição, APIs externas ou alegação de conformidade regulatória.
- **Persistência, Integridade de Backup, Backend REST v1 e Migration Local `022` (`src/domain/storeIntegrityRules.ts`, `server/src/repositories/contracts.ts`, `server/src/routes/v1Routes.ts`, `server/src/repositories/memory/inMemoryBackend.ts`, `server/src/repositories/postgres/postgresRepositories.ts`, `src/services/verticalSliceAdapter.ts`, `database/migrations/022_dashboard_preferences_and_teleconsultation.sql`)**: cobertura completa em backup/restauração/validação de integridade (rejeitando URLs não HTTPS ou preferências cross-tenant em backups adulterados), validação HTTP `422 VALIDATION_ERROR` em `POST`/`PATCH /api/v1/appointments`, persistência parametrizada em PostgreSQL e migration SQL local idempotente `022` (não aplicada remotamente), preservando `schemaVersion: 2.16.0` sem reset do `LocalStorage`.
- **Suíte Permanente de Regressão (`tests/executiveDashboardAndTeleconsultation.test.ts`, `npm run test:i014-i015`)**: **7 testes permanentes** cobrindo I014 e I015 (personalização com preview/Salvar/Cancelar e isolamento por usuário/org, bloqueio RBAC, aceite parcial sem duplicidade de revisões, separação clínica parceira × remuneração, rentabilidade estimada × apurada, validação estrita HTTPS, cópia manual/fluxo clínico, backup/integridade e API REST `/api/v1/appointments`), além de correção de fuso horário em `toCivilDateInTimezone()` (`src/lib/date.ts`, `src/domain/financialReportingRules.ts`, `src/domain/analytics/executiveDashboardRules.ts`) para datas civis de aceite/conclusão (**362 / 362 aprovados** em `npm test`; `tsc --noEmit`: 0 erros; `vite build`: OK; `npm run test:pg`: `SKIP` sem PostgreSQL local).

## [0.12.28] — Painel Executivo Configurável (`HT-DEV-CZ-I014` — Recuperação Plano Diretor V2.4)
### Personalização Explícita por Usuário/Organização, Filtros Executivos, Aceite Parcial e Enforcement RBAC
- **Motor do Painel Executivo e Isolamento RBAC (`src/types/analytics.ts`, `src/types/organization.ts`, `src/data/analyticsSeedData.ts`, `src/domain/analytics/productivityAndCapacityRules.ts`, `src/domain/analytics/executiveDashboardRules.ts`, `src/services/analyticsService.ts`)**: estendido o painel executivo com filtros de **período**, **profissional**, **local de atendimento** e **pagador** (`particular`/`convenio`), comparação automática com o período anterior equivalente, explicação de fórmula por indicador, estado explícito de indisponibilidade, navegação filtrada (`buildFilteredDrilldownRoute()`) para os módulos subjacentes e catálogo cobrindo atendimentos/cancelamentos, novos pacientes/canais de aquisição, produção clínica, aceite de orçamentos (contabilizando `partialAcceptance`/`acceptedTotalCents` e excluindo revisões substituídas `supersededByBudgetId`), faturamento, caixa, carteira a receber, remuneração profissional separada da receita de clínica parceira, rentabilidade estimada × apurada, convênios deduplicados, estoque e CRM; enforcement rigoroso de RBAC ocultando indicadores financeiros/clínicos/econômicos não autorizados e bloqueio explícito em `backend_dev`.
- **Personalização com Pré-visualização e Confirmação Explícita (`src/modules/dashboard/DashboardCustomizationPanel.tsx`, `src/modules/dashboard/DashboardPage.tsx`)**: painel de personalização de indicadores isolado por `(organizationId, userId)` em `userWorkspacePreferences[].dashboardPreferences` com pré-visualização ao vivo, reordenação, ações explícitas **Salvar personalização**, **Cancelar** e **Restaurar padrão**, alerta de descarte sem `window.confirm` e confirmação visual de persistência.

## [0.12.27] — Validação Integrada Customer Zero & Correções UX (`HT-DEV-CZ-I017` — Plano Diretor V2.4)
### `HT-UX-CZ-001` (Personalização Explícita da Agenda), `HT-UX-CZ-002` (Duplicidade & CPF Único por Organização) e Validação Integrada
- **`HT-UX-CZ-001` — Personalização da Agenda com Confirmação Explícita e Pré-visualização (`src/modules/appointments/AgendaCustomizationPanel.tsx`, `src/modules/appointments/AppointmentsPage.tsx`)**: substituído o salvamento implícito a cada clique por estado local de rascunho com **pré-visualização ao vivo do cartão de agendamento**, indicador de **Alterações não salvas**, ações explícitas **Salvar personalização**, **Cancelar** e **Restaurar padrão**, aviso de confirmação antes de descartar alterações pendentes (sem `window.confirm`), toast de confirmação de persistência e bloqueio explícito em modo `backend_dev` sem fallback para `LocalStorage`.
- **`HT-UX-CZ-002` — Alertas Detalhados de Duplicidade e Unicidade de CPF por Organização (`src/domain/patientValidation.ts`, `src/services/patientService.ts`, `src/modules/patients/PatientFormModal.tsx`, `src/modules/patients/PatientsPage.tsx`, `server/src/repositories/memory/inMemoryBackend.ts`, `server/src/repositories/postgres/postgresRepositories.ts`)**: alertas de duplicidade passam a exibir dados-chave dos cadastros semelhantes (nome, código interno, telefone, CPF, data de nascimento/idade, situação e motivo), botão **Usar cadastro existente** na Agenda e na tela de Pacientes, e confirmação explícita por checkbox para novos cadastros com mesmo nome ou telefone familiar compartilhado (mantendo telefones familiares permitidos e sem mesclagem automática); bloqueado cadastro ou alteração para CPF (11 dígitos válidos) já existente na **mesma organização** (domínio, serviço local, HTTP `409 DUPLICATE_CPF` na API backend e repositório PostgreSQL parametrizado), permitindo mesmo CPF em organizações distintas e edição segura de registros legados com conflito prévio.
- **Validação Integrada Ponta a Ponta e Documentação Honesta (`tests/customerZeroIntegratedValidation.test.ts`, `docs/CUSTOMER_ZERO_VALIDATION.md`, `docs/TEST_REPORT.md`, `docs/DATA_MODEL.md`, `docs/PERMISSION_MATRIX.md`, `docs/TECHNICAL_DEBT.md`, `docs/PROGRAMMER_HANDOFF.md`)**: criada suíte permanente `npm run test:cz-validation` (4 testes integrados cobrindo `HT-UX-CZ-001`, `HT-UX-CZ-002` local e API `409 DUPLICATE_CPF`, e fluxo ponta a ponta `I003`–`I013` + `I016`), corrigida dependência de dia da semana no teste 10 de `tests/quickPatientRegistration.test.ts`, e documentada com transparência a ausência dos incrementos `I014` (`v0.12.24`) e `I015` (`v0.12.25` — Teleconsulta) na base de origem `v0.12.23` (**355 / 355 aprovados** em `npm test`; `tsc --noEmit`: 0 erros; `vite build`: OK; `npm run test:pg`: `SKIP` sem PostgreSQL local).

## [0.12.26] — Persistência, Backup e Recuperação (`HT-DEV-CZ-I016` — Plano Diretor V2.4)
### Integridade SHA-256, Cobertura Completa de Entidades, Preview, Rollback e Migration `021`
- **Cobertura Integral de Persistência e Validação Referencial/Cross-Tenant (`src/lib/integrityHash.ts`, `src/domain/storeIntegrityRules.ts`, `src/repositories/localStorageRepository.ts`, `src/hooks/useClinicData.tsx`)**: adicionada normalização explícita de `procedureExecutions` e `externalMaterialWithdrawals` em migrações e backups (preservando `schemaVersion: 2.16.0` sem reset do `LocalStorage`); expandido `validateStoreReferentialIntegrity()` para validar vínculos, IDs duplicados e isolamento `organizationId` em todas as entidades (incluindo locais/salas/recursos/equipes/tarefas/honorários/preferências/execuções/retiradas externas/convênios); implementado SHA-256 síncrono FIPS 180-4 (`computeBackupPayloadSha256()`) e sincronização cross-tab via evento `storage` em `demo_local`.
- **Backup Seguro, Preview Detalhado, Rollback Recuperável e Separação Estrita (`src/repositories/contracts.ts`, `src/repositories/persistenceAdapter.ts`, `src/services/backupService.ts`, `src/services/clinicService.ts`, `src/modules/settings/SettingsPage.tsx`, `server/src/services/backupImportService.ts`)**: `exportDemoBackup()` emite `payloadSha256` e `validateDemoBackupPayload()` / `backupImportService.ts` verificam integridade rejeitando backups adulterados, corrompidos ou incompatíveis (mantendo retrocompatibilidade com backups legados sem hash como `legacy_unhashed`); adicionados guarda RBAC, bloqueio explícito em `backend_dev`, detecção de escrita concorrente/stale (`computeCurrentStoreFingerprint()`), modal de pré-visualização com 16 contagens por módulo + selo SHA-256, e painel de rollback do backup de segurança (`getSafetyBackupSummary()` / `rollbackToSafetyBackup()`).
- **Migration SQL Local `021` e Suíte Permanente (`database/migrations/021_persistence_backup_and_cpf_uniqueness.sql`, `tests/persistenceBackupRecovery.test.ts`, `npm run test:persistence-backup`)**: criada migration SQL local idempotente (não aplicada remotamente) com `backup_import_audit_logs` append-only (`FORCE ROW LEVEL SECURITY` + `REVOKE UPDATE, DELETE` para `healthtech_app`), índice único condicional não destrutivo de CPF por organização (`idx_patients_org_cpf_digits_unique`) e índices compostos para execuções/retiradas externas; **8 testes permanentes** cobrindo integridade, SHA-256, corrupção/adulteração, órfãos/cross-tenant, RBAC/`backend_dev`, quota/stale/rollback, pipeline servidor e migration `021`.

## [0.12.23] — Equipes, Permissões e Organizações (`HT-DEV-CZ-I013` — Plano Diretor V2.4)
### Perfis Operacionais Configuráveis, Matriz Granular, Governança de Privilégios e Multi-Locais
- **Perfis Operacionais Configuráveis e Matriz Granular Módulo × Operação (`shared/rbacCatalog.ts`, `src/modules/security/SecurityCenterPage.tsx`)**: mantidos integralmente os 9 papéis canônicos × 60 permissões granulares e adicionados 6 perfis operacionais configuráveis (`owner`, `administrator`, `healthcare_professional`, `receptionist`, `assistant`, `financial_operator`) com resolução de permissões via `resolvePermissionsForConfigurableProfile()` e matriz granular por módulo e categoria de operação (`view`, `create`, `edit`, `finalize`, `cancel`, `export`, `administer`) via `evaluateModuleOperationMatrix()`, mantendo `finance.view` estritamente separado de `fees.view` (honorários individuais do profissional) e exibindo distinção explícita entre controle simulado em `demo_local` e enforcement efetivo no backend (`AUTHORIZATION_ENVIRONMENT_NOTICES`).
- **Bloqueio de Autoatribuição de Privilégios, Proteção do Último Administrador e Revogação Imediata de Sessões (`shared/rbacCatalog.ts`, `server/src/services/authService.ts`, `src/domain/organization/organizationAndTeamRules.ts`, `src/services/teamService.ts`)**: implementado `validateSelfPrivilegeAssignment()` (bloqueando autoatribuição de permissões administrativas ou autoelevação de papel no servidor com HTTP `403` e evento `SELF_PRIVILEGE_ASSIGNMENT_BLOCKED`, além de `validateMemberGovernanceUpdate()` na camada de domínio); preservada a proteção contra remoção/rebaixamento do último `org_admin` ativo (`409 LAST_ORG_ADMIN_PROTECTED`); ao inativar ou suspender um vínculo no servidor, todas as sessões ativas do usuário são revogadas imediatamente via `revokeAllUserSessions()`, preservando 100% dos registros clínicos, documentos, agendamentos e autoria histórica em ciclos de desativação e reativação (`reactivateProfessionalLink()`).
- **Isolamento de Rotas por URL Direta, Multi-Locais (Clínica Própria × Parceira Externa) e Validação de Vínculos (`src/domain/rbacRoutePolicy.ts`, `src/app/AppRouter.tsx`, `src/app/SessionContext.tsx`, `src/services/organizationService.ts`, `src/services/teamService.ts`, `database/migrations/020_documents_and_rbac_governance.sql`)**: criada política centralizada `ROUTE_PERMISSION_RULES` / `evaluateRouteAccess()` bloqueando navegação direta por URL não autorizada com registro de auditoria (`recordUnauthorizedAccess()` → `UNAUTHORIZED_ROUTE_ACCESS`); suporte a profissionais vinculados a múltiplos locais (`assignProfessionalServiceLocations()`) distinguindo clínicas próprias (`unidade_propria`) de clínicas parceiras externas (`local_externo`, `isolateRecordsFromExternalOwner: true`) sem expor registros da organização ao proprietário do local externo; validação de organização, clínica, profissional/colaborador ativo e local autorizado em `createInternalTask()` (`validateAuthorizedOperationalAssignment()`); migration SQL local idempotente `020_documents_and_rbac_governance.sql` criada (não aplicada remotamente) com colunas de cancelamento/vínculo documental, `organization_role_profiles`, `professional_service_locations`, trigger `prevent_removing_last_active_org_admin()` e RLS, preservando `schemaVersion: 2.16.0` sem reset do `LocalStorage`.
- **Suíte Permanente de Regressão (`tests/teamsPermissionsGovernance.test.ts`, `npm run test:teams-rbac-i013`)**: **5 testes permanentes** cobrindo perfis configuráveis + matriz granular e separação clínico/financeiro/administrativo, bloqueio de autoatribuição/escalonamento + proteção do último administrador + revogação imediata de sessões no backend HTTP real, desativação/reativação com preservação de autoria histórica, escopo multi-local (próprio × externo) + rejeição de IDs manipulados/cross-org, e política de rotas diretas + avisos simulado × servidor + migration `020` (**343 / 343 aprovados** em `npm test`; `tsc --noEmit`: 0 erros; `vite build`: OK; `npm run test:pg`: `SKIP` sem PostgreSQL local).

## [0.12.22] — Documentos Clínicos e Modelos (`HT-DEV-CZ-I012` — Plano Diretor V2.4)
### Consolidação da Central de Documentos, Cancelamento Imutável, Vínculos Validados e Impressão A4
- **Modelos Editáveis por Especialidade/Profissional e Autopreenchimento Autorizado (`src/types/documents.ts`, `src/domain/documentCenterRules.ts`, `src/services/documentCenterService.ts`, `src/modules/documents/DocumentTemplatesTab.tsx`, `src/modules/documents/DocumentDraftModal.tsx`)**: consolidação dos modelos de receitas, atestados, declarações, laudos clínicos, encaminhamentos, consentimentos informados, orientações pós-operatórias e contratos de tratamento com suporte a filtro e autoria por especialidade (`specialty`) e profissional (`professionalId`), configuração explícita de identificação profissional (`professionalDisplayName`, `professionalCouncil`, `professionalRegistrationNumber`, `serviceLocationId`) e autopreenchimento somente a partir de dados autorizados do paciente, profissional, atendimento e organização.
- **Ciclo de Vida Completo (`rascunho`, `finalizado`, `cancelado`, aditivos) e Imutabilidade (`src/types/documents.ts`, `src/domain/documentCenterRules.ts`, `src/domain/storeIntegrityRules.ts`, `src/services/documentCenterService.ts`, `src/modules/documents/DocumentViewerModal.tsx`, `src/modules/documents/DocumentCenterPage.tsx`)**: adicionado estado `'cancelado'` distinto de rascunhos, finalizados e retificações/aditivos, com `cancelDocument()` exigindo justificativa mínima, permissão RBAC (`documents.finalize` / `documents.authorizations.revoke`) e registro preservado de autoria, motivo e timestamp; bloqueio rigoroso de edição, re-finalização, cancelamento duplicado ou exclusão de documentos finalizados/cancelados; validação de vínculos com `clinicalNoteId`, `appointmentId`, `serviceLocationId`, responsável legal (`legalGuardian`) e responsável financeiro (`financialResponsible`), mantendo consentimento clínico estritamente separado do aceite comercial, sem assinatura digital jurídica falsa e sem geração clínica automatizada por IA.
- **Anexos Vinculados a Registros Clínicos e Impressão A4 Limpa (`src/services/attachmentService.ts`, `src/modules/documents/SafeDocumentRenderer.tsx`, `src/modules/documents/DocumentViewerModal.tsx`, `src/index.css`)**: validação estrita de vínculos paciente/clínica/organização/documento/evolução clínica nos anexos (`attachmentService.ts`) com proteção contra vazamento cross-org e cross-patient; estilos `@media print` A4 dedicados e renderização segura sem `dangerouslySetInnerHTML` preservando aviso de prontuário/documento demonstrativo e opção de exportação/impressão nativa do navegador.
- **Suíte Permanente de Regressão (`tests/clinicalDocumentsAndTemplates.test.ts`, `npm run test:documents-i012`)**: **5 testes permanentes** cobrindo modelos por especialidade/profissional + autopreenchimento autorizado, ciclo de vida completo (rascunho → finalizado → aditivo → cancelado) com imutabilidade e validação de responsável legal/financeiro, vínculo validado de evoluções clínicas e anexos sem mistura entre pacientes/organizações, separação consentimento × aceite comercial + RBAC e modo backend/falha de armazenamento/backup `2.16.0`.

## [0.12.21] — Convênios, Execução de Procedimentos e Faturamento Integrado (`HT-DEV-CZ-I011` — Plano Diretor V2.4)
### Vínculo Validado com Execuções Confirmadas, Anti-Duplicidade e Distinção Financeira Completa
- **Validação Estrita de `executionRecordId` e Independência de Fluxos (`src/domain/insurance/insuranceRules.ts`, `src/services/insuranceBillingService.ts`, `src/modules/insurance/InsuranceGuidesAndBillingTab.tsx`)**: implementado `validateGuideItemExecutionLink()` e integrado a `insuranceBillingService.createGuide()`, exigindo que todo `executionRecordId` vinculado exista na organização ativa, esteja concluído (`status === 'concluido'`), corresponda ao mesmo paciente, procedimento, profissional, clínica, local de atendimento, agendamento e etapa do plano de tratamento, rejeitando registros inexistentes, cancelados, em andamento ou incompatíveis antes da persistência; bloqueio de faturamento duplicado do mesmo `executionRecordId` entre guias ativas mesmo com chaves arbitrárias distintas (`billableItemKey`), preservando execução clínica, consumo de estoque, faturamento e pagamento como fluxos independentes; seletor opcional de execuções clínicas confirmadas adicionado na emissão de guias.
- **Distinção Financeira de Convênios e Integração aos 5 Blocos (`src/domain/insurance/insuranceRules.ts`, `src/domain/financialReportingRules.ts`, `src/modules/insurance/InsuranceGlosasReconciliationReportsTab.tsx`)**: implementado `computeInsuranceFinancialDistinction()` e integrado via `insuranceBreakdown` a `computeFiveBucketFinancialReconciliation()`, distinguindo explicitamente **produção clínica**, **faturado (operadora + coparticipação)**, **aprovado + recuperado**, **glosas abertas/definitivas**, **recebido em caixa (líquido de estornos)**, **retenções documentadas**, **saldos em aberto**, **receita de clínica parceira** e **remuneração profissional** sem dupla contagem; adicionada faixa consolidada de separação financeira na aba de Conciliação de Convênios.
- **Governança RBAC, Fluxo Manual Explícito e Migration Local (`src/services/insuranceBillingService.ts`, `database/migrations/019_crm_followup_and_insurance_execution.sql`)**: adicionadas opções retrocompatíveis `InsuranceWriteOptions` com validação RBAC (`insurance.guides.manage`, `insurance.billing.manage`, `insurance.glosas.manage`, `insurance.appeals.manage`, `insurance.reconciliation.manage`) nos métodos de escrita de faturamento; mantidos avisos explícitos de fluxo manual/demonstrativo (`MANUAL_INSURANCE_WORKFLOW_DISCLAIMER`, `DEMO_GUIDE_PRINT_DISCLAIMER`, `TISS_XML_UNAVAILABLE_NOTICE`, `tissOfficialComplianceClaimed: false`, `xmlOfficialTransmissionEnabled: false`) sem declarar conectividade real com operadoras ou homologação TISS/ANS; artefato SQL local idempotente `019_crm_followup_and_insurance_execution.sql` criado (não aplicado remotamente), mantendo `schemaVersion: 2.16.0` sem reset do `LocalStorage`.
- **Suíte Permanente de Regressão (`tests/insuranceExecutionAndBilling.test.ts`, `npm run test:insurance-execution`)**: **5 testes permanentes** cobrindo validação/rejeição de `executionRecordId` e bloqueio de duplicidade, independência entre execução clínica/consumo/guia/recebível, ciclo completo (preço contratual congelado, aprovação parcial, coparticipação separada, glosa, recurso, recuperação, retenção, conciliação parcial, idempotência, estorno e anti-duplicidade), distinção financeira completa + integração com os 5 blocos (incluindo clínica parceira × remuneração profissional) e fluxos manuais/RBAC/modo backend/falha de armazenamento/backup `2.16.0` (**333 / 333 aprovados** em `npm test` nas 43 suítes executáveis; `tsc --noEmit`: 0 erros; `vite build`: OK; `npm run test:pg`: `SKIP` sem PostgreSQL local).

## [0.12.20] — CRM Comercial e Acompanhamento de Pacientes (`HT-DEV-CZ-I010` — Plano Diretor V2.4)
### Pipeline com Aceite Parcial, Deduplicação de Revisões e Follow-ups Configuráveis
- **Integração Cadastro Rápido ↔ CRM, Indicação Profissional e Deduplicação Segura (`src/types/crm.ts`, `src/domain/crm/crmLeadAndDuplicateRules.ts`, `src/services/crmService.ts`)**: adicionado suporte a indicação profissional (`referringProfessionalId`, `referringProfessionalName`, `referralNotes`) preservando atribuição original; implementado `syncLeadFromQuickPatient()` integrando cadastro rápido de pacientes ao CRM sem duplicar leads e sinalizando telefones familiares compartilhados (`sharedFamilyPhoneWarning`) sem jamais mesclar registros automaticamente; bloqueada reatribuição silenciosa de paciente em `linkLeadToPatient()` e reforçada validação de vínculos organização/clínica/paciente/agendamento/orçamento.
- **Correção de `linkBudgetToOpportunity()`, Aceite Parcial e Métricas sem Inflação (`src/domain/crm/crmAnalyticsAndAttributionRules.ts`, `src/services/crmService.ts`, `src/modules/crm/CrmBudgetsTab.tsx`)**: corrigidos `linkBudgetToOpportunity()` e `moveOpportunityStage()` para utilizar `acceptedTotalCents` em orçamentos com `partialAcceptance` (em vez do `netTotalCents` integral), registrar `remainingUnacceptedValueCents` e rejeitar vínculos com revisões substituídas, canceladas ou de outro paciente/clínica; `computeCrmCommercialMetrics()` deduplica orçamentos apresentados/aceitos/contratados por família (`budgetFamilyId ?? id`), exclui revisões substituídas (evitando inflação de conversão e dupla contagem) e restringe o custo variável de ROI aos itens aceitos (`acceptedItemIds`).
- **Tarefas de Follow-up Configuráveis, Pós-operatório e Separação RBAC (`src/domain/crm/crmPipelineAndTaskRules.ts`, `src/domain/crm/crmLabelsAndDefaults.ts`, `src/services/crmService.ts`, `src/modules/crm/CrmTasksTab.tsx`)**: implementados `buildFollowUpSourceEventKey()`, `buildConfigurableFollowUpCandidates()`, `generateFollowUpTasksFromEvents()` e `recordFollowUpContactAttemptAndReview()` cobrindo faltas em agendamentos, orçamentos pendentes, aceite parcial, acompanhamento pós-operatório (reutilizando `PostOpFollowUpPlan`, `SurgicalProtocolTemplate.followUpDayOffsets` e `postOpContacts`) e manutenção periódica com respeito a opt-out e deduplicação por `sourceEventKey`; `filterAndSanitizeTasksForPermissions()` oculta detalhes clínicos de follow-ups pós-operatórios para perfis administrativos sem `clinical_records.view`, e revisão clínica exige permissão clínica sem diagnóstico automatizado ou envio automático de mensagens.
- **Suíte Permanente de Regressão (`tests/crmFollowUpAndPipeline.test.ts`, `npm run test:crm-followup`)**: **6 testes permanentes** cobrindo cadastro rápido + família compartilhada, aceite parcial + deduplicação de revisões, bloqueio de vínculos incompatíveis, geração idempotente de follow-ups + opt-out, separação RBAC clínico/administrativo + revisão pós-operatória e modo backend/falha de armazenamento/backup.

## [0.12.19] — Estoque e Execução de Procedimentos (`HT-DEV-CZ-I009` — Plano Diretor V2.4)
### Execução por Ficha Técnica, Retirada Externa sem Baixa Dupla e Disponibilidade Preventiva
- **Consumo por Ficha Técnica e Separação Próprio × Parceiro (`src/types/inventory.ts`, `src/types/models.ts`, `src/repositories/contracts.ts`, `src/domain/inventory/procedureExecutionAndExternalRules.ts`, `src/services/inventoryService.ts`, `src/modules/inventory/InventoryConsumptionTab.tsx`)**: implementados `ProcedureExecutionRecord`, `buildEstimatedMaterialsFromTechnicalSheet()`, `deriveExecutionIdempotencyKey()` e `inventoryService.confirmProcedureMaterialConsumption()` com pré-preenchimento a partir da ficha técnica vigente, ajuste clínico de quantidades reais, registro de materiais adicionais e itens previstos não utilizados, rastreabilidade de lote vinculada a paciente/procedimento/profissional, rejeição de lotes vencidos ou bloqueados (`quarentena`/`interditado`/`em_recolhimento`/`esgotado`), bloqueio de execução/consumo duplicado por chave de idempotência e registro separado de materiais fornecidos por clínicas parceiras/hospitais sem deduzir estoque próprio nem inflar custo próprio; execução, consumo de estoque, prontuário e faturamento permanecem independentes, e agendamentos ou aceite de orçamento jamais geram baixa automática.
- **Retirada Externa (Maleta) e Conciliação sem Baixa Dupla (`src/types/inventory.ts`, `src/domain/inventory/procedureExecutionAndExternalRules.ts`, `src/services/inventoryService.ts`, `src/modules/inventory/InventoryConsumptionTab.tsx`)**: implementados `ExternalMaterialWithdrawal`, `validateExternalWithdrawalReconciliation()`, `createExternalMaterialWithdrawal()` (transferência rastreável origem → maleta preservando estoque consolidado da organização) e `reconcileExternalMaterialWithdrawal()` (baixa de consumo efetivo exclusivamente a partir da maleta + transferência de retorno das sobras íntegras para a origem), garantindo conservação matemática exata sem dupla dedução.
- **Alertas Preventivos para Procedimentos Próximos, Governança e Migration Local (`src/domain/inventory/procedureExecutionAndExternalRules.ts`, `src/modules/inventory/InventoryOverviewTab.tsx`, `src/services/inventoryService.ts`, `database/migrations/018_finance_pricing_inventory_execution.sql`)**: implementado `buildUpcomingProcedureAvailabilityAlerts()` cruzando agendamentos, cirurgias e etapas agendadas dos próximos 14 dias com fichas técnicas vigentes e saldo próprio disponível; reforçados guarda RBAC (`inventory.manage`), isolamento organizacional e rejeição explícita em modo backend (`production`/`backend_dev`) nos fluxos de estoque; artefato SQL local idempotente `018_finance_pricing_inventory_execution.sql` criado (não aplicado remotamente) preservando `schemaVersion: 2.16.0` sem reset do `LocalStorage`.
- **Suíte Permanente de Regressão e Integração Ponta a Ponta (`tests/inventoryExecutionAndIntegration.test.ts`, `npm run test:inventory-execution`)**: **6 testes permanentes** cobrindo não baixa em agendamento/aceite, consumo por ficha técnica com material próprio/parceiro/lotes vencidos/bloqueados/duplicidade, retirada externa + consumo + retorno sem baixa dupla, alertas de disponibilidade futura, fluxo ponta a ponta `I008 + I009` (orçamento aceito parcialmente → contas a receber → execução/consumo → recebimento/desconto/estorno → rentabilidade e 5 blocos + backup `2.16.0`) e RBAC/modo backend/falha de armazenamento (**322 / 322 aprovados** em `npm test` nas 42 suítes executáveis; `tsc --noEmit`: 0 erros; `vite build`: OK; `npm run test:pg`: `SKIP` sem PostgreSQL local).

## [0.12.18] — Finanças, Precificação e Rentabilidade (`HT-DEV-CZ-I008` — Plano Diretor V2.4)
### Motor de Precificação Aprimorado, Contas a Receber de Aceite Explícito e Rentabilidade Multidimensional
- **Motor de Precificação com Inadimplência, Preço de Trabalho e Validação Estrita (`src/types/pricing.ts`, `src/domain/pricing/careStructureRules.ts`, `src/domain/pricing/pricingEngine.ts`, `src/services/pricingService.ts`, `src/modules/pricing/PricingEngineTab.tsx`)**: adicionado risco de inadimplência (`'inadimplencia'`, `defaultRiskRateBp`/`defaultRiskBase`), suporte a preço de trabalho (`workingPriceCents`) com alertas quando abaixo do ponto de equilíbrio ou preço-alvo, validação explícita de alíquotas/bases desconhecidas/bases circulares/IDs duplicados (`validateProportionalDeductionRules()`) evitando dupla contagem, separação clara entre custo fixo, custo variável, renda profissional e lucro do negócio, preservação de snapshots históricos e reforço de escopo organizacional, RBAC e rejeição em modo backend.
- **Contas a Receber, Descontos em Saldo Aberto e Reconciliação dos 5 Blocos (`src/domain/budgetRules.ts`, `src/domain/financialReportingRules.ts`, `src/services/clinicService.ts`, `src/modules/finance/FinanceOverviewTab.tsx`)**: geração de recebíveis restrita exclusivamente a orçamentos explicitamente aceitos (inclusive aceite parcial) com bloqueio de duplicidade de títulos/parcelas; adicionado `applyReceivableDiscount()` reduzindo apenas parcelas em aberto em centavos inteiros sem jamais exceder o saldo pendente; implementado `computeFiveBucketFinancialReconciliation()` distinguindo explicitamente **Valores Contratados**, **Produção Clínica**, **Receita (Competência)**, **Caixa Recebido** e **Repasses Profissionais**.
- **Rentabilidade Multidimensional Estimado × Real (`src/domain/pricing/profitabilityRules.ts`, `src/modules/pricing/ProfitabilityAndBreakEvenTab.tsx`)**: estendida análise por procedimento, profissional, local (separando faturamento da clínica parceira da remuneração profissional), pagador (particular, convênio e responsável financeiro) e período, comparando custo estimado pela ficha técnica com custo real confirmado de estoque próprio sem apresentar estimativas como despesas confirmadas.
- **Suíte Permanente de Regressão (`tests/financePricingProfitability.test.ts`, `npm run test:finance-pricing`)**: **5 testes permanentes** cobrindo motor de precificação/inadimplência/preço de trabalho/validações, bloqueio de orçamento não aceito + aceite parcial + desconto + recebimento parcial + estorno + 5 blocos, rentabilidade multidimensional Estimado × Real e RBAC/isolamento/modo backend/preservação histórica.

## [0.12.17] — Orçamentos, Negociação, Aceite Parcial e Contratos (`HT-DEV-CZ-I007` — Plano Diretor V2.4)
### Orçamentação a partir do Plano, Versionamento, Aceite Parcial e Contratos Seguros
- **Orçamentação a partir do Plano e Preservação de Snapshot de Preços (`src/types/financial.ts`, `src/domain/budgetRules.ts`, `src/services/clinicService.ts`, `src/modules/treatment-plans/TreatmentPlanDetailModal.tsx`, `src/modules/finance/BudgetFormModal.tsx`)**: implementados `buildQuotationItemsFromTreatmentPlan()` e `createBudgetFromTreatmentPlan()` permitindo gerar orçamentos a partir de alternativas terapêuticas, fases ou procedimentos selecionados, reutilizando o snapshot aprovado de precificação (`PricingCalculationSnapshot.approvedPriceCents`) ou honorário de referência e congelando o preço histórico no orçamento (`pricingSnapshotId`, `pricingUnitSnapshotCents`, `pricingSnapshotCapturedAt`) mesmo quando a precificação ou o catálogo forem alterados posteriormente; validade configurável por `validityDays` (`computeConfigurableValidUntil()`).
- **Versionamento, Negociação, Aceite Parcial e Bloqueio de Duplicidades (`src/domain/budgetRules.ts`, `src/services/clinicService.ts`, `src/modules/finance/BudgetsTab.tsx`, `src/modules/finance/BudgetConvertModal.tsx`)**: implementados `createBudgetRevision()` (versões sequenciais `v2`, `v3` preservando versões anteriores como histórico imutável `supersededByBudgetId`), `recordBudgetNegotiation()` (`negotiationHistory`) e `acceptBudget()` com aceite integral ou parcial por itens ou fases utilizando aritmética determinística em centavos inteiros (`BigInt` half-up via `deterministicProportionalCents()` e `allocateInstallmentsCents()`); bloqueio estrito de aceite duplicado e de geração duplicada de títulos a receber dentro da mesma família de orçamento (`budgetFamilyId`); conversão em `ReceivableTitle` respeita estritamente os valores congelados do aceite parcial e preserva independência entre aceite comercial, consentimento e execução clínica.
- **Contratos sem Vazamento de Custos/Margens e Separação de Responsáveis (`src/domain/budgetRules.ts`, `src/domain/documentTemplateRules.ts`, `src/services/documentCenterService.ts`, `src/modules/finance/BudgetPrintPreview.tsx`, `src/modules/documents/ServiceAgreementModal.tsx`)**: criada projeção estritamente filtrada `buildPatientFacingQuotationView()` + guarda `containsForbiddenInternalCostLeak()` garantindo que custos internos e margens de lucro **nunca** sejam expostos em orçamentos impressos/exportados ou contratos gerados; separação explícita entre **Responsável Legal** (`legalGuardian*`) e **Responsável Financeiro** (`financialResponsible*`); `createServiceAgreementFromBudget()` reforçada com RBAC (`documents.contracts.manage`, `documents.finalize`), bloqueio de orçamentos substituídos e rejeição de itens não aceitos em aceite parcial, sem gerar títulos a receber automaticamente e preservando contratos finalizados imutáveis; migration local idempotente `database/migrations/017_odontogram_planning_quotations_contracts.sql` preparada (não aplicada remotamente), mantendo `schemaVersion: 2.16.0` sem reset do `LocalStorage`.
- **Suíte Permanente de Regressão (`tests/quotationsAndContracts.test.ts`, `npm run test:quotations-contracts`)**: **4 testes permanentes** cobrindo geração por alternativa/fase + preservação de snapshot de preço, versionamento/negociação/aceite parcial com aritmética determinística em centavos e bloqueio de duplicidades, geração de contrato sem vazamento de custos/margens e com distinção entre responsável legal e financeiro, além de RBAC, isolamento organizacional, modo `production` explícito e propagação de falhas de armazenamento (**311 / 311 aprovados** em `npm test` nas 38 suítes executáveis; `tsc --noEmit`: 0 erros; `vite build`: OK; `npm run test:pg`: `SKIP` sem PostgreSQL local).

## [0.12.16] — Odontograma e Planejamento de Tratamento (`HT-DEV-CZ-I006` — Plano Diretor V2.4)
### Validação FDI, Ciclo de Vida em 4 Estados e Planejamento Modular
- **Odontograma Clínico Validado e 4 Estados de Ciclo de Vida (`src/types/models.ts`, `src/domain/odontogramRules.ts`, `src/services/clinicService.ts`, `src/modules/clinical-records/InteractiveOdontogram.tsx`)**: validação rigorosa de notação FDI, compatibilidade com modo de dentição (`permanent` / `deciduous` / `mixed`), faces anatômicas (rejeitando combinação de `'whole'` com faces individuais) e data/hora clínica real; classificação explícita em 4 estados (`current_finding`, `planned_procedure`, `completed_treatment`, `historical_record`); preservação de registros finalizados, autoria original e retificações vinculadas; criação direta de etapas no plano de tratamento a partir de achados clínicos confirmados e finalizados (`createTreatmentStageFromOdontogramFinding()`).
- **Alternativas Terapêuticas, Fases, Dependências e Independência de Fluxos (`src/domain/treatmentPlanRules.ts`, `src/services/treatmentService.ts`, `src/modules/treatment-plans/TreatmentPlanFormModal.tsx`, `src/modules/treatment-plans/TreatmentPlanDetailModal.tsx`)**: suporte completo a alternativas terapêuticas (`alternatives`), fases ordenadas (`phaseName`, `phaseOrder`), dependências entre etapas com detecção DFS de ciclos (`detectTreatmentStageDependencyCycle()`) e verificação de pré-requisitos na conclusão, regiões anatômicas, dentes/faces FDI, prevenção de etapas duplicadas e validação estrita de vínculos paciente/organização/RBAC, mantendo indicação clínica, aceite comercial, consentimento e execução independentes.
- **Suíte Permanente de Regressão (`tests/odontogramAndTreatmentPlanning.test.ts`, `npm run test:odontogram-planning`)**: **4 testes permanentes** cobrindo validação FDI/dentição/faces/timestamps, ciclo de vida em 4 estados + imutabilidade/retificação + geração de etapa a partir de achado confirmado, alternativas/fases/dependências cíclicas/duplicidades e RBAC/isolamento/modo backend/falha de armazenamento.

## [0.12.15] — Anamnese Unificada e Alertas Clínicos (`HT-DEV-CZ-I005` — Plano Diretor V2.4)
### Anamnese Unificada, Versionamento Histórico e Alertas Clínicos com RBAC
- **4 Estados Clínicos Explícitos e Histórico de Versões (`src/types/models.ts`, `src/lib/locale.ts`, `src/domain/clinicalRecordRules.ts`, `src/domain/anamnesisAndAlertsRules.ts`, `src/services/clinicService.ts`, `src/modules/clinical-records/AnamnesisPanel.tsx`)**: estendido `ClinicalFieldStatus` de forma retrocompatível para `'unanswered' | 'unknown' | 'denied' | 'informed'` (`Não respondido`, `Desconhecido`, `Nega`, `Confirmado / Presente`) garantindo que campos ausentes ou desconhecidos **nunca** sejam tratados como ausência de doença ou risco clínico; `saveMedicalHistory()` passa a incrementar `versionNumber` e anexar `MedicalHistoryVersionEntry` em `history` (autor, data/hora, snapshot anterior/atual, lista de campos alterados e nota opcional de revisão), exibido em seção expansível no painel da anamnese.
- **Modelos por Especialidade (5 Especialidades) e Proteção de Fichas Finalizadas (`src/data/clinicalTemplatesSeed.ts`, `src/domain/clinicalTemplateRules.ts`, `src/repositories/localStorageRepository.ts`, `src/modules/clinical-records/TemplateAnamnesisPanel.tsx`, `src/modules/clinical-records/SharedClinicalWorkspace.tsx`)**: adicionado modelo neutro `ANAM-DTM` (`Anamnese de DTM e Dor Orofacial`, categoria `'dtm'`) completando a cobertura de **Odontologia**, **Cirurgia Bucomaxilofacial**, **Implantodontia**, **DTM / Dor Orofacial** e **Pediatria** (sem diagnósticos automáticos, escores de risco ou recomendações de IA); migração não destrutiva inclui `ANAM-DTM` em armazenamentos existentes mantendo `schemaVersion: 2.16.0` sem resetar o `LocalStorage`; `saveClinicalFormRecord()` reforça validação de escopo/propriedade, bloqueia sobrescrita de fichas finalizadas e valida rigorosamente retificações vinculadas (`parentRecordId`).
- **Alertas Clínicos Consolidados, Deduplicação, Detecção de Contradições e RBAC (`src/domain/anamnesisAndAlertsRules.ts`, `src/modules/clinical-records/ClinicalAlertsPanel.tsx`, `src/modules/patients/PatientProfilePage.tsx`, `src/services/clinicService.ts`, `database/migrations/016_encounter_workflow_anamnesis_history_alerts.sql`)**: `buildUnifiedClinicalAlertsView()` consolida alertas dedicados, anamnese básica legada e fichas estruturadas com origem, data de revisão, profissional e deduplicação de avisos repetidos; contradições explícitas (`present` × `denied` entre fontes) são destacadas e exigem revisão clínica explícita via `resolveClinicalAlertContradiction()` com justificativa obrigatória sem sobrescrever silenciosamente fontes históricas; painel compacto expansível no Perfil do Paciente e Prontuário com eliminação da caixa duplicada de alertas legados; proteção RBAC estrita via `clinical_records.view` ocultando alertas e resumo clínico para recepção, financeiro e administrativos sem vínculo clínico, mantendo a Agenda geral livre de detalhes clínicos sensíveis; migration SQL `016` preparada localmente com RLS (não aplicada remotamente).
- **Suíte Permanente de Regressão (`tests/anamnesisAndClinicalAlerts.test.ts`, `npm run test:anamnesis-alerts`)**: **6 testes permanentes** cobrindo as 5 especialidades e migração não destrutiva, 4 estados explícitos, versionamento da anamnese e imutabilidade/retificação de fichas, deduplicação e detecção/resolução explícita de contradições, RBAC/isolamento/falha de storage/erro explícito em `backend_dev`/backup/SQL `016` e renderização SSR (**303 / 303 aprovados** em `npm test` nas 36 suítes executáveis; `tsc --noEmit`: 0 erros; `vite build`: OK; `npm run test:pg`: 9 testes `SKIP` sem PostgreSQL local).

## [0.12.14] — Fluxo Clínico Agenda → Prontuário → Evolução → Conclusão (`HT-DEV-CZ-I004` — Plano Diretor V2.4)
### Fluxo Clínico Integrado a partir da Agenda
- **Regras de Domínio e Transições Seguras (`src/domain/encounterWorkflowRules.ts`, `src/types/models.ts`, `src/domain/clinicalRecordRules.ts`, `src/services/clinicService.ts`)**: adicionados metadados opcionais de atendimento em `Appointment` (`encounterStartedAt`, `encounterCompletedAt`, `encounterHistory`) e `templateKey` opcional em `ClinicalNote`; implementados `startEncounter()` (`agendado`/`confirmado` → `em_atendimento`, idempotente se já `em_atendimento`, bloqueando cancelado, não compareceu, já concluído, outro tenant e perfis sem permissão clínica) e `completeEncounter()` (`em_atendimento` → `concluido`, bloqueando conclusão duplicada, mantendo rascunhos separados sem finalização automática e **nunca** gerando títulos financeiros, pagamentos, baixas de estoque, conclusão automática de planos ou consentimentos); operação em modo `backend_dev` retorna erro explícito sem fallback para `LocalStorage`.
- **Integração UI Agenda ↔ Prontuário ↔ Evoluções (`src/modules/appointments/AppointmentDetailModal.tsx`, `src/modules/clinical-records/SharedClinicalWorkspace.tsx`, `src/modules/clinical-records/ClinicalNotesPanel.tsx`, `src/modules/patients/PatientProfilePage.tsx`, `src/modules/clinical-records/ClinicalRecordsPage.tsx`)**: seção `"Fluxo clínico do atendimento"` no detalhe do agendamento com `"Iniciar atendimento"`, `"Continuar atendimento"` e `"Abrir prontuário"` (somente consulta, sem alterar status); cabeçalho compacto do atendimento em andamento no prontuário com botão `"Voltar para agenda"` e confirmação explícita de `"Concluir atendimento"` exibindo avisos de documentação incompleta; vínculo automático de evoluções (livre ou SOAP) com prevenção de rascunho duplicado por atendimento, 5 modelos neutros editáveis sem achados clínicos inventados e preservação de evoluções avulsas, imutabilidade e retificações.
- **Suíte Permanente de Regressão (`tests/encounterWorkflow.test.ts`, `npm run test:encounter-workflow`)**: **6 testes permanentes** cobrindo início/idempotência/consulta sem mudança de status, bloqueios por status/tenant/RBAC, evolução vinculada (livre e SOAP) sem rascunho duplicado + modelos neutros, conclusão com aviso e sem efeitos colaterais financeiros/estoque/planos, falhas de storage/modo backend e renderização SSR.

## [0.12.13] — Estabilização do Cadastro Rápido de Pacientes (`HT-DEV-CZ-I003-AD01` — Plano Diretor V2.4)
### Correções de Falhas Manuais e Robustez na Agenda e Pacientes
- **Modal, Pesquisa Integrada e Seleção Segura (`src/components/ui/Modal.tsx`, `src/modules/patients/PatientFormModal.tsx`, `src/modules/appointments/AppointmentFormModal.tsx`, `src/hooks/useClinicData.tsx`)**: corrigido fechamento isolado de modais aninhados (ESC não fecha o modal pai de agendamento ao fechar o cadastro rápido), adicionada proteção contra duplo envio (`submittingRef`), busca de paciente por nome/telefone/código interno diretamente no formulário de agendamento, visibilidade explícita da ação `"Cadastro rápido"` e preservação integral dos campos preenchidos do agendamento após criar o novo paciente (com seleção imediata e sem exigência de data de nascimento ou dados fabricados).
- **Persistência Backend e Regressão (`server/src/repositories/memory/inMemoryBackend.ts`, `server/src/repositories/postgres/postgresRepositories.ts`, `tests/quickPatientRegistration.test.ts`)**: corrigida limpeza/preservação de `birthDate` ausente em atualizações backend e adicionados **3 novos testes permanentes** (total **11 / 11** em `npm run test:quick-patient`) cobrindo SSR de `PatientFormModal`/`AppointmentFormModal`, atualização mantendo `birthDate` ausente e fluxo integrado no agendamento.

## [0.12.12] — Cadastro Rápido de Pacientes e Completude Cadastral (`HT-DEV-CZ-I003` — Plano Diretor V2.4: `CZ-010`, `CZ-011`)
### Cadastro Rápido, Completude Cadastral e Duplicidades Seguras
- **Modelos, Datas e Validação sem Dados Fabricados (`src/types/models.ts`, `src/lib/date.ts`, `src/domain/patientValidation.ts`, `src/domain/storeIntegrityRules.ts`)**: `Patient.birthDate` agora é opcional, com novos campos opcionais `contactReason`, `acquisitionChannelId` (vínculo com `CrmAcquisitionChannel`) e `registrationCompleteness` (`'complete' | 'incomplete'`); adicionadas `classifyPatientAge()` (idade ausente retorna `status: 'unknown'`, `isKnownAdult: false`, `"Idade não informada"`, nunca assumida como maioridade), `evaluatePatientRegistrationCompleteness()`, `buildPatientInputFromQuickInput()` e detecção não bloqueante de duplicidades por nome normalizado, telefone e CPF — com alerta explícito de telefone familiar compartilhado (`sharedPhoneWarning`) que **nunca** executa mesclagem automática. Datas civis inválidas ou futuras permanecem rejeitadas e a obrigatoriedade de responsável legal para menores de 18 anos é preservada sempre que a data de nascimento é informada.
- **Serviços e Fluxos Integrados na Interface (`src/services/patientService.ts`, `src/services/clinicService.ts`, `src/components/ui/StatusText.tsx`, `src/modules/patients/PatientFormModal.tsx`, `src/modules/patients/PatientsPage.tsx`, `src/modules/patients/PatientProfilePage.tsx`, `src/modules/appointments/AppointmentFormModal.tsx`, `src/modules/clinical-records/ClinicalRecordsPage.tsx`, `src/modules/crm/CrmLeadsTab.tsx`)**: adicionado `createQuickPatient()` exigindo apenas nome completo e telefone válido, com opção de cadastro rápido em **Pacientes** e diretamente no modal de **Agendamento** (`AppointmentFormModal`), selecionando automaticamente o paciente recém-criado e preservando todos os campos já preenchidos do agendamento; badge `Cadastro incompleto` (`PatientCompletenessIndicator`) exibido separadamente da situação `Ativo`/`Inativo` com filtro dedicado e atalho `"Completar cadastro"` que atualiza o mesmo registro preservando `id`, `internalCode`, agendamentos e histórico clínico sem duplicação.
- **Alinhamento de Contratos Backend, Adaptador e Migration SQL Preparatória (`database/migrations/015_quick_patient_registration.sql`, `server/src/repositories/contracts.ts`, `server/src/middleware/validate.ts`, `server/src/routes/v1Routes.ts`, `server/src/repositories/memory/inMemoryBackend.ts`, `server/src/repositories/postgres/postgresRepositories.ts`, `server/src/services/backupImportService.ts`, `src/services/verticalSliceAdapter.ts`)**: preparada migration idempotente `015` (não aplicada remotamente) tornando `birth_date` anulável e adicionando `contact_reason`, `acquisition_channel_id` (com FK composta por organização) e `registration_completeness`; rotas `POST/PATCH /api/v1/patients` atualizadas com validação civil, telefone e regra pediátrica; operações ainda não suportadas no modo backend (vínculo de canal CRM e filtro de completude no servidor) desabilitadas explicitamente sem fallback silencioso para `LocalStorage`; backup/restore preservam integralmente pacientes com data de nascimento ausente mantendo `schemaVersion: 2.16.0` sem reset do armazenamento.
- **Suíte Permanente de Regressão (`tests/quickPatientRegistration.test.ts`, `npm run test:quick-patient`)**: **8 novos testes permanentes** cobrindo cadastro mínimo, alertas de duplicidade e não mesclagem de telefones familiares, idade desconhecida sem presumir maioridade, rejeição de datas inválidas/futuras, conclusão do mesmo registro sem duplicação, vinculação com agendamento, validação pediátrica de responsável legal, isolamento multi-organização/clínica, contrato API v1 + falhas explícitas sem fallback em `backend_dev` + verificação da migration `015` e backup/restore (**288 / 288 aprovados** em `npm test` nas 34 suítes; `tsc --noEmit`: 0 erros; `vite build`: OK; `npm run test:pg`: 9 testes `SKIP` sem PostgreSQL local).

## [0.12.11] — Evolução da Agenda: Visualização Semanal Padrão, Locais Autorizados, Coloração Configurável e Personalização de Cartões (`HT-DEV-CZ-I002` — Plano Diretor V2.4: `CZ-005`, `CZ-006`, `CZ-008`)
### Melhorias na Agenda e Preferências por Usuário/Organização
- **Visualização Semanal Padrão e Persistência de Visões (`src/domain/agendaPreferencesRules.ts`, `src/modules/appointments/AppointmentsPage.tsx`, `src/modules/settings/UserPreferencesSection.tsx`)**: sem preferência explícita, a Agenda abre na visualização semanal (`weekly_calendar`); preferências salvas para visão diária (`day`), semanal (`week`) ou mensal (`month`) são restauradas automaticamente por `(organizationId, userId)`.
- **Filtro e Escopo Estrito de Locais de Atendimento (`src/domain/agendaPreferencesRules.ts`, `src/domain/organization/resourceAndScheduleRules.ts`, `src/services/clinicService.ts`, `src/modules/appointments/AppointmentFormModal.tsx`, `src/modules/appointments/AppointmentDetailModal.tsx`)**: filtro na Agenda incluindo `"Todos os locais autorizados"` e todos os locais autorizados da organização/clínica ativa (sem ampliar escopos); validação de `clinicId` e pertencimento organizacional na criação/edição/reagendamento de agendamentos e no salvamento de preferências; exibição do nome do local de atendimento logo abaixo do nome do paciente nos cartões (visão diária, semanal e lista) e nos detalhes do agendamento.
- **Coloração Configurável com Acessibilidade Não Cromática e Personalização de Cartões (`src/modules/appointments/AgendaCustomizationPanel.tsx`, `src/modules/appointments/DailyCalendarView.tsx`, `src/modules/appointments/WeeklyCalendar.tsx`)**: coloração configurável por situação (`status`), local (`location`), tipo (`type`) ou profissional (`professional`) com ajustes opcionais de paleta por item e símbolos/rótulos fixos por situação (`○`, `✓`, `▶`, `✓✓`, `✕`, `!`) para que o status permaneça identificável sem depender apenas da cor; personalização dos campos visíveis (`horário`, `paciente`, `local`, `procedimento`, `profissional`, `situação`) preservando sempre a identificação essencial (`horário` e `paciente`).
- **Persistência Isolada sem Sobrescrita (`src/types/organization.ts`, `src/services/organizationService.ts`)**: `saveAgendaPreferences()` persiste preferências da Agenda em `UserWorkspacePreference` por `(organizationId, userId)` preservando configurações não relacionadas (`defaultUnitId`, `defaultServiceLocationId`, `preferredDashboardProfile`, `pinnedShortcuts`, `compactNavigation`), e `saveUserWorkspacePreference()` preserva `agendaPreferences` quando não alterado, mantendo `schemaVersion: 2.16.0` sem reset do armazenamento. Drag-and-drop, validação de conflitos, reservas de recursos, bloqueios, encaixes e lista de espera integralmente preservados.
- **Suíte Permanente de Regressão (`tests/agendaPreferencesAndScheduling.test.ts`, `npm run test:agenda-preferences`)**: **7 novos testes permanentes** cobrindo visualização semanal padrão, restauração diária/semanal/mensal, isolamento usuário/organização sem sobrescrita de configurações, filtro e escopo de locais autorizados, personalização de cartões com identificação essencial preservada, coloração configurável + acessibilidade não cromática e preservação de conflitos/bloqueios/encaixes/drag-and-drop (**280 / 280 aprovados** em `npm test` nas 33 suítes; `tsc --noEmit`: 0 erros; `vite build`: OK; `npm run test:pg`: 9 testes `SKIP` sem PostgreSQL local).

## [0.12.10] — Marca Clinorbe e Integridade de Pacientes e Prontuário Clínico (`HT-DEV-CZ-I001` — Plano Diretor V2.4: `CZ-002`, `CZ-016`, `NFR-02`)
### Atualização de Marca (`Clinorbe`)
- **Configuração Global de Marca (`shared/brand.ts`)**: centralizados o nome do produto (**Clinorbe**), descritor (**Sistema de Gestão em Saúde**), tagline (**Gerencie melhor. Cuide mais.**), monograma (`CL`), título de navegador (`formatBrandBrowserTitle`) e prefixo de arquivos exportados (`buildBrandExportFilename`).
- **Interfaces Voltadas ao Usuário**: atualizados `index.html`, `src/App.tsx` (`document.title`), tela de acesso (`DemoLoginPage.tsx`), menu lateral (`Sidebar.tsx`), barra superior (`TopBar.tsx`), telas de carregamento (`AppRouter.tsx`, `AppShell.tsx`), Dashboard (`DashboardPage.tsx`), Configurações (`SettingsPage.tsx`), módulos planejados (`PlannedModulePage.tsx`), documentos demonstrativos (`SafeDocumentRenderer.tsx`, `RichDocumentEditor.tsx`, `SharingAndControlTab.tsx`, `documentTemplatesSeedData.ts`), mensagem de validação de backup (`backupImportService.ts`) e nomes de arquivos de relatórios/backups (`FinanceReportsTab.tsx`, `AnalyticsReportsTab.tsx`, `InventoryReportsTab.tsx`, `CrmReportsTab.tsx`, `remunerationAndTasksRules.ts`, `insuranceBillingService.ts`, `backupService.ts`), preservando integralmente cores, tipografia, ícones, layout, identificadores internos (`healthtech.demo.v0_1_0.store`, `healthtech-demo-backup-v1`, `healthtech_demo_binaries_v1`, `X-Requested-With: HealthTechClient`, `package.json`, rotas, esquemas de banco, registros históricos e códigos técnicos `HT-*`).
### Corrigido e Endurecido
- **Escopo Ativo de Organização e Clínica em Pacientes (`src/services/patientService.ts`)**: `updatePatient()` e `togglePatientStatus()` (além de `getPatientById()` e `createPatient()`) agora validam identificadores, contexto ativo (`selectedOrganizationId` + `selectedClinicId` coerentes), vínculo opcional de `referenceProfessionalId` e pertencimento estrito do paciente à organização e clínica ativas autorizadas, rejeitando registros fora do escopo antes de qualquer persistência sem ampliar acesso entre clínicas.
- **Integridade Referencial, Contexto, Imutabilidade e Retificações Clínicas (`src/services/clinicService.ts`)**: fortalecida `validateClinicalEntityLinks()` (escopo ativo, sintaxe de identificadores, existência, titularidade organizacional/clínica e compatibilidade paciente/agendamento) e reutilizada em `saveMedicalHistory()` e `saveClinicalNote()`; mapeamento explícito de campos de anamnese; bloqueio de edição de evoluções fora do contexto autorizado, reatribuição de paciente em evoluções existentes, retificações com registro-pai inválido/inexistente/fora do escopo/de outro paciente/não finalizado e alteração de `parentNoteId`; preservação de autoria original, vínculos históricos, registros finalizados e histórico de retificações; falhas de leitura ou gravação nunca retornam sucesso.
- **Validação de Datas Civis e Timestamps Clínicos Reais (`src/domain/clinicalRecordRules.ts`)**: adicionadas `isValidClinicalDate()`, `isValidClinicalDateTime()` e `validateClinicalDateTime()` integradas a `validateClinicalNoteInput()`, rejeitando datas civis inexistentes (ex.: `2026-02-29`, `2026-02-30`, `2026-04-31`), horários 24h inválidos, offsets inválidos e strings vazias/malformadas, preservando `schemaVersion` em `2.16.0` sem limpeza do `LocalStorage`.
- **Suíte Permanente de Regressão (`tests/patientClinicalIntegrity.test.ts`, `npm run test:clinical-integrity`)**: **10 testes permanentes** cobrindo identificadores inválidos, atualizações não autorizadas cross-org/cross-clinic, escritas clínicas cross-org/cross-clinic, agendamentos incompatíveis, retificações inválidas, imutabilidade de evoluções finalizadas/autoria original, datas/horários inválidos, falhas de persistência e consistência da marca `Clinorbe` com preservação de identificadores internos (`273 / 273` aprovados em `npm test`; `tsc --noEmit`: 0 erros; `vite build`: OK; `npm run test:pg`: 9 testes `SKIP` sem PostgreSQL local).

## [0.12.9] — Pacote 019, Parte 2/2: Consolidação, RBAC 9×60, Migration SQL `014`, 22 Testes Permanentes e Documentação
### Adicionado e Verificado
- **RBAC 9×60 (`shared/authContracts.ts`, `shared/rbacCatalog.ts`)**: adicionadas 5 permissões granulares (`documents.attachments.manage`, `documents.gallery.view`, `documents.signatures.manage`, `documents.share.manage`, `documents.audit.view`); `documents.gallery.view` incluída em `CLINICAL_ONLY_PERMISSIONS` (negada a `receptionist`, `financial`, `auditor`, `platform_tech_admin` e `org_admin` sem `hasClinicalCareLink: true`); `platform_tech_admin` mantido estritamente em `['audit.view']`.
- **Schema `2.16.0` e Migration SQL `014` (`database/migrations/014_document_attachments_signatures_sharing_audit.sql`, `localStorageRepository.ts`, `backupImportService.ts`)**: evolução não destrutiva de `clinical_attachments` + 4 novas tabelas (`document_signature_requests`, `document_share_records`, `document_audit_events`, `document_retention_policies`) com `ENABLE + FORCE ROW LEVEL SECURITY`, `REVOKE DELETE` e trigger append-only `prevent_document_audit_mutation()`; migração local segura `2.15.0 → 2.16.0` precedida por cópia de segurança obrigatória (`MIGRATION_BACKUP_STORAGE_KEY`).
- **Suíte Permanente (`tests/documentControlAndAttachments.test.ts`, `npm run test:documents`)**: +22 testes permanentes cobrindo upload IndexedDB + SHA-256, bloqueio de executáveis/magic bytes, limites e falhas de cota, referências DICOM somente metadados, validação de vínculos cross-patient/org, filtros e variantes derivadas não destrutivas da galeria, contratos não configurados de Object Storage e assinatura, assinaturas multi-signatários sequenciais/paralelas, bloqueio de responsável financeiro em TCLE, recusa/revogação/expiração, invalidação automática por aditivo, compartilhamento controlado sem URL pública, auditoria append-only sem corpo clínico, políticas de retenção, indicadores dinâmicos, backup/restore ciente de binários (íntegro, corrompido e parcial somente metadados), migração `2.15.0 → 2.16.0` e RBAC 9×60. Regressão completa: **263 / 263 aprovados** (`tsc --noEmit`: 0 erros; `vite build`: OK; `npm run test:pg`: 9 testes `SKIP` sem PostgreSQL local).

## [0.12.8] — Pacote 019, Parte 2/2: Compartilhamento Controlado, Auditoria Técnica, Retenção, Indicadores Dinâmicos e Backup Ciente de Binários
### Adicionado
- **Compartilhamento Controlado (`SharingAndControlTab.tsx`, `documentSignatureService.ts`, `documentSignatureAndControlRules.ts`)**: exige seleção de documento finalizado específico ou anexo específico (proíbe compartilhamento automático de prontuário completo), impõe `hasPublicPermanentUrl: false` (sem URL pública permanente ou QR code falso), inclui flag preparatória para portal futuro do paciente (Pacote 020), expiração e revogação com `revocationHistory`.
- **Auditoria Técnica Append-Only e Políticas de Retenção**: `DocumentAuditEvent` registra criação, edição, finalização, aditivo, upload, download, arquivamento, assinatura, invalidação e compartilhamento com higienização HTML e sem vazar corpo clínico integral; `DocumentRetentionRule` permite configuração organizacional de prazos ou `null` ("Revisão jurídica pendente", sem presumir prazos legais universais) e bloqueia exclusão física genérica (`preventGenericHardDelete: true`).
- **Indicadores Dinâmicos e Backup Ciente de Binários (`DocumentCenterPage.tsx`, `SettingsPage.tsx`, `backupService.ts`)**: KPIs e alertas operacionais 100% derivados dos registros reais; exportação/importação JSON com opção explícita de incluir binários sintéticos em base64 (verificação SHA-256 na restauração abortando corrupções) e rótulo transparente de `"Exportação parcial"` quando somente metadados são exportados (marcando binários ausentes como `binario_indisponivel`).

## [0.12.7] — Pacote 019, Parte 2/2: Arquitetura de Assinatura Eletrônica Demonstrativa
### Adicionado
- **Solicitações de Assinatura Demonstrativa (`SignaturesTab.tsx`, `documentSignatureService.ts`, `documentSignatureAndControlRules.ts`, `documentCenterService.ts`)**: vinculadas exclusivamente a documentos finalizados `(documentId, versionNumber)` + hash SHA-256 canônico, com aviso permanente `"Assinatura demonstrativa — sem validade jurídica."` e `verificationLevel: 'demonstrativa_simulada'`.
- **Governança de Signatários e Invalidação Automática**: rastreamento independente de múltiplos signatários, ordem sequencial e paralela, recusa com motivo, expiração e revogação preservando evidência histórica; bloqueio estrutural do `responsavel_financeiro` em `informed_consent`; invalidação automática (`invalidada_por_alteracao`) de solicitações da versão anterior ao emitir aditivo via `createAmendmentDocument()`; contrato `ElectronicSignatureProviderContract` (`UnconfiguredSignatureProvider`) sem certificados falsos.

## [0.12.6] — Pacote 019, Parte 2/2: Galeria de Imagens do Paciente e Referências DICOM
### Adicionado
- **Galeria Integrada (`PatientImageGalleryTab.tsx`, `attachmentService.ts`, `attachmentValidationRules.ts`, `PatientProfilePage.tsx`, `CasePreOpTabs.tsx`)**: visualização em grade, individual/lightbox, comparação lado a lado e slider antes/depois; filtros por paciente, data, categoria, região anatômica, procedimento, fase de tratamento e caso cirúrgico; zoom e ajustes visuais não destrutivos (brilho/contraste/rotação) com criação de cópia derivada separada (`sourceAttachmentId`) preservando o arquivo original intacto; download do original; suporte a metadados DICOM/CBCT com `diagnosticViewerAvailable: false`, sem visualizador diagnóstico/PACS e sem diagnósticos ou medições clínicas automatizadas.

## [0.12.5] — Pacote 019, Parte 2/2: Arquivos Clínicos, Anexos e Armazenamento Binário Demonstrativo em IndexedDB
### Adicionado
- **Gestão Integrada de Arquivos e Anexos (`AttachmentsTab.tsx`, `attachmentService.ts`, `attachmentBinaryStorage.ts`, `attachmentValidationRules.ts`, `documentFilesAndControl.ts`)**: reutilização evolutiva de `ClinicalAttachmentRecord` em 11 categorias vinculáveis a pacientes, atendimentos, evoluções, planos de tratamento, casos cirúrgicos e documentos; armazenamento de binários sintéticos leves exclusivamente em **IndexedDB** (`healthtech_demo_binaries_v1`, jamais em `LocalStorage`) com hash SHA-256; distinção explícita entre binário armazenado (`indexeddb_demo`) e referência somente metadados (`metadata_only`); limites configuráveis por arquivo e cota total; validação de extensão, MIME e magic bytes bloqueando executáveis/scripts disfarçados; tratamento explícito de falhas de cota/armazenamento; contrato preparatório `ObjectStorageProviderContract` (`UnconfiguredObjectStorageProvider` declarando `configured: false` e `malwareInspectionAvailable: false`).

## [0.12.4] — Pacote 019, Parte 1/2: Consentimentos Informados, Autorizações Independentes, Revogação Append-Only, RBAC 9×55 e Migration SQL `013`
### Adicionado
- **Consentimentos Informados e Autorizações Independentes (`ConsentComposerModal.tsx`, `ConsentsAndAuthorizationsTab.tsx`, `RevokeAuthorizationModal.tsx`, `documentTemplateRules.ts`, `documentCenterService.ts`)**: aba `/documentos/consentimentos` com 10 subtipos de TCLE clínico (odontologia, implantes, enxerto ósseo, extração, terceiros molares, bucomaxilofacial, DTM, médico, pediátrico e personalizado) e 4 autorizações estritamente separadas (`image_use_authorization`, `administrative_authorization`, `communication_preference`, `data_processing_authorization`) — validação estrutural impede mesclar uso de imagem/comunicação/dados em consentimento clínico.
- **Revisão Profissional Manual e Integração Cirúrgica (`CasePreOpTabs.tsx`, `PatientProfilePage.tsx`)**: finalização exige `professionalReviewed: true` manual (sem geração automática de riscos clínicos ou aptidão cirúrgica), vincula documentos ao caso cirúrgico (`linkedDocumentIds`) e exibe aviso explícito de que a disponibilidade de documento nunca implica aptidão cirúrgica, compreensão do paciente ou consentimento verificado, sem assinatura eletrônica real.
- **Revogação Separada Append-Only (`DocumentAuthorizationRevocation`)**: `revokeDocumentAuthorization()` registra revogação independente preservando intacto o documento finalizado original, bloqueando revogação duplicada e mantendo outras autorizações do mesmo paciente ativas.
- **RBAC 9×55, Schema `2.15.0` e Migration `013` (`shared/authContracts.ts`, `shared/rbacCatalog.ts`, `database/migrations/013_document_center_templates_contracts_consents.sql`)**: adicionadas 5 permissões (`documents.templates.manage`, `documents.finalize`, `documents.contracts.manage`, `documents.consents.manage`, `documents.authorizations.revoke`), mantendo `platform_tech_admin` bloqueado e `financial` restrito apenas a contratos; migração não destrutiva `2.14.0 → 2.15.0` com backup pré-migração obrigatório; migration SQL `013` com trigger `prevent_finalized_clinical_document_mutation()`, `FORCE RLS` e `REVOKE DELETE`.
- **Suíte Permanente (`tests/documentCenterModule.test.ts`)**: +17 testes permanentes (total: **27 testes** na Central de Documentos; **241 / 241 aprovados** na regressão completa; `tsc --noEmit`: 0 erros; `vite build`: OK; `npm run test:pg`: 9 testes `SKIP` sem PostgreSQL local).

## [0.12.3] — Pacote 019, Parte 1/2: Contratos de Prestação de Serviços Integrados a Orçamentos Aceitos
### Adicionado
- **Gestão Contratual na Central de Documentos (`ServiceAgreementModal.tsx`, `ServiceAgreementsTab.tsx`, `documentTemplateRules.ts`, `documentCenterService.ts`)**: aba `/documentos/contratos` com 9 subtipos de minutas ilustrativas editáveis e substituíveis por texto jurídico próprio, distinguindo prestador autônomo (`independent_professional`) do proprietário do local físico de atendimento (`attendanceLocationOwnerName`, `locationDiffersFromProvider`), separando responsável legal de responsável financeiro e suportando integração com orçamentos aceitos (`Budget.status === 'aceito'`) e planos de tratamento — incluindo **aceite parcial** de procedimentos com recálculo determinístico de subtotal/descontos/parcelas.
- **Invariante Financeira e Integração de UI (`BudgetsTab.tsx`, `PatientProfilePage.tsx`)**: snapshots financeiros congelados na finalização, suporte a aditivos vinculados, atalho direto em orçamentos aceitos e resumo no Perfil do Paciente, garantindo `doesNotGenerateReceivableAutomatically: true` (criar ou finalizar contrato **nunca** gera `ReceivableTitle`, parcelas ou movimentações financeiras automaticamente).

## [0.12.2] — Pacote 019, Parte 1/2: Documentos Clínicos Multi-Especialidade e Prescrição 100% Manual
### Adicionado
- **Documentos Clínicos (`DocumentDraftModal.tsx`, `documentTemplatesSeedData.ts`, `documentCenterService.ts`)**: suporte manual aos 12 subtipos (atestados médico/odontológico, declaração administrativa de comparecimento explicitamente distinguida de atestado clínico, relatórios clínico/cirúrgico, encaminhamentos, solicitações de exames, prescrição manual, orientações pré/pós-operatórias, resumo clínico e documento personalizado) com modelos ilustrativos para odontologia, implantodontia, cirurgia bucomaxilofacial, pediatria e demais especialidades cadastradas.
- **Prescrição Manual Estruturada e Salvaguardas Clínicas**: formulário com 9 campos manuais (medicamento, apresentação, concentração, dose, via, frequência, duração, quantidade e orientações) sem qualquer recomendação automática de medicamentos, doses, diagnósticos, tratamentos ou períodos de afastamento, sem cópia automática de prontuários/diagnósticos e com aviso demonstrativo permanente.

## [0.12.1] — Pacote 019, Parte 1/2: Editor Visual, Sanitização AST, Modelos Versionados, Campos Dinâmicos e Imutabilidade
### Adicionado
- **Editor Visual e Renderização Segura (`RichDocumentEditor.tsx`, `SafeDocumentRenderer.tsx`, `documentSanitizer.ts`, `src/index.css`)**: formatação rica (`H1–H3`, parágrafos, negrito, itálico, sublinhado, listas, tabelas, alinhamento, quebras de página), cabeçalho/rodapé/logotipo configuráveis, pré-visualização e impressão/PDF nativa (`window.print()` + `@media print`), sanitização estrita por allowlist removendo scripts/iframes/SVG/event handlers/URLs externas e renderização nativa via AST React sem `dangerouslySetInnerHTML`.
- **Modelos Versionados e Campos Dinâmicos (`DocumentTemplatesTab.tsx`, `documentTemplateRules.ts`, `DocumentViewerModal.tsx`)**: criação, edição, duplicação, versionamento (`v1 → v2`) e desativação de modelos por organização/profissional/especialidade/categoria; catálogo de 36 campos dinâmicos com destaque de campos obrigatórios ausentes; congelamento de snapshots históricos na finalização e emissão de aditivos/novas versões vinculados preservando o original imutável.

## [0.12.0] — Pacote 019-A (Central de Documentos Demonstrativos — `demo_local`)
### Adicionado
- **Central de Documentos Dedicada (`src/modules/documents/DocumentCenterPage.tsx`, `DocumentDraftModal.tsx`, `DocumentViewerModal.tsx`)**: módulo completo em `/documentos` (com subrotas `/documentos/rascunhos` e `/documentos/finalizados` e redirecionamento de `/modulos/documentos`) reutilizando integralmente os modelos existentes `Patient`, `Professional`, `Appointment` e `ClinicalDocumentRecord` (sem alteração de `schemaVersion`, mantido em `2.14.0`, preservando dados existentes).
- **Navegação e Integração com Prontuário (`Sidebar.tsx`, `AppRouter.tsx`, `SharedClinicalWorkspace.tsx`)**: item **Documentos** promovido de módulo planejado para rota ativa `/documentos` protegida por `documents.view` (e ações de escrita por `documents.generate`), atalho direto do prontuário do paciente para a Central filtrada por paciente (`/documentos?patientId=...`) e isolamento explícito via `ModuleBackendUnavailableBanner` no modo backend.
- **Domínio e Serviço Dedicados (`src/domain/documentCenterRules.ts`, `src/services/documentCenterService.ts`)**: listagem unificada, pesquisa tolerante a acentos (título, conteúdo, tipo, paciente, código interno e profissional), filtros combinados por situação/tipo/paciente/profissional, ordenação, KPIs derivados dos registros reais e gestão completa de rascunhos (criar, editar rascunho, preencher texto-base demonstrativo, finalizar com trava de imutabilidade, descartar rascunho não referenciado e duplicar documento finalizado como novo rascunho sem alterar o original).
- **Suíte Automatizada (`tests/documentCenterModule.test.ts`, `npm run test:documents`)**: **10 testes executados e aprovados**, elevando a regressão completa para **224 / 224 aprovados** (`tsc --noEmit`: 0 erros; `vite build`: OK; `npm run test:pg`: 9 testes explicitamente `SKIP`).

## [0.11.10] — Estabilização de Convênios e Faturamento (`HT-DEV-PRM-018-AD01`)
### Corrigido e Endurecido
- **HT-BUG-011 — Transições das Guias (`src/domain/insurance/insuranceRules.ts`, `src/services/insuranceBillingService.ts`)**: implementada matriz explícita de transições manuais permitidas (`ALLOWED_GUIDE_MANUAL_TRANSITIONS` / `OPERATIONAL_OR_FINANCIAL_GUIDE_STATUSES` / `validateGuideStatusTransition`), impedindo que `transitionGuideStatus()` marque guias manualmente como `incluida_em_lote`, `envio_informado`, `aprovada`, `glosa_parcial`, `glosa_total`, `paga` ou `conciliada` sem as operações correspondentes; preservados histórico, autoria e `versionNumber`, e bloqueados cancelamentos/reativações inconsistentes com lotes ativos, títulos a receber, conciliações ou consumo de autorização.
- **HT-BUG-012 — Conciliação Financeira (`src/domain/insurance/insuranceRules.ts`, `src/services/insuranceBillingService.ts`, `src/modules/insurance/InsuranceGlosasReconciliationReportsTab.tsx`, `server/src/repositories/contracts.ts`)**: integração real de `recordReconciliation()` com `ReceiptRecord`, `FinancialMovement`, `FinancialReversal`, `ReceivableTitle` e `ReceivableInstallment`; entrada de caixa (`direction: 'in'`, `origin: 'recebimento'`) registrada estritamente sobre `depositedValueCents` (retenções, descontos contratuais e glosas jamais entram como caixa); exigência de conta financeira ativa (`financialAccountId`) para depósitos e estornos; validação completa de vínculos operadora/lote/guia/item/título; idempotência explícita (`idempotencyKey` + chave determinística de fallback) com suporte a recebimentos sucessivos sem duplicação; distribuição proporcional/sequencial entre múltiplas parcelas (`allocateSettlementAcrossInstallments`) e reversão ordenada (`reverseSettlementAcrossInstallments`) mantendo consistência integral com fluxo de caixa, dashboard de convênios e rentabilidade; definido contrato transacional futuro `InsuranceBillingTransactionalContract` em `server/src/repositories/contracts.ts`.
- **HT-BUG-013 — Geração de Contas a Receber (`src/domain/insurance/insuranceRules.ts`, `src/services/insuranceBillingService.ts`)**: política explícita de reconhecimento financeiro (`evaluateGuideReceivableEligibility`, `evaluateBatchReceivableEligibility`, `evaluateCopaymentReceivableEligibility`) bloqueando rascunhos, itens não realizados (`servicePerformed === false`), pendências administrativas, guias canceladas/glosadas e lotes inválidos; separação explícita entre valor apresentado, aprovado e exigível; suporte a títulos parcelados (`installmentCount`) preservando antiduplicação entre `convenio_guia` e `convenio_lote`.
- **HT-BUG-014 — Validação de Autorizações (`src/domain/insurance/insuranceRules.ts`, `src/services/insuranceService.ts`, `src/services/insuranceBillingService.ts`)**: validação estrita de compatibilidade entre `organizationId`, `patientId`, `patientInsuranceId`, `operatorId`, `planId`, `authorizationRequestId`, `authorizationItemId`, `procedureId`, `quantity` e `validUntil`, rejeitando autorizações de outra cobertura/procedimento e impedindo consumo de saldo quando `servicePerformed === false` — sem jamais bloquear atendimento clínico ou prontuário.
- **HT-TEC-010 — Identidade do Evento Faturável (`src/types/insurance.ts`, `src/domain/insurance/insuranceRules.ts`, `src/services/insuranceBillingService.ts`, `src/modules/insurance/InsuranceGuidesAndBillingTab.tsx`)**: derivação determinística de `canonicalEventKey` via `buildCanonicalBillableEventIdentity(...)` a partir dos vínculos reais de origem (`appointmentId`, `treatmentPlanId`, `treatmentStageId`, `surgicalCaseId`, `clinicalNoteId`, `executionRecordId`, `procedureId`, contexto odontológico FDI), independente do `billableItemKey` livre enviado pela interface; removida geração com `Date.now()` na UI; bloqueada duplicidade do mesmo evento mesmo sob chaves arbitrárias distintas e preservada repetição legítima com origens distintas.
- **Suíte Permanente de Estabilização (`tests/insuranceModule.test.ts`, `npm run test:insurance`)**: adicionados **14 testes permanentes** (Testes #28–#41), elevando a suíte de convênios para **41 / 41 aprovados** e a regressão completa para **214 / 214 aprovados** (`tsc --noEmit`: 0 erros; `vite build`: OK; `npm run test:pg`: 9 testes explicitamente `SKIP` sem PostgreSQL local). `schemaVersion` mantido em `2.14.0` sem limpeza do `LocalStorage`.

## [0.11.9] — Incremento 018-J (Indicadores, 14 Relatórios CSV, RBAC 9×50, Migration SQL `012`, Suíte de 27 Testes e Documentação — Validação PostgreSQL Real Pendente)
### Adicionado e Verificado
- **Dashboard de Convênios e 14 Relatórios CSV (`src/modules/insurance/InsuranceGlosasReconciliationReportsTab.tsx`, `src/domain/insurance/insuranceRules.ts`)**: KPIs derivados dinamicamente dos registros (faturado, recebido, glosado, em aberto, pendente de envio, prazo médio), 4 taxas matemáticas retornando `available: false` e `ratePercent: null` quando o denominador é zero e 14 exportações CSV sanitizadas contra injeção de fórmulas.
- **RBAC (`shared/authContracts.ts`, `shared/rbacCatalog.ts`)**: +11 permissões granulares `insurance.*` (total: **9 papéis × 50 permissões**), concedendo gestão de convênios/faturamento ao papel `financial` com **zero** permissões `clinical_records.*` e mantendo `platform_tech_admin` restrito a `audit.view`.
- **Migration SQL Relacional (`database/migrations/012_insurance_and_billing.sql`)**: 19 novas tabelas tenant-scoped + evolução não destrutiva de `appointments` e `receivable_titles`, índices únicos antiduplicação, `ENABLE + FORCE ROW LEVEL SECURITY` via `app_current_organization_id()` e privilégios mínimos (`REVOKE DELETE`) para `healthtech_app` *(execução real em PostgreSQL 16+ pendente)*.
- **Suíte Automatizada do Pacote 018 (`tests/insuranceModule.test.ts`, `npm run test:insurance`)**: **27 testes executados e aprovados** cobrindo todos os 27 cenários obrigatórios, Cenários Matemáticos A–F, isolamento RBAC, migração segura `2.13.0 → 2.14.0` (backup prévio obrigatório) e backup JSON roundtrip.
- **Regressão Completa**: **200 / 200 testes automatizados aprovados** (`100` domínio + `10` integração em memória + `16` API HTTP/vertical + `26` segurança/RBAC/multi-tenant + `21` Pacote 017 + `27` Pacote 018), `tsc --noEmit` (0 erros) e `vite build` (OK), com **0 novas dependências npm**.
- **Testes PostgreSQL Reais (`tests/postgresIntegration.test.ts`)**: expandido para **9 testes** (Teste 9 cobrindo migration `012` e `FORCE RLS` em `insurance_operators`); **explicitamente marcados como `SKIP`** no ambiente AI Studio.

## [0.11.8] — Incremento 018-I (Integração Financeira, Coparticipação, Conciliação Detalhada e Rentabilidade por Operadora)
### Adicionado
- **Faturamento → Contas a Receber e Conciliação (`src/services/insuranceBillingService.ts`, `InsuranceGlosasReconciliationReportsTab.tsx`)**: geração confirmada e antiduplicação de `ReceivableTitle` por guia (`convenio_guia`) ou lote (`convenio_lote`), cobrança separada de coparticipação do paciente (`convenio_coparticipacao`) exigindo base contratual registrada + confirmação explícita, conciliação diferenciando depósito, retenção tributária documentada, desconto contratual, glosa, sobra, valor não identificado e estorno, além de rentabilidade por operadora rotulando explicitamente custos estimados.

## [0.11.7] — Incremento 018-H (Glosas Parciais/Totais e Recursos)
### Adicionado
- **Gestão de Glosas (`insuranceBillingService.ts`, `insuranceRules.ts`, `InsuranceGlosasReconciliationReportsTab.tsx`)**: registro de glosas parciais/totais preservando integralmente o valor cobrado original, ciclo de recurso com protocolo/decisão e garantia estrutural de que glosa nunca é repassada automaticamente ao paciente (`transferredToPatient: false`).

## [0.11.6] — Incremento 018-G (Lotes de Faturamento, Envio/Retorno Manual e Prévia XML TISS Preparatória)
### Adicionado
- **Lotes e Prévia XML (`insuranceBillingService.ts`, `InsuranceGuidesAndBillingTab.tsx`)**: composição de lotes excluindo itens apenas agendados/não realizados, bloqueios antiduplicidade por guia/item/operadora, registro manual de envio e retorno e geração de prévia XML preparatória versionada com referência à URL oficial da ANS, XSD oficial indisponível e transmissão oficial permanentemente desabilitada (`xmlOfficialTransmissionEnabled: false`).

## [0.11.5] — Incremento 018-F (Guias Médicas e Odontológicas com Snapshots Congelados)
### Adicionado
- **Guias e Resumo Imprimível (`insuranceBillingService.ts`, `InsuranceGuidesAndBillingTab.tsx`)**: 7 fluxos internos mapeados para futuros tipos TISS, suporte odontológico FDI (dente/região/faces), 14 status com trilha de transições, snapshots de preço contratual congelados e resumo imprimível exibindo aviso obrigatório `"Documento demonstrativo — não homologado para envio TISS."`.

## [0.11.4] — Incremento 018-E (Solicitações de Autorização e Controle de Saldo)
### Adicionado
- **Autorizações (`insuranceService.ts`, `InsuranceBeneficiariesAndAuthTab.tsx`)**: solicitações, respostas parciais/integrais por item, saldo utilizável, detecção de expiração e bloqueio de consumo duplicado (`usageKey`).

## [0.11.3] — Incremento 018-D (Múltiplos Convênios por Paciente, Elegibilidade Manual e Agenda)
### Adicionado
- **Beneficiários e Integração Assistencial (`insuranceService.ts`, `AppointmentFormModal.tsx`, `PatientProfilePage.tsx`, `InsuranceBeneficiariesAndAuthTab.tsx`)**: múltiplos convênios por paciente sem duplicação cadastral (incluindo suporte a responsável legal pediátrico), registro manual de elegibilidade em 6 estados com detecção de validade vencida (sem simular verificação online em tempo real), `billingType` (`particular`/`convenio`/`misto`) na Agenda e garantia de nunca bloquear atendimento clínico ou prontuário.

## [0.11.2] — Incremento 018-C (Arquitetura Regulatória TISS/TUSS, Terminologias Versionadas e Tabelas Contratuais)
### Adicionado
- **Interoperabilidade Preparatória (`insuranceService.ts`, `insuranceRules.ts`, `InsuranceOverviewAndOperatorsTab.tsx`)**: 5 versões independentes dos componentes TISS com URL oficial da ANS e `tissOfficialComplianceClaimed: false`, terminologias versionadas distinguindo `exemplo_sintetico_nao_oficial` de `oficial_verificado`, mapeamento histórico de procedimentos, tabelas de preços contratuais desacopladas da TUSS e importação CSV com prévia e confirmação.

## [0.11.1] — Incremento 018-B (Operadoras Fictícias, Múltiplos Planos e Contratos de Credenciamento)
### Adicionado
- **Cadastros Estruturais (`src/types/insurance.ts`, `src/data/insuranceSeedData.ts`, `insuranceService.ts`, `InsuranceOverviewAndOperatorsTab.tsx`)**: operadoras fictícias com `ansRegistrationVerified: false`, múltiplos planos por operadora, contratos de credenciamento (`profissional_autonomo`, `clinica`, `organizacao`, `unidade`) com versionamento e dados sintéticos isolados no schema `2.14.0` com migração não destrutiva `2.13.0 → 2.14.0`.

## [0.11.0] — Incremento 018-A (Correções da Auditoria: `HT-BUG-008`, `HT-BUG-009`, `HT-BUG-010`, `HT-DOC-001`)
### Corrigido
- **HT-BUG-008**: integração atômica entre Agenda (`createAppointment`, `updateAppointment`, `rescheduleAppointmentViaDragDrop`) e reservas de salas exclusivas / recursos compartilháveis via `validateAndPlanAppointmentResourceSync` (incluindo liberação/cancelamento coordenado).
- **HT-BUG-009**: cálculo exato de pico de capacidade simultânea por varredura de eventos (`calculatePeakSimultaneousReservations`), permitindo intervalos contíguos sem falso conflito.
- **HT-BUG-010**: revalidação obrigatória de conflitos de sala e capacidade de recursos ao reativar reserva anteriormente cancelada em `resourceService.ts`.
- **HT-DOC-001**: alinhamento rigoroso dos documentos técnicos, inventário e contagem de testes.

## [0.10.9] — Incremento 017-J (Migration SQL `011`, Suíte de 21 Testes do Pacote 017, Regressão Completa e Documentação — Validação PostgreSQL Real Pendente)
### Adicionado e Verificado
- **Migration SQL Relacional (`database/migrations/011_organization_teams_resources.sql`)**: 19 novas tabelas + evolução não destrutiva de `service_locations`, `employees` e `appointments`, trigger `prevent_fee_snapshot_mutation()` para imutabilidade de snapshots de honorários e antiduplicação de repasses, `ENABLE + FORCE ROW LEVEL SECURITY` em todas as tabelas tenant-scoped e privilégios mínimos (`REVOKE DELETE`) para `healthtech_app` *(execução real em PostgreSQL 16+ pendente)*.
- **Suíte Automatizada do Pacote 017 (`tests/organizationModule.test.ts`, `npm run test:org`)**: 21 testes executados e aprovados cobrindo todos os 20 cenários funcionais obrigatórios + migração segura `2.12.0 → 2.13.0` (backup prévio obrigatório e aborto em falha) + validação de backup JSON.
- **Regressão Completa**: **173 / 173 testes automatizados aprovados** (`100` domínio + `10` integração em memória + `16` API HTTP/vertical + `26` segurança/RBAC/multi-tenant + `21` Pacote 017), `tsc --noEmit` (0 erros) e `vite build` (OK), com **0 novas dependências npm**.
- **Testes PostgreSQL Reais (`tests/postgresIntegration.test.ts`)**: expandido para **8 testes** (incluindo verificação da migration `011` e isolamento RLS); **explicitamente marcados como `SKIP`** no ambiente AI Studio.

## [0.10.8] — Incremento 017-I (Analytics Organizacional, Produtividade, Comparativo por Unidade e 12 Relatórios CSV)
### Adicionado
- **Aba Organizacional no Analytics (`src/modules/analytics/AnalyticsOrganizationTab.tsx`, integrada em `AnalyticsPage.tsx`)**: KPIs derivados dos dados reais (unidades próprias, locais externos, salas, recursos, equipe sem acesso ao app, reservas, tarefas, receita bruta × honorários), produtividade profissional com aviso explícito de que volume financeiro não representa qualidade clínica, comparativo por unidade/local externo excluindo receita de terceiros e 12 relatórios CSV sanitizados.

## [0.10.7] — Incremento 017-H (Assistente de Configuração Inicial e Preferências Isoladas por Usuário)
### Adicionado
- **Assistente de Configuração Inicial Não Destrutivo (`OrganizationStructureTab.tsx`, `organizationService.applyOnboardingWizard`)**: 5 perfis pré-configurados (`dentista_autonomo`, `medico_autonomo`, `clinica_odontologica`, `clinica_medica`, `clinica_multidisciplinar`) permitindo pular etapas opcionais sem apagar dados existentes.
- **Preferências Individuais Isoladas (`src/modules/settings/UserPreferencesSection.tsx`, integrada em `SettingsPage.tsx`)**: preferências de visão de agenda, perfil de dashboard, unidade padrão e atalhos isoladas por `userId` dentro da organização.

## [0.10.6] — Incremento 017-G (Central Unificada de Tarefas, Recorrências Idempotentes e Comunicados Internos)
### Adicionado
- **Tarefas e Comunicados (`src/modules/team/TeamTasksAndAnnouncementsTab.tsx`, `teamService.ts`, `remunerationAndTasksRules.ts`)**: visibilidade de categorias filtrada estritamente por permissões RBAC, materialização idempotente de tarefas recorrentes via `occurrenceKey` determinística e comunicados administrativos internos com controle de leitura (explicitamente fora do escopo de prontuário clínico).

## [0.10.5] — Incremento 017-F (Remuneração Versionada, Aluguel de Locais Externos e Snapshots Imutáveis)
### Adicionado
- **Regras e Contratos (`OrganizationSchedulesContractsTab.tsx`, `resourceService.ts`, `remunerationAndTasksRules.ts`)**: 9 modelos de remuneração em centavos inteiros, versionamento `v1`/`v2` sem alterar snapshots anteriores, separação explícita entre receita bruta organizacional e honorário profissional, acordos de aluguel externo separados de comissão e bloqueio anti-duplicação ao vincular honorário a repasse.

## [0.10.4] — Incremento 017-E (Escalas Versionadas, Deslocamento Manual Multiunidade e Ausências Administrativas)
### Adicionado
- **Escalas e Ausências (`resourceAndScheduleRules.ts`, `resourceService.ts`)**: versões de escala (`semanal`, `quinzenal`, `periodo_especifico`, `temporaria`) com exceções pontuais preservando histórico, regras manuais de tempo de deslocamento entre locais (zero API externa de mapas) e registro de ausências administrativas (sem diagnóstico/CID) que sinaliza consultas futuras impactadas sem cancelá-las automaticamente.

## [0.10.3] — Incremento 017-D (Unidades Próprias, Locais Externos, Salas Exclusivas e Recursos Compartilháveis)
### Adicionado
- **Infraestrutura Física e Reservas (`OrganizationLocationsResourcesTab.tsx`, `organizationService.ts`, `resourceService.ts`)**: distinção entre unidades próprias e locais externos com `isolateRecordsFromExternalOwner: true`, salas exclusivas bloqueando sobreposição mesmo com encaixe profissional, recursos exclusivos (cap 1) e compartilháveis (`maxConcurrentReservations`) e inativação segura preservando histórico.

## [0.10.1] – [0.10.2] — Incrementos 017-B e 017-C (Profissionais Avançados, Desligamento Seguro, Colaboradores Sem App, Equipes e Convites Demo)
### Adicionado
- **Gestão de Pessoas (`src/modules/team/TeamPage.tsx`, `TeamMembersAndInvitesTab.tsx`, `teamService.ts`)**: perfis profissionais com profissão customizável, múltiplas especialidades e aviso de registro não verificado; desligamento seguro preservando histórico/autoria e sinalizando consultas futuras; cadastro de colaboradores sem acesso ao aplicativo (`hasAppAccess: false`); equipes operacionais sem ampliação de permissões clínicas/financeiras; convites demonstrativos (sem envio real de e-mail) com bloqueio anti-escalonamento e proteção do último `org_admin`.

## [0.10.0] — Incremento 017-A (Fundação Organizacional, Schema `2.13.0`, 11 Novas Permissões RBAC e Dados Sintéticos)
### Adicionado
- **Contratos e Persistência (`src/types/organization.ts`, `src/types/team.ts`, `shared/authContracts.ts`, `shared/rbacCatalog.ts`, `src/data/organizationSeedData.ts`)**: 21 novas coleções no schema `2.13.0`, migração não destrutiva `2.12.0 → 2.13.0` com backup prévio obrigatório, 11 novas permissões RBAC (total: 39 permissões em 9 papéis, mantendo `platform_tech_admin` restrito a `audit.view`), serviços dedicados (`organizationService.ts`, `teamService.ts`, `resourceService.ts`), suporte nativo a profissional autônomo sem clínica física própria e navegação `/organizacao` e `/equipe` protegida por permissões.

## [0.9.7] — Incremento 016-H (Suíte de Testes de Segurança, Regressão, Documentação Completa e Handoff — Validação PostgreSQL Real Pendente)
### Adicionado e Verificado
- **Suíte Automatizada de Segurança (`tests/securityAuth.test.ts`, `npm run test:security`)**: 26 testes executados contra servidor Express real em loopback (`127.0.0.1:0`) cobrindo os 25 cenários obrigatórios do Pacote 016 + `HT-BUG-007` (versão centralizada) + `HT-TEC-007` (paginação e busca além de 100 pacientes e 100 agendamentos).
- **Regressão Completa**: **152 / 152 testes automatizados aprovados** (`100` domínio + `10` integração em memória + `16` API HTTP/fluxo vertical + `26` segurança/auth/RBAC/multi-tenancy/paginação), `tsc --noEmit` (0 erros) e `vite build` (OK), sem adição de novas dependências npm.
- **Testes PostgreSQL Reais (`tests/postgresIntegration.test.ts`)**: expandido para **7 testes** (incluindo migrations `009`/`010`, `FORCE ROW LEVEL SECURITY` em tabelas de auth e imutabilidade append-only de `security_audit_events`); **explicitamente marcados como `SKIP`** no ambiente AI Studio por ausência de PostgreSQL local.
- **Documentação Criada e Atualizada**: criados `docs/AUTHENTICATION.md`, `docs/SESSION_MANAGEMENT.md`, `docs/SECURITY_MODEL.md`, `docs/SECURITY_TEST_PLAN.md` e `docs/PROGRAMMER_HANDOFF.md`; atualizados `README.md`, `CHANGELOG.md`, `docs/ARCHITECTURE.md`, `docs/API_CONTRACTS.md`, `docs/PERMISSION_MATRIX.md`, `docs/TENANCY_MODEL.md`, `docs/LOCAL_DEVELOPMENT.md`, `docs/SECURITY_GAPS.md`, `docs/TECHNICAL_DEBT.md` e `docs/TEST_REPORT.md`.

## [0.9.6] — Incremento 016-G (Auditoria de Segurança Append-Only, Central de Segurança, Proteções HTTP e Separação de Segredos)
### Adicionado e Corrigido
- **Trilha de Auditoria (`security_audit_events`)**: registro append-only de eventos de login, falhas, rate limit, logout, revogação de sessões, troca de organização, recuperação/alteração de senha, criação/alteração de papéis, negações de acesso (`403`) e leitura clínica — sem gravação de senhas, tokens ou corpo clínico completo.
- **Central de Segurança (`src/modules/security/SecurityCenterPage.tsx`, `/seguranca`)**: 4 abas funcionais (Sessões e Senha, Papéis e Permissões com construtor de papel customizado, MFA e Recuperação, Trilha de Auditoria).
- **Proteções HTTP e Logs (`server/src/app.ts`, `server/src/config/logger.ts`, `server/src/middleware/requestLogger.ts`)**: cabeçalhos `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `Cache-Control: no-store` em `/api/v1/auth/*`, CORS com credenciais e lista explícita de origens, redação automática ampliada (`password`, `token`, `secret`, `cookie`, `authorization`, `csrf`, `hash`, `sessionId`, `ht_session=`, `scrypt$`).
- **Separação de Segredos**: zero segredos privados em `VITE_*` e preservação de `.env.example` zero-config para `demo_local`.

## [0.9.5] — Incremento 016-F (Multi-Tenancy Orientado por Sessão, Seletor de Organização e Migration `010`)
### Adicionado e Corrigido
- **Isolamento Multi-Tenant (`server/src/middleware/tenantContext.ts`, `server/src/routes/v1Routes.ts`)**: derivação obrigatória de `organizationId` pela sessão autenticada do servidor, bloqueio de bypass dev/test em `production`, rejeição de spoofing de tenant e retorno `404` consistente para IDs de outra organização.
- **Troca Segura de Organização (`TopBar.tsx`, `SessionContext.tsx`, `POST /api/v1/auth/switch-organization`)**: seletor explícito de organizações autorizadas com limpeza de caches incompatíveis na interface e rotação de sessão/CSRF no servidor.
- **Migration SQL (`database/migrations/010_auth_rls_and_hardening.sql`)**: `ENABLE + FORCE ROW LEVEL SECURITY` nas tabelas de identidade/sessão/auditoria, trigger de imutabilidade append-only e `REVOKE UPDATE, DELETE` em `security_audit_events` para `healthtech_app` *(pendente de execução em PostgreSQL 16+)*.

## [0.9.4] — Incremento 016-E (RBAC Deny-by-Default, 9 Papéis × 28 Permissões e Anti-Escalonamento)
### Adicionado
- **Catálogo RBAC (`shared/rbacCatalog.ts`)**: 9 papéis canônicos × 28 permissões granulares, `platform_tech_admin` com zero acesso clínico, `org_admin` sem acesso clínico automático, validação anti-escalonamento de privilégios (`validatePrivilegeGrant`) e proteção contra remoção do último administrador da organização (`validateNotRemovingLastOrgAdmin`).
- **Enforcement Server-Side e UI (`server/src/middleware/authorize.ts`, `server/src/routes/v1Routes.ts`, `Sidebar.tsx`, `AppRouter.tsx`)**: middleware `requirePermission` aplicado em todas as rotas protegidas, endpoints `/api/v1/roles/custom` e `/api/v1/memberships/:id/role`, além de navegação e guarda de rotas (`RequireUiPermission`) alinhadas às permissões efetivas.

## [0.9.3] — Incremento 016-D (Sessões Opacas Revogáveis, Cookies `HttpOnly`, CSRF, Recuperação de Senha e Preparação de MFA)
### Adicionado
- **Sessões e Proteção CSRF (`server/src/security/csrfAndCookies.ts`, `src/lib/apiClient.ts`)**: cookie `HttpOnly` `ht_session` (`SameSite=Lax`, `Secure` em produção) com hash SHA-256 no servidor, expiração por inatividade e absoluta, rotação e revogação individual/em massa; `X-CSRF-Token` mantido exclusivamente em memória (jamais em `LocalStorage` ou URLs).
- **Recuperação de Senha e MFA (`server/src/services/authService.ts`, `server/src/routes/authRoutes.ts`)**: fluxo de solicitação/confirmação com resposta genérica (anti-enumeração), token de uso único com TTL, revogação das sessões anteriores e adaptador de comunicação sem disparo externo real; preparação estrutural de MFA TOTP (tabelas `mfa_enrollments` e `mfa_recovery_codes`, sem códigos fixos falsos).

## [0.9.2] — Incremento 016-C (Login, Hash `scrypt`, Rate Limiting e Rotas `/api/v1/auth/*`)
### Adicionado
- **Criptografia e Limitação (`server/src/security/passwordHash.ts`, `server/src/security/rateLimiter.ts`)**: hash de senha `scrypt` (`node:crypto`) com salt aleatório individual e comparação em tempo constante (`timingSafeEqual`), rate limiting por IP e conta, sem credenciais administrativas fixas no código.
- **API e Tela de Login (`server/src/routes/authRoutes.ts`, `src/services/backendAuthClient.ts`, `src/modules/auth/DemoLoginPage.tsx`)**: endpoints `/api/v1/auth/login`, `/logout`, `/me`, `/sessions`, revogação de sessões e interface de login real (com entrada demonstrativa rápida mantida exclusivamente em `demo_local`).

## [0.9.1] — Incremento 016-B (Modelo de Identidade, Vínculos e Migration `009`)
### Adicionado
- **Contratos e Banco (`shared/authContracts.ts`, `database/migrations/009_auth_identity_sessions_rbac.sql`, `server/src/repositories/authStore.ts`)**: separação entre `User`, `Professional`, `Employee`, `Patient`, `Organization`, `Clinic`, `ServiceLocation` e `UserOrganizationMembership`, estados explícitos de conta/vínculo preservando autoria histórica em suspensão, `InMemoryAuthStore` e `PostgresAuthStore` parametrizado.

## [0.9.0] — Incremento 016-A (Correções da Auditoria `0.8.8`: `HT-BUG-007`, `HT-TEC-007`, `HT-TEC-008`, `HT-TEC-009`)
### Corrigido
- **HT-BUG-007**: fonte única de versão em `shared/version.ts` (lendo `package.json`), eliminando strings hardcoded desatualizadas em `src/`, `server/` e `tests/`.
- **HT-TEC-007**: paginação explícita (`ClinicBackendSnapshotMeta`), busca sob demanda de pacientes no servidor além de 100 registros em `AppointmentFormModal.tsx` e consulta de agenda por intervalo de datas em `verticalSliceAdapter.ts`.
- **HT-TEC-008 e HT-TEC-009**: componente `ModuleBackendUnavailableBanner.tsx` isolando módulos ainda não migrados no modo backend e estado explícito de indisponibilidade no Dashboard e Analytics (eliminando zeros artificiais ou leitura silenciosa de `LocalStorage`).

## [0.8.8] — Estabilização do Backend (`HT-DEV-PRM-015-B` — Validação PostgreSQL Local Ainda Pendente)
### Corrigido e Adicionado
- **HT-TEC-004 (Integração Efetiva Frontend/Backend — Fluxo Vertical)**:
  - Criado `src/services/verticalSliceAdapter.ts` conectando efetivamente `backendVerticalSliceClient` aos serviços de aplicação (`clinicService`, `patientService`, `settingsService`) e às telas `PatientsPage`, `PatientFormModal`, `AppointmentsPage`, `AppointmentFormModal`, `ProfessionalAvailabilitySection` e `AppShell`.
  - Fluxo vertical conectado no modo `backend_dev`: Organização (leitura), Clínicas (leitura), Profissionais (leitura), Pacientes (listagem paginada/filtrada na API, consulta, criação, edição com `rowVersion` e alteração de status), Disponibilidade profissional (leitura, salvamento e limpeza) e Agenda (consulta por período/filtros, criação, edição com `rowVersion` e reagendamento por drag-and-drop).
  - Ausência de fallback silencioso para `LocalStorage` no modo backend e bloqueio explícito de gravações entre bases incompatíveis (`getIncompatibleCrossModuleWriteError` + guarda de `APP_STORAGE_KEY` em `src/lib/storage.ts`).
  - Edição de Clínica/Profissional via API e módulos não migrados explicitamente identificados como incompletos/locais sem sincronização inconsistente.
- **HT-TEC-005 (Isolamento do Banco de Testes PostgreSQL)**:
  - Criado `server/src/config/testDbConfig.ts` exigindo `TEST_DATABASE_ADMIN_URL` dedicada para migrations/seeds e `TEST_DATABASE_URL` (role sem `SUPERUSER` e sem `BYPASSRLS`) apontando exclusivamente para `healthtech_test` local, rejeitando banco de desenvolvimento, produção, host remoto ou bancos divergentes.
  - Provisionamento reproduzível de `healthtech_test` e role `healthtech_app` via `database/init/01_init_local_dbs.sh` (montado em `docker-compose.yml`) e `database/scripts/setupTestDb.sql`.
  - Expandida `tests/postgresIntegration.test.ts` para 6 blocos cobrindo os 8 cenários reais de banco (RLS + verificação de privilégios mínimos da role, FKs compostas cross-tenant, criação simultânea de pacientes, atualização concorrente com `VERSION_CONFLICT`, consumo simultâneo de estoque com `FOR UPDATE`, idempotência financeira, rollback real e preservação de registros históricos). Continua explicitamente marcada como `SKIP` sem PostgreSQL local.
- **HT-TEC-006 (Carregamento Nativo de Ambiente)**:
  - Criado `server/src/config/loadEnvFile.ts` utilizando o recurso nativo do Node.js 22 (`process.loadEnvFile`, sem novas dependências), separando `.env` (servidor/scripts de dev) de `.env.test` (testes PostgreSQL) e preservando `demo_local` zero-config no Preview.
- **Testes Automatizados**: 126 / 126 testes executados aprovados (`100` domínio + `10` integração memória + `16` API HTTP/integração vertical/isolamento de config) e `6` testes reais de PostgreSQL marcados como `SKIP` (pendentes de ambiente local).

## [0.8.7] — Incremento 015-H + Adendo `HT-DEV-PRM-015-AD02` (Testes Diferenciados, Ambiente Zero-Config no Modo Demonstrativo e Documentação — Parcial: Validação PostgreSQL Local Pendente)
### Adicionado e Verificado
- **Correção de Ambiente (`HT-DEV-PRM-015-AD02`)**:
  - `.env.example` reorganizado por categoria (públicas, internas com padrão seguro, opcionais de dev local e segredos exclusivos de backend/banco), com entradas opcionais e de banco comentadas para desbloquear o Preview do Google AI Studio no modo `demo_local` sem solicitar credenciais externas.
  - `server/src/config/env.ts` e `server/src/database/pool.ts`: no modo `demo_local`, nenhuma variável de banco é exigida e nenhum pool PostgreSQL é inicializado; em `backend_dev` (fora do harness de teste) e `production`, `DATABASE_URL` válida passa a ser obrigatória com falha imediata e clara.
  - `src/lib/persistenceMode.ts`: constantes explícitas de valores padrão públicos e bloqueio de fallback silencioso para `LocalStorage` nos módulos direcionados à API v1 quando `backend_dev` ou `production` estiverem selecionados.
- **Suíte da API HTTP (`tests/backendApi.test.ts`)**: 13 testes executados contra servidor Express real em loopback (`127.0.0.1:0`) com adaptador granular em memória cobrindo guarda pré-auth (`503`), **todos os 12 Cenários Obrigatórios**, prevenção de lost updates, concorrência otimista (`VERSION_CONFLICT`), idempotência, rollback, dry-run UUID v5, falha de conexão, redação de PII/segredos nos logs e validação de configuração de ambiente (`AD02`).
- **Suíte PostgreSQL Real (`tests/postgresIntegration.test.ts`)**: pronta para execução local via `TEST_DATABASE_URL` (`npm run test:pg`); **explicitamente marcada como SKIPPED** no ambiente AI Studio (onde PostgreSQL não está instalado), sem simulação de aprovação.
- **Documentação Técnica Atualizada**: `docs/DATABASE_SCHEMA.md`, `docs/API_CONTRACTS.md`, `docs/MIGRATION_GUIDE.md`, `docs/LOCAL_DEVELOPMENT.md`, `docs/TRANSACTION_RULES.md`, `docs/SECURITY_GAPS.md`, `docs/ARCHITECTURE.md`, `docs/TEST_REPORT.md` e `README.md`.

## [0.8.6] — Incremento 015-G (Cliente HTTP Centralizado, Modos de Persistência e Fluxo Vertical Frontend/Backend — Concluído em Camada Cliente/API)
### Adicionado
- `src/lib/persistenceMode.ts` (`demo_local` | `backend_dev` | `production`, matriz explícita por módulo e bloqueio `assertLocalStorageAllowed()` impedindo fallback silencioso para `LocalStorage` em `production`).
- `src/lib/apiClient.ts` (timeout, `AbortController`, serialização, `Idempotency-Key`, `If-Match`, tratamento padronizado de erros sem sucesso falso).
- `src/services/backendVerticalSliceClient.ts` (fluxo vertical Organização → Clínica → Profissional → Paciente → Disponibilidade → Agendamento).
- Guarda `assertLocalStorageAllowed()` aplicada em `src/lib/storage.ts`.

## [0.8.5] — Incremento 015-F (Migrations Versionadas, Seeds de 2 Organizações e Importação em 10 Etapas — Parcial: Execução PostgreSQL Pendente)
### Adicionado
- `database/scripts/migrate.ts` (runner versionado com verificação SHA-256 e transação por migration).
- `database/seeds/seed.ts` (seed idempotente com 2 organizações demonstrativas distintas: Alpha e Beta).
- `shared/deterministicUuid.ts` (UUID v5 RFC 4122 determinístico para preservação referencial de IDs legados).
- `server/src/services/backupImportService.ts` e `database/scripts/importBackupCli.ts` (pipeline de 10 etapas com dry-run padrão, relatório de inconsistências, confirmação explícita e conciliação).

## [0.8.4] — Incremento 015-E (Transações ACID, Concorrência, Idempotência e Auditoria — Parcial: Validação de Locks PostgreSQL Pendente)
### Adicionado
- Operações compostas transacionais no servidor (`convertBudgetToReceivable`, `registerReceiptIdempotent`, `executeAccountTransfer` com rollback, `consumeStockAtomic` com lock `FOR UPDATE`, `updateClinicalNote` + `addClinicalNoteAmendment`, `updatePricingMaterialCost` preservando snapshots) e trilha estrutural `audit_events`.

## [0.8.3] — Incremento 015-D (API REST v1 e Validação Estrita Server-Side — Concluído no Nível HTTP/Contrato)
### Adicionado
- `server/src/routes/healthRoutes.ts` (`/api/v1/health`, `/api/v1/ready`) e `server/src/routes/v1Routes.ts` (rotas REST granulares por domínio).
- `server/src/middleware/validate.ts` (validação server-side e rejeição `400 UNEXPECTED_FIELDS` de campos inesperados).
- `server/src/middleware/tenantContext.ts` (endpoints de dados desabilitados por padrão com `503 DATA_API_DISABLED_WITHOUT_AUTH` até o Pacote 016; bloqueio `403` de spoofing de `organizationId`).

## [0.8.2] — Incremento 015-C (Repositórios Granulares por Entidade — Parcial: Validação SQL em PostgreSQL Pendente)
### Adicionado
- `server/src/repositories/contracts.ts` (contratos estritamente granulares por entidade, proibindo `getStore()`/`saveStore()`, HT-TEC-003).
- `server/src/repositories/postgres/postgresRepositories.ts` (SQL parametrizado + `withTenantTransaction` RLS + `row_version` + paginação).
- `server/src/repositories/memory/inMemoryBackend.ts` (adaptador em memória rotulado exclusivamente para testes unitários/API).

## [0.8.1] — Incremento 015-B (Modelagem Relacional PostgreSQL e RLS — Parcial: Execução em PostgreSQL Pendente)
### Adicionado
- 8 migrations SQL versionadas (`database/migrations/001_roles_and_extensions.sql` a `008_rls_and_indexes.sql`) cobrindo 73 tabelas tenant-scoped + `organizations`, FKs compostas `(organization_id, id)`, `ENABLE + FORCE ROW LEVEL SECURITY`, triggers de imutabilidade clínica/orçamento/ledgers, índices operacionais e role `healthtech_app` (`NOBYPASSRLS`).

## [0.8.0] — Incremento 015-A (Fundação do Backend Local — Concluído)
### Adicionado
- Fundação modular Express + TypeScript (`server/src/app.ts`, `server/src/index.ts`, `server/src/config/env.ts`, `server/src/config/logger.ts`, `server/src/database/pool.ts`, `server/src/middleware/errorHandler.ts`, `server/src/middleware/requestLogger.ts`), `shared/apiContracts.ts`, `.env.example` e `docker-compose.yml` local (`127.0.0.1:5432`).
- Dependências adicionadas: `express`, `pg`, `@types/express`, `@types/pg` (`bun audit`: 0 vulnerabilidades).

## [0.7.13] — Incremento 014-A.6 (Governança Documental, Contratos de Backend e Consolidação V0.7.13)
### Adicionado e Consolidado
- **Novos Documentos de Preparação para Backend (`docs/`)**:
  - `docs/PERSISTENCE_CONTRACTS.md`: formalização de contratos de repositório, paginação, concorrência otimista, operações compostas transacionais (ACID) e anexos desacoplados em Object Storage.
  - `docs/TENANCY_MODEL.md`: modelo multi-organização (`Organization → Clinic/Unit → Professional/User`), regras de escopo e diretrizes de isolamento de servidor (RLS).
  - `docs/PERMISSION_MATRIX.md`: matriz de papéis e permissões RBAC alvo para o futuro backend.
  - `docs/BACKEND_REQUIREMENTS.md`: requisitos técnicos, segurança, auditoria clínica/financeira, backups e conformidade regulatória (LGPD/SBIS/CFM/CFO).
- **Documentação de Governança Atualizada e Sincronizada (`V0.7.13`, `schemaVersion: "2.12.0"`)**:
  - Atualizados `docs/MODULE_INVENTORY.md` (29 módulos classificados em 6 níveis de maturidade), `docs/TECHNICAL_DEBT.md` (classificação rigorosa `P0–P3` + itens corrigidos em `014-A`), `docs/PRODUCTION_GAPS.md`, `docs/DATA_MODEL.md` (matriz completa por entidade), `docs/ARCHITECTURE.md`, `docs/TEST_REPORT.md` (**110/110 testes em 23 suítes** + checklist manual explícito) e `README.md`.
  - Sincronizada versão `0.7.13` em `package.json`, `index.html`, `seedData.ts`, `localStorageRepository.ts`, `backupService.ts`, cabeçalhos de interface e asserções de migração nos testes automatizados.

## [0.7.12] — Incremento 014-A.5 (Camada de Persistência Desacoplada e Contratos Backend-Ready)
### Adicionado e Refatorado
- **Contratos Backend-Ready (`src/repositories/contracts.ts`)**:
  - Formalizados contratos tipados para futura API HTTP e banco relacional: `RepositoryErrorCode`, `StructuredRepositoryError`, `PaginationParams`, `PaginatedResult<T>`, `EntityQueryFilter`, `OptimisticConcurrencyMeta` (ETag/versão/idempotência), `CompositeOperationDescriptor` (operações multi-entidade que exigem transação ACID), `AttachmentMetadataReference` (metadados desacoplados de Object Storage), `DomainRepositoryContract` e `SafetyBackupRepository`.
- **Adaptador Central de Persistência (`src/repositories/persistenceAdapter.ts`)**:
  - Criado ponto único de resolução de repositórios com suporte a injeção (`configurePersistenceAdapters` / `resetPersistenceAdapters`), desacoplando 100% dos 10 serviços de domínio (`clinicService`, `patientService`, `settingsService`, `treatmentService`, `backupService`, `pricingService`, `surgeryService`, `inventoryService`, `crmService`, `analyticsService`) e o contexto `SessionContext.tsx` da implementação concreta em `localStorageRepository.ts` e de chamadas diretas a `safeWriteLocalStorage`.

## [0.7.11] — Incremento 014-A.4 (Testes Integrados Ponta a Ponta — Cenários A a H)
### Adicionado
- **Suíte Integrada Ponta a Ponta (`tests/integrationFlows.test.ts`)**:
  - 10 novos testes automatizados em armazenamento isolado em memória cobrindo validações centralizadas (`centralValidationRules.ts`), scanner somente leitura (`findHistoricalInconsistencies`) e os 8 fluxos integrados obrigatórios:
    - **Cenário A**: CRM (lead → oportunidade → detecção de duplicidade → vínculo com paciente preservando origem → agendamento de avaliação).
    - **Cenário B**: Plano de tratamento → orçamento → aceite com bloqueio de sobrescrita → conversão em contas a receber → bloqueio de conversão duplicada → recebimento parcial e saldo pendente.
    - **Cenário C**: Caso cirúrgico → material planejado → reserva de estoque → material utilizado com lote → consumo explícito consumindo reserva → bloqueio de baixa duplicada e saldo verificado.
    - **Cenário D**: Ficha técnica → cálculo determinístico e snapshot aprovado → orçamento → alteração futura do custo de insumo preservando histórico.
    - **Cenário E**: Recebimento parcial + pagamento de despesa + transferência interna → consistência de KPIs executivos e auditoria cross-module (`runManagerialDiagnostics`).
    - **Cenário F**: Prontuário clínico finalizado (bloqueio de sobrescrita) + retificação vinculada preservando conteúdo original.
    - **Cenário G**: Agenda (rejeição de conflito, autorização de encaixe, bloqueio restritivo respeitado e reagendamento preservando ID e duração).
    - **Cenário H**: Exportação, validação e importação de backup JSON em armazenamento isolado + preservação integral da base anterior em importação inválida.

## [0.7.10] — Incremento 014-A.3 (Refatoração Modular Controlada de Serviços)
### Refatorado
- **Desmembramento modular de `src/services/clinicService.ts` com compatibilidade retroativa**:
  - Extraídos 4 serviços de domínio isolados preservando integralmente as assinaturas públicas e delegadores em `clinicService.ts` (redução de ~1.100 linhas no serviço central, sem quebra de imports em UI ou testes):
    - `src/services/patientService.ts` (`createPatient`, `updatePatient`, `togglePatientStatus`, histórico de responsáveis).
    - `src/services/settingsService.ts` (`updateClinicSettings`, `updateProfessionalSettings` e tipos `ClinicSettingsInput` / `ProfessionalSettingsInput`).
    - `src/services/treatmentService.ts` (catálogo de procedimentos `createProcedure`, `updateProcedure`, `toggleProcedureActive`, `deleteProcedure` e planos de tratamento `createTreatmentPlan`, `updateTreatmentPlan`, `updateTreatmentPlanStatus`, `completeTreatmentPlanStage`, `deleteTreatmentPlan`).
    - `src/services/backupService.ts` (`exportDemoBackup`, `validateDemoBackupPayload`, `importDemoBackup` com backup de segurança pré-importação e `DemoBackupSummary`).

## [0.7.9] — Incremento 014-A.2 (Integridade Referencial Ampliada, Validações Centralizadas e Proteção de Registros Históricos)
### Adicionado e Corrigido
- **Validações Centralizadas (`src/domain/validation/centralValidationRules.ts`)**:
  - Camada pura e reutilizável (independente de UI) centralizando validações de identificadores (`isValidEntityId`, `isUuidFormat`), datas civis e intervalos, horários `HH:MM` (incluindo atravessamento de meia-noite), valores monetários em centavos inteiros + entrada `pt-BR`, quantidades, percentuais/`BasisPoints`, referências entre entidades, correspondência de paciente e mapas de transições de estado controladas (`BUDGET_STATUS_TRANSITIONS`, `APPOINTMENT_STATUS_TRANSITIONS`, `RECEIVABLE_STATUS_TRANSITIONS`, `PAYABLE_STATUS_TRANSITIONS`).
- **Proteção de Registros Históricos (`src/domain/budgetRules.ts`, `src/services/clinicService.ts`)**:
  - Corrigida `isBudgetEditable` para bloquear sobrescrita silenciosa de **orçamentos aceitos** (`status === 'aceito'`), além de orçamentos já convertidos em contas a receber ou cancelados.
- **Integridade Referencial Ampliada e Scanner Somente Leitura (`src/domain/storeIntegrityRules.ts`)**:
  - Expandida `validateStoreReferentialIntegrity` para auditar `Patient.organizationId/clinicId`, `Professional.organizationId/clinicId`, `OdontogramRecord`, `VitalSignsRecord`, `PatientClinicalAlertsRecord`, etapas de `TreatmentPlan` (`procedureId` e `appointmentId` com correspondência de paciente), prevenção de conversão duplicada de `Budget → ReceivableTitle` e correspondência de paciente entre `CrmOpportunity` e `Budget`.
  - Adicionado `findHistoricalInconsistencies(store)` como diagnóstico estritamente somente leitura que identifica inconsistências históricas sem nunca excluir ou sobrescrever registros automaticamente.

## [0.7.8] — Incremento 014-A.1 (Auditoria Funcional, Navegação, Segurança do Protótipo e Limpeza de Dependências)
### Auditado e Corrigido
- **Auditoria de Dependências (`package.json`, `.env.example`)**:
  - Removidas 6 dependências comprovadamente sem uso em `src/`, `tests/` e `vite.config.ts`: `@google/genai` (SDK externo de IA fora do escopo), `dotenv`, `express`, `motion`, `autoprefixer` e `@types/express`.
  - Removido placeholder não utilizado `GEMINI_API_KEY` de `.env.example`; `bun audit` executado sobre 264 pacotes com 0 vulnerabilidades.
- **Auditoria de Navegação, Interface e Segurança**:
  - Conferidas todas as rotas de `AppRouter.tsx`, 15 itens de `Sidebar.tsx` e todos os deep links de abas (`/financeiro/*`, `/precificacao/*`, `/crm/*`, `/relatorios/*`, `/cirurgias/*`, `/estoque/*`, `/modulos/*`) sem rotas quebradas ou botões sem ação.
  - Verificados 0 usos de `dangerouslySetInnerHTML`/`innerHTML`/`eval`, 0 segredos em código, 0 chamadas externas `fetch` e cobertura de sanitização contra formula injection (`downloadCsvFile`) em 100% das exportações CSV.

## [0.7.7] — Incremento 014-H (Diagnóstico Gerencial Determinístico, Consistência Cross-Module, Governança Documental e Consolidação V0.7.7)
### Adicionado e Consolidado
- **Diagnóstico Gerencial e Auditoria Cross-Module (`src/domain/analytics/goalsAlertsAndDiagnosticsRules.ts`, `src/modules/analytics/AnalyticsDiagnosticsTab.tsx`)**:
  - Avaliação 100% determinística (zero inteligência artificial) de completude de dados por módulo (Agenda, Precificação, Financeiro, Estoque, CRM), diagnóstico de gargalos operacionais com evidência e ação sugerida e verificação automática de consistência cross-module confrontando 5 indicadores consolidados contra seus serviços de domínio de origem.
- **Suíte Automatizada e Documentação de Governança (`tests/analyticsModule.test.ts`, `docs/`)**:
  - 15 testes automatizados em `tests/analyticsModule.test.ts` (total do projeto: **100/100 testes aprovados em 21 suítes**), incluindo todos os 15 cenários obrigatórios do Pacote 014, migração segura `2.11.0 → 2.12.0` com backup obrigatório e abort-on-failure, integridade referencial de `managerialGoals` e sanitização CSV.
  - Consolidação documental completa para exportação e auditoria técnica independente: `docs/DATA_MODEL.md`, `docs/MODULE_INVENTORY.md`, `docs/KPI_CATALOG.md`, `docs/TECHNICAL_DEBT.md`, `docs/PRODUCTION_GAPS.md`, `docs/TEST_REPORT.md` e atualização de `README.md`, `docs/ARCHITECTURE.md`, `docs/ROADMAP.md` e `docs/ACCEPTANCE_TESTS.md` (`schemaVersion: "2.12.0"`, `V0.7.7`).

## [0.7.6] — Incremento 014-G (Central de Relatórios Integrados, Exportação CSV Segura, Impressão Nativa e Favoritos)
### Adicionado
- **Central de Relatórios (`/relatorios`, `src/modules/analytics/AnalyticsReportsTab.tsx`, `src/services/analyticsService.ts`)**:
  - Ativação do módulo **Relatórios** no menu lateral (`/relatorios` e `/relatorios/:tab`) com 8 relatórios integrados (Resumo Executivo, Produtividade da Agenda, Consolidado Financeiro, Rentabilidade Econômica, Desempenho Comercial CRM, Gestão Cirúrgica/Pós-op, Patrimônio de Estoque Próprio e Metas & Alertas).
  - Exportação CSV segura via `downloadCsvFile` (proteção contra formula injection `=`, `+`, `-`, `@`), visualização pronta para impressão nativa (`window.print()`) e favoritos persistidos localmente (`FavoriteReportEntry`).

## [0.7.5] — Incremento 014-F (Central de Alertas Administrativos Deduplicados e Separação Lido ≠ Resolvido)
### Adicionado
- **Central de Alertas Administrativos (`src/domain/analytics/goalsAlertsAndDiagnosticsRules.ts`, `src/modules/analytics/AnalyticsAlertsTab.tsx`)**:
  - Agregação deduplicada por `alertKey` determinística em 7 categorias operacionais (`agenda`, `financeiro`, `cirurgia`, `pos_operatorio`, `estoque`, `crm`, `qualidade_dados`), estritamente administrativas (nunca clínicas ou diagnósticas).
  - Separação rígida entre ciência (`isRead` persistido em `AnalyticsAlertState`) e resolução (`isResolved`): marcar como lido nunca oculta ou resolve a pendência enquanto a causa persistir no módulo de origem.

## [0.7.4] — Incremento 014-E (Metas Gerenciais e Projeção Linear Determinística)
### Adicionado
- **Metas Gerenciais (`src/modules/analytics/AnalyticsGoalsTab.tsx`, `src/services/analyticsService.ts`)**:
  - CRUD completo de metas (`ManagerialGoal`) com direções `increase` (crescimento) e `decrease` (redução, ex.: taxa de faltas), cálculo determinístico de progresso/atingimento e projeção linear simples com hipóteses explícitas (sem IA), além de arquivamento lógico.

## [0.7.3] — Incremento 014-D (Inteligência Financeira, Ponto de Equilíbrio e Comparativo de Estruturas)
### Adicionado
- **Inteligência Financeira (`src/domain/analytics/financialIntelligenceRules.ts`, `src/modules/analytics/AnalyticsFinancialTab.tsx`)**:
  - Visão unificada separando explicitamente Regime de Competência × Regime de Caixa (excluindo transferências internas), margem de contribuição ponderada, ponto de equilíbrio estimado (`custos fixos ÷ margem de contribuição`), rentabilidade por procedimento e comparativo entre estruturas de atendimento separando receita própria de receita de terceiros, com rotulagem `apurado` vs `estimado`.

## [0.7.2] — Incremento 014-C (Produtividade e Capacidade da Agenda)
### Adicionado
- **Produtividade da Agenda (`src/domain/analytics/productivityAndCapacityRules.ts`, `src/modules/analytics/AnalyticsProductivityTab.tsx`)**:
  - Cálculo de horas disponíveis líquidas a partir de `ProfessionalAvailability` subtraindo `ScheduleBlock` restritivos, horas agendadas e atendidas com união de intervalos sobrepostos (`mergeAppointmentIntervalsMinutes`), taxa de ocupação (`null` quando horas disponíveis = 0), faltas (no-show), cancelamentos, novos pacientes atendidos (distinto de cadastro) e tabela detalhada por profissional.

## [0.7.1] — Incremento 014-B (Dashboard Executivo Aprimorado e Personalizável)
### Adicionado
- **Dashboard Executivo (`/`, `src/modules/dashboard/DashboardPage.tsx`, `src/services/analyticsService.ts`)**:
  - 4 perfis de visualização (`gestor`, `profissional_autonomo`, `recepcao_comercial`, `financeiro`), customização persistida de cartões visíveis e ordenação (`DashboardPreference`), consumo exclusivo do catálogo central de KPIs, deep links diretos e faixa executiva de alertas administrativos e metas.

## [0.7.0] — Incremento 014-A (Fundação de Inteligência Gerencial e Catálogo Central de 20 KPIs)
### Adicionado
- **Catálogo Central e Fundação (`src/types/analytics.ts`, `src/domain/analytics/kpiCatalogAndComparisonRules.ts`, `src/data/analyticsSeedData.ts`, `src/services/analyticsService.ts`)**:
  - Catálogo centralizado de 20 indicadores padronizados reutilizando diretamente os motores de domínio de origem (zero fórmulas concorrentes), filtros globais (período, profissional, especialidade, estrutura de atendimento), comparações temporais retornando `null` quando o período anterior é zero (nunca `Infinity`/`NaN`), classificação explícita `apurado` / `estimado` / `previsto` / `indisponivel` e migração retrocompatível `2.11.0 → 2.12.0` com backup obrigatório.

## [0.6.14] — Incremento 013-G (Dashboard Comercial, CPL/CAC/ROAS/ROI, Tempos de Conversão, 14 Relatórios CSV e Suíte de Testes)
### Adicionado e Aprimorado
- **Dashboard Comercial e Métricas (`src/domain/crm/crmAnalyticsAndAttributionRules.ts`, `src/modules/crm/CrmOverviewTab.tsx`, `src/modules/dashboard/DashboardPage.tsx`)**:
  - Indicadores por coorte com numerador/denominador explícitos e retorno `null` (**Indisponível**) quando denominador é zero (nunca `Infinity`, `NaN` ou `0%` artificial).
  - Cálculo de CPL (mídia e total), CAC (mídia e ampliado, excluindo pacientes recorrentes), ROAS com base de receita explícita (nunca apresentado como lucro), ROI gerencial de marketing baseado em margem de contribuição antes de aquisição (indisponível quando faltam dados de custos variáveis) e tempos de conversão (média e mediana excluindo registros incompletos).
  - Cartão compacto **Resumo Comercial / CRM (Demo)** integrado ao Dashboard Geral (`/`) com atalhos para `/crm`, `/crm/tarefas` e `/crm/orcamentos`.
- **14 Relatórios Gerenciais com Exportação CSV Segura (`src/modules/crm/CrmReportsTab.tsx`)**:
  - Leads por período, leads por origem/canal, funil de conversão, desempenho por profissional, desempenho por especialidade/serviço, comparecimento à avaliação, conversão de orçamentos, motivos de não conversão, desempenho de campanhas, CPL/CAC/ROAS/ROI, tempos de conversão, tarefas atrasadas, carteira de recuperação de orçamentos e pacientes elegíveis à reativação — todos filtráveis (incluindo modelo de atribuição `primeira_origem` vs. `origem_recente`) e exportáveis via `downloadCsvFile` com sanitização contra formula injection (`=`, `+`, `-`, `@`).
- **Suíte Automatizada e Documentação (`tests/crmModule.test.ts`, `docs/CRM_METHODOLOGY.md`)**:
  - Todos os 14 testes obrigatórios da Seção 44 + migração `2.10.0 → 2.11.0` com backup obrigatório e abort-on-failure + detecção de duplicidade + auditoria de atribuição + integridade referencial do CRM + sanitização CSV (`schemaVersion: "2.11.0"`, `V0.6.14`).

## [0.6.13] — Incremento 013-F (Motivos de Não Conversão, Recuperação de Orçamentos, Reativação Administrativa e Opt-out Promocional)
### Adicionado
- **Relacionamento, Recuperação e Opt-out (`src/modules/crm/CrmRelationshipTab.tsx`, `src/services/crmService.ts`)**:
  - Motivos administrativos de não conversão e reabertura explícita preservando integralmente o histórico anterior da oportunidade.
  - Carteira de recuperação de orçamentos por faixa (`aguardando retorno`, `vencendo em breve`, `vencidos`, `sem contato recente`, `em negociação`).
  - Segmentação administrativa de pacientes para reativação (sem sugerir necessidade clínica) e controle de preferências de contato com **opt-out promocional** bloqueando estritamente fluxos promocionais enquanto preserva comunicações assistenciais.

## [0.6.12] — Incremento 013-E (Campanhas Manuais, Investimentos Previsto × Realizado e Anti-Duplicação Financeira)
### Adicionado
- **Campanhas e Investimentos (`src/modules/crm/CrmCampaignsTab.tsx`, `src/services/crmService.ts`)**:
  - Cadastro manual de campanhas de marketing com separação explícita entre métricas manuais externas (impressões, alcance, cliques) e métricas calculadas pelo sistema.
  - Registro de investimentos previsto e realizado (`midia`, `conteudo`, `agencia`, `outros`) com opção de vínculo a `PayableTitle` existente no Financeiro sob bloqueio anti-duplicação.

## [0.6.11] — Incremento 013-D (Integração com Agenda, Conversão Lead → Paciente e Orçamentos sem Dupla Contagem)
### Adicionado
- **Fluxos Integrados (`src/modules/crm/CrmLeadsTab.tsx`, `src/modules/crm/CrmPipelineTab.tsx`, `src/modules/crm/CrmBudgetsTab.tsx`, `src/modules/patients/PatientFormModal.tsx`)**:
  - Agendamento de avaliação reutilizando `AppointmentFormModal` (sem duplicar agendamentos), conversão/vinculação de lead a paciente reutilizando `PatientFormModal` (sem criar anamnese automática nem contar cadastro como contratação) e gestão de orçamentos reutilizando `store.budgets` / `BudgetFormModal` sem valores concorrentes e sem dupla contagem quando convertidos em `ReceivableTitle`.

## [0.6.10] — Incremento 013-C (Registros de Contato, Central de Tarefas Comerciais e Modelos de Mensagem)
### Adicionado
- **Contatos, Tarefas e Modelos (`src/modules/crm/CrmTasksTab.tsx`, `src/domain/crm/crmPipelineAndTaskRules.ts`)**:
  - Registro manual de interações comerciais, tarefas administrativas com status atrasado derivado em tempo real e Central de Tarefas (hoje, atrasadas, próximas, leads sem primeiro contato, oportunidades sem próxima ação e orçamentos aguardando retorno).
  - Modelos de mensagens administrativas reutilizáveis com variáveis simples (`{{nome}}`, `{{profissional}}`, `{{clinica}}`, `{{data_avaliacao}}`, `{{hora_avaliacao}}`) e cópia manual para área de transferência (sem disparo automático).

## [0.6.9] — Incremento 013-B (Funil Visual Kanban, Oportunidades Separadas de Leads e Guarda de Etapas Verificáveis)
### Adicionado
- **Pipeline Kanban (`src/modules/crm/CrmPipelineTab.tsx`, `src/modules/crm/CrmSettingsTab.tsx`)**:
  - 10 etapas padrão customizáveis mantendo `semanticCategory` estável, oportunidades separadas de leads (valor estimado ≠ receita reconhecida), drag and drop HTML5 + seletor acessível, histórico auditável de movimentações e 9+ filtros combináveis.
  - Guarda de integridade garantindo que mover um card no Kanban **jamais** conclua consultas na Agenda ou gere receitas no Financeiro automaticamente.

## [0.6.8] — Incremento 013-A (Fundação Isolada do CRM, Leads, Canais de Aquisição, Atribuição e Detecção de Duplicidade)
### Adicionado
- **Fundação e Leads (`src/types/crm.ts`, `src/services/crmService.ts`, `src/domain/crm/`, `src/data/crmSeedData.ts`, `src/modules/crm/CrmPage.tsx`, `src/modules/crm/CrmLeadsTab.tsx`)**:
  - Ativação do módulo **CRM** no menu lateral (`/crm`) com serviço isolado fora de `clinicService.ts`, 13 canais nativos + customizados separando origem de aquisição de canal de contato, atribuição de primeira origem e origem recente com histórico de correções, detecção de possíveis duplicidades (alerta sem mesclagem automática) e migração `2.10.0 → 2.11.0` com backup obrigatório em `MIGRATION_BACKUP_STORAGE_KEY`.

## [0.6.7] — Incremento 012-H (Dashboard de Estoque, Reposição, 15 Relatórios CSV, Análise Descritiva e Suíte de Testes)
### Adicionado e Aprimorado
- **Dashboard e Reposição (`src/modules/inventory/InventoryOverviewTab.tsx`, `src/domain/inventory/inventoryCountAndReportingRules.ts`)**:
  - KPIs em tempo real derivados do ledger: itens ativos, itens abaixo do mínimo, itens zerados, lotes vencendo/vencidos, pedidos pendentes, pendências de conciliação e valoração patrimonial **exclusivamente de estoque próprio** (materiais de terceiros/consignados segregados; nunca soma quantidades de unidades incompatíveis).
  - Alertas de reposição com conversão direta em Solicitação de Compra (`createPurchaseRequisition`) mediante ação do usuário — nunca gera compras automáticas.
- **15 Relatórios Gerenciais com Exportação CSV Segura (`src/modules/inventory/InventoryReportsTab.tsx`)**:
  - Posição atual, por local, por categoria, abaixo do mínimo, vencendo, vencidos/bloqueados, movimentações, consumo por paciente, consumo por procedimento, consumo por profissional, previsto × realizado, compras por fornecedor, compras por período, perdas/descartes e histórico de rastreabilidade (`Lote ↔ Paciente/Cirurgia`), todos exportáveis via `downloadCsvFile` com proteção contra formula injection (`=`, `+`, `-`, `@`).
  - Análise descritiva de consumo mensal (média móvel simples sobre histórico local com hipóteses explícitas e cobertura estimada em dias, sem IA).
- **Suíte Automatizada (`tests/inventoryModule.test.ts`)**:
  - 18 testes obrigatórios da Seção 47 + teste de migração `2.9.0 → 2.10.0` com backup obrigatório e abort-on-failure + validação de integridade referencial e sanitização CSV (`schemaVersion: "2.10.0"`, `V0.6.7`).

## [0.6.6] — Incremento 012-G (Integração com Cirurgias, Fichas Técnicas, Custo Médio/Específico e Rentabilidade)
### Adicionado
- **Custeio e Consumo Confirmado (`src/services/inventoryService.ts`, `src/modules/inventory/InventoryConsumptionTab.tsx`)**:
  - Custo médio ponderado móvel (fungíveis) e custo específico por lote/série (rastreáveis) com preservação imutável do custo histórico em cada saída.
  - Consumo clínico/cirúrgico exclusivamente mediante confirmação explícita (nunca baixa automática no agendamento/planejamento), proteção contra duplicidade e retorno administrativo de material lacrado não utilizado.
  - Integração transversal em **Cirurgias (`CaseOperativeAndMaterialsTabs.tsx`, `surgeryService.ts`)**: vínculo opcional a produto/lote FEFO, baixa confirmada com fallback para pendência administrativa sem saldo negativo, marcação de material de terceiros sem afetar estoque próprio e liberação automática de reservas ao cancelar cirurgia sem gerar baixa.
  - Integração em **Precificação (`TechnicalSheetsTab.tsx`, `ProfitabilityAndBreakEvenTab.tsx`)**: seleção de produtos do catálogo central de estoque nas fichas técnicas (preservando versões históricas) e seção de comparação Previsto × Realizado com separação explícita entre Aquisição (Caixa) e Consumo Efetivo (Custo Econômico), sem dupla contagem e sem alterar preços contratados.

## [0.6.5] — Incremento 012-F (Inventário Físico, Perdas/Descartes e Estornos Compensatórios)
### Adicionado
- **Inventário e Conciliação (`src/modules/inventory/InventoryCountsTab.tsx`)**:
  - Contagens por escopo (geral, local, categoria, produto, lote) onde rascunhos nunca alteram saldos, revalidação obrigatória contra movimentações ocorridas após o snapshot e aplicação única de ajustes justificados (`adjustmentsApplied`).
  - Registro estruturado de perdas/descartes com motivos e estorno compensatório preservando movimentação original e validando integridade contra saldo negativo.

## [0.6.4] — Incremento 012-E (Requisições, Cotações Comparativas, Pedidos, Recebimentos e Contas a Pagar)
### Adicionado
- **Fluxo de Compras (`src/modules/inventory/InventoryProcurementTab.tsx`, `src/domain/inventory/procurementRules.ts`)**:
  - Solicitações de compra, cotações multi-fornecedor normalizadas para a unidade equivalente de consumo (decisão sempre manual do usuário), pedidos de compra com rateio exato de frete/despesas/descontos/impostos não recuperáveis informados (pedido confirmado não é entrada física).
  - Recebimento total e parcial com guarda de idempotência (`receiptIdempotencyKey`) contra duplicidade e bloqueio de recebimento excedente.
  - Geração de `PayableTitle` no módulo Financeiro existente (`isInventoryAcquisition: true`) somente mediante confirmação explícita do usuário e bloqueio anti-duplicação por pedido.

## [0.6.3] — Incremento 012-D (Lotes, Validades FEFO, Séries e Rastreabilidade Bidirecional)
### Adicionado
- **Lotes e Rastreabilidade (`src/modules/inventory/InventoryLotsAndTraceabilityTab.tsx`, `src/domain/inventory/lotAndTraceabilityRules.ts`)**:
  - Gestão de lotes com alertas configuráveis (30/60/90 dias), distinção explícita entre validade não aplicável e não informada, ordenação operacional FEFO e bloqueio de lotes vencidos/quarentena/interditados/recall para uso normal.
  - Controle de números de série com bloqueio de duplicidade e consulta bidirecional (`Lote ↔ Paciente/Cirurgia` e `Paciente → Materiais/Lotes`).

## [0.6.2] — Incremento 012-C (Locais de Armazenamento, Posse, Ledger de Movimentações, Transferências e Reservas)
### Adicionado
- **Estoques e Movimentações (`src/modules/inventory/InventoryStockAndMovementsTab.tsx`, `src/domain/inventory/stockLedgerRules.ts`)**:
  - Múltiplos locais de armazenamento (`InventoryLocation`), separação entre estoque próprio e consignado/hospitalar/terceiros, saldos 100% derivados do ledger (proibição de edição direta e bloqueio de saldo negativo), transferências atômicas entre locais preservando total geral e reservas diferenciando físico, reservado, disponível e em pedido.

## [0.6.1] — Incremento 012-B (Fornecedores Integrados e Histórico Comercial de Preços)
### Adicionado
- **Fornecedores (`src/modules/inventory/InventorySuppliersTab.tsx`)**:
  - Reutilização da entidade `Supplier` do Financeiro (sem duplicação), vínculos multi-fornecedor por produto (`ProductSupplierLink`) com preservação do histórico de preços e consulta comercial consolidada.

## [0.6.0] — Incremento 012-A (Fundação Isolada de Estoque e Catálogo de Produtos/Variantes)
### Adicionado
- **Fundação e Catálogo (`src/types/inventory.ts`, `src/services/inventoryService.ts`, `src/modules/inventory/InventoryProductsTab.tsx`, `src/modules/inventory/InventoryPage.tsx`)**:
  - Ativação do módulo **Estoque** no menu lateral (`/estoque`), catálogo com 16 categorias nativas + customizadas, 13 unidades + customizadas, fatores de conversão `compra → armazenamento → consumo`, consumo fracionário (`QTY_SCALE = 10_000`), variantes com IDs distintos, inativação segura preservando histórico e migração retrocompatível `2.9.0 → 2.10.0` com cópia prévia obrigatória em `MIGRATION_BACKUP_STORAGE_KEY`.

## [0.5.7] — Incremento 011-H (Custos Cirúrgicos, Indicadores, Integrações Transversais e Testes)
### Adicionado e Aprimorado
- **Custos e Rentabilidade por Caso Cirúrgico (`src/domain/surgery/surgicalCostAndIndicatorsRules.ts`, `src/modules/surgery/CaseFinanceAndHistoryTabs.tsx`)**:
  - Reaproveitamento integral dos motores oficiais de Precificação (`evaluateMetricsForPrice`, `evaluateCapacityConfig`, `computeProfileAllocatedFixedCosts`) sem criar fórmulas concorrentes.
  - Comparativo de materiais planejados vs. utilizados, custos extras (sala, hospital, laboratório, equipe) e duração planejada vs. real, com proteção anti-dupla contagem para itens vinculados a `PayableTitle` existente e exclusão explícita de valores pagos diretamente pelo paciente a terceiros (`paidDirectlyByPatientToThirdParty`).
  - Garantia estrita de que marcar uma cirurgia como `realizada` **não gera** movimentação financeira automática.
- **Indicadores Gerenciais e de Intercorrências (`src/modules/surgery/SurgeryIndicatorsTab.tsx`)**:
  - Indicadores cirúrgicos filtráveis (volume, adiamentos/cancelamentos, duração média planejada vs. real, custo de materiais utilizados por local/procedimento) e indicadores descritivos de intercorrências com numerador, denominador, período, critério de inclusão e aviso de completude (sem rankings clínicos comparativos de profissionais).
- **Integrações Transversais e Suíte Automatizada (`tests/surgeryModule.test.ts`)**:
  - Card compacto **"Resumo Cirúrgico (Demo)"** no Dashboard, aba **Cirurgias** no Perfil do Paciente (`PatientSurgeriesTab.tsx`), vínculo/criação a partir de `AppointmentDetailModal` e `TreatmentPlanDetailModal` e entrada por referência na linha do tempo clínica (`SharedClinicalWorkspace.tsx`) sem duplicação de texto clínico.
  - Suíte automatizada `tests/surgeryModule.test.ts` (14 testes em 9 suítes; 50/50 no total do projeto) e atualização global para `V0.5.7` (`schemaVersion: "2.9.0"`).

## [0.5.6] — Incremento 011-G (Modelos e Protocolos Cirúrgicos Estruturais Versionados)
### Adicionado
- **Modelos Estruturais Personalizáveis (`src/modules/surgery/SurgeryProtocolsTab.tsx`, `src/data/surgerySeedData.ts`)**:
  - 7 modelos estruturais iniciais (Exodontia simples, Terceiro molar incluso, Implante unitário, Enxerto ósseo, Cirurgia periodontal, Bucomaxilofacial hospitalar e Pequeno procedimento ambulatorial) contendo exclusivamente tópicos administrativos/estruturais (sem achados clínicos, diagnósticos, prescrições ou doses pré-preenchidas).
  - Versionamento imutável (`v1 → v2+`) preservando a referência exata em casos cirúrgicos anteriores e bloqueio de exclusão de modelos já utilizados (permitindo apenas inativação).

## [0.5.5] — Incremento 011-F (Acompanhamento Pós-Operatório, Escala de Dor e Intercorrências)
### Adicionado
- **Seguimento Pós-Operatório (`src/domain/surgery/postOpRules.ts`, `src/modules/surgery/CasePostOpTab.tsx`)**:
  - Plano individual de seguimento com retornos integrados à Agenda (nunca marcados automaticamente como realizados pela passagem da data).
  - Evoluções pós-operatórias com origem da informação (`relato_paciente`, `relato_responsavel`, `observacao_profissional`), achados em 4 estados (`presente`, `negado`, `desconhecido`, `nao_avaliado`) e gráfico SVG cronológico da escala de dor (0–10) omitindo explicitamente registros `null`/`undefined` sem jamais convertê-los em `0`.
  - Registro estruturado de intercorrências (categoria/prioridade manuais, 4 status) e log manual de contatos pós-operatórios.

## [0.5.4] — Incremento 011-E (Rastreabilidade de Implantes, Biomateriais e Odontograma)
### Adicionado
- **Rastreabilidade Cirúrgica (`src/domain/surgery/traceabilityRules.ts`, `src/modules/surgery/CaseOperativeAndMaterialsTabs.tsx`)**:
  - Registro em 9 categorias com estágios `planejado`, `utilizado` e `nao_utilizado`, suporte a quantidades fracionárias (ex.: `0,5 g`), lote, série, UDI, registro sanitário informado pelo usuário (sem alegação de validação Anvisa) e sinalização de item pago diretamente pelo paciente a terceiros.
  - Integração opcional com o Odontograma (`registerImplantInOdontogram`) mediante confirmação explícita do usuário, criando novo `OdontogramRecord` vinculado a `surgicalCaseId` e preservando integralmente registros dentários anteriores.

## [0.5.3] — Incremento 011-D (Registro Transoperatório Imutável e Retificações)
### Adicionado
- **Registro Transoperatório (`src/domain/surgery/operativeRecordRules.ts`)**:
  - Instantes completos `YYYY-MM-DDTHH:mm` com cálculo civil exato de duração suportando travessia da meia-noite (`22:30 → 01:15 = 165 min`) e comparativo planejado vs. agendado vs. real.
  - Rascunhos editáveis e registros finalizados imutáveis (bloqueando sobrescrita ou exclusão pela interface) com acréscimo de retificações vinculadas preservando conteúdo e autoria originais.

## [0.5.2] — Incremento 011-C (Preparação e Checklist Pré-Operatório)
### Adicionado
- **Checklist e Exames Pré-Operatórios (`src/domain/surgery/preOpRules.ts`, `src/modules/surgery/CasePreOpTabs.tsx`)**:
  - Checklist personalizável em 10 categorias (`pendente`, `conferido`, `nao_aplicavel` com justificativa obrigatória — nunca marcado automaticamente), exames pré-operatórios em 5 status com referência a anexos, vínculo a documentos clínicos existentes (com aviso explícito de caráter demonstrativo) e avaliação pré-operatória individual registrada pelo profissional.
  - Resumo neutro de pendências diferenciando administrativo, documentação, exames e verificações clínicas sem gerar selo automático de liberação cirúrgica.

## [0.5.1] — Incremento 011-B (Planejamento Cirúrgico, Equipe e Consistência com Agenda)
### Adicionado
- **Detalhe do Caso (`/cirurgias/caso/:caseId`, `SurgeryCaseDetailPage.tsx`, `CasePlanningAndTeamTabs.tsx`)**:
  - Página dedicada em 10 abas com planejamento estruturado, locais reutilizando `CareStructureProfile`, equipe interna e contatos externos (com aviso explícito de ausência de acesso ao prontuário para externos) e sincronização de reagendamentos com casos não realizados preservando integralmente o histórico de casos já realizados.

## [0.5.0] — Incremento 011-A (Central Cirúrgica e Fundação Isolada)
### Adicionado
- **Fundação Isolada (`src/types/surgery.ts`, `src/services/surgeryService.ts`, `src/domain/surgery/surgicalCaseRules.ts`, `src/modules/surgery/SurgeryPage.tsx`)**:
  - Ativação do módulo **Cirurgias** no menu lateral (`/cirurgias`), criação/edição de casos cirúrgicos com código sequencial (`CIR-0001`), 9 status com transições controladas (sem marcação automática por data e exigindo confirmação explícita para encerramento), proteção por arquivamento (impedindo exclusão física de casos com histórico clínico) e migração retrocompatível `2.8.0 → 2.9.0` com cópia prévia obrigatória em `MIGRATION_BACKUP_STORAGE_KEY`.

## [0.4.6] — Incremento 010-G (Rentabilidade, Ponto de Equilíbrio, Dashboard, Integração com Orçamentos e Testes)
### Adicionado e Aprimorado
- **Rentabilidade e Ponto de Equilíbrio (`src/domain/pricing/profitabilityRules.ts`, `src/modules/pricing/ProfitabilityAndBreakEvenTab.tsx`, `src/modules/pricing/PricingOverviewTab.tsx`)**:
  - Análise de rentabilidade por procedimento e comparativo por estrutura/profissional separando explicitamente dados **estimados** (fichas técnicas), **mistos** e **apurados**, além de distinguir receita bruta da organização vs. receita própria do profissional em terceiros/hospitais.
  - Cálculo de **ponto de equilíbrio simples e ponderado pelo mix de receitas** (nunca média aritmética simples), estimativa de horas e ocupação necessárias com alerta explícito de inviabilidade de capacidade (`ocupação > 100%`) e receita-alvo para resultado mensal desejado.
  - Painel **Visão Geral de Precificação** (com atalhos para as 11 abas de `/precificacao`) e **Configurações de Precificação** (`PricingSettingsTab.tsx`).
- **Integração Explícita com Orçamentos (`src/modules/finance/BudgetFormModal.tsx`)**:
  - Sugestão opcional do preço aprovado na Precificação diretamente na criação/edição de orçamentos em rascunho mediante confirmação explícita por clique, preservando integralmente orçamentos históricos e já aceitos.
- **Suíte Automatizada e Documentação (`tests/pricingEngine.test.ts`, `docs/PRICING_FORMULAS.md`)**:
  - Implementação dos 15 testes matemáticos obrigatórios (Seção 38) e 4 testes adicionais de agenda sobreposta, mix ponderado, migração `2.7.0 → 2.8.0` com verificação de cópia prévia e integridade referencial de backup.
  - Atualização da versão global para `V0.4.6` (`schemaVersion: "2.8.0"`).

## [0.4.5] — Incremento 010-F (Simulador de Negociação e Comparação de Cenários)
### Adicionado
- **Simulador de Negociação em Tempo Real (`src/domain/pricing/negotiationSimulatorRules.ts`, `src/modules/pricing/NegotiationSimulatorTab.tsx`)**:
  - Simulação instantânea com desconto em valor (`R$`) ou percentual (`%`), parcelamento, meios de pagamento do Financeiro separando taxa de processamento e taxa adicional de antecipação (sem dupla incidência) e 4 faixas de alerta de margem (`acima_alvo`, `abaixo_alvo`, `abaixo_cobertura`, `abaixo_variavel` com alerta explícito de margem de contribuição negativa) sem bloquear decisões conscientes.
  - Tabela comparativa lado a lado e salvamento de cenários demonstrativos sem gerar movimentações financeiras ou alterar o catálogo.

## [0.4.4] — Incremento 010-E (Motor de Precificação, Memória de Cálculo e Snapshots Imutáveis)
### Adicionado
- **Motor Matemático Exato (`src/domain/pricing/pricingEngine.ts`, `src/modules/pricing/PricingEngineTab.tsx`)**:
  - Aritmética racional exata em `BigInt` (`RATIO_SCALE = 10^12`) com arredondamento `ceil` ao centavo para preço de cobertura e preço-alvo sobre margem de receita, diferenciando explicitamente markup multiplicador, acréscimo % sobre custo, margem de contribuição (sem abater fixos alocados) e margem operacional líquida.
  - Resolução encadeada de despesas proporcionais com bases mistas (`gross_revenue`, `net_after_discount`, `net_after_card_fees`, `net_after_clinic_share`), bloqueio explícito de denominador $\le 0$ e proteção anti-duplicidade para aluguel de sala e remuneração fixa do profissional.
  - Memória de cálculo transparente, aprovação de snapshots imutáveis (`PricingCalculationSnapshot`) e atualização opcional do preço de referência no catálogo (`FinancialPricingPrep`) mediante confirmação explícita.

## [0.4.3] — Incremento 010-D (Catálogo de Materiais/Insumos e Fichas Técnicas Versionadas)
### Adicionado
- **Materiais e Fichas Técnicas (`src/domain/pricing/technicalSheetRules.ts`, `src/modules/pricing/TechnicalSheetsTab.tsx`)**:
  - Cadastro de materiais/insumos com unidade de compra, unidade de utilização, fator de conversão, consumo fracionário e percentual de perda estimada.
  - Fichas técnicas por procedimento e estrutura econômica suportando materiais, serviços laboratoriais, equipe auxiliar, taxas hospitalares e itens pagos diretamente pelo paciente a terceiros (`paidDirectlyByPatientToThirdParty`).
  - Versionamento imutável (`v1 → v2+`) preservando versões anteriores, snapshots aprovados e orçamentos históricos.

## [0.4.2] — Incremento 010-C (Capacidade Produtiva e Custo da Hora Clínica)
### Adicionado
- **Capacidade e Hora Clínica (`src/domain/pricing/capacityRules.ts`, `src/modules/pricing/CapacityAndClinicalHourTab.tsx`)**:
  - Cálculo de horas disponíveis líquidas (respeitando `hoursAlreadyNetOfBreaks`), 4 cenários de ocupação (`conservador`, `esperado`, `otimista`, `personalizado`) e proteção contra divisão por zero ou horas produtivas inválidas.
  - Referência real da agenda com união de intervalos sobrepostos por profissional e data (evitando contagem duplicada de encaixes) e separação entre horas agendadas e efetivamente concluídas.

## [0.4.1] — Incremento 010-B (Gestão de Custos, Rateio Compartilhado e Importação Seletiva do Financeiro)
### Adicionado
- **Custos e Rateios (`src/domain/pricing/costManagementRules.ts`, `src/modules/pricing/FixedCostsTab.tsx`)**:
  - Classificação por natureza (`custo_fixo`, `custo_variavel`, `custo_direto`, `custo_indireto`, `custo_compartilhado`, `despesa_proporcional_receita`, `investimento`, `depreciacao_economica`), periodicidade com equivalência mensal, exclusão de investimentos e terceiros do custo operacional mensal e alertas de duplicidade (manual vs. importado e remuneração fixa).
  - Rateio de custos compartilhados bloqueando soma $> 100\%$, explicitando parcela não alocada e impedindo dupla contagem entre custo original e fatias rateadas.
  - Importação seletiva somente leitura de despesas médias do módulo Financeiro com bloqueio de duplicação por categoria/período/perfil.

## [0.4.0] — Incremento 010-A (Estruturas Econômicas de Atendimento e Fundação Isolada do Módulo)
### Adicionado
- **Arquitetura Isolada e Perfis Econômicos (`src/types/pricing.ts`, `src/domain/pricing/careStructureRules.ts`, `src/services/pricingService.ts`, `src/data/pricingSeedData.ts`, `src/modules/pricing/CareStructuresTab.tsx`)**:
  - Modelagem isolada fora de `clinicService.ts`, com suporte a múltiplos vínculos por profissional (clínica própria, consultório alugado por hora/turno, clínica parceira, hospital, atendimento domiciliar), matriz de responsabilidade de despesas e separação rigorosa entre receita própria e honorário em terceiros.
  - Migração retrocompatível para `schemaVersion: "2.8.0"` com verificação obrigatória da cópia prévia e extensão da integridade referencial em `storeIntegrityRules.ts` e na importação de backups.

## [0.3.7] — Pacote de Estabilização 009-A (Auditoria Técnica Pré-Precificação)
### Corrigido e Endurecido
- **`HT-BUG-002` — Conversão Monetária pt-BR (`src/domain/financialMath.ts` e formulários financeiros)**:
  - Padronização estrita de `parseCurrencyInputToCents` para o formato `pt-BR` com aritmética inteira via `BigInt` (`"1.250"` agora converte corretamente para `125000` centavos em vez de `125`), rejeitando formatos malformados (`"1.25"`, `"10,123"`, `"10,"`, `"abc"`), adicionando `parseOptionalCurrencyInputToCents`, limites seguros (`MAX_SAFE_MONEY_CENTS`) e função explícita `parseCurrencyInputForLocale`.
  - Auditoria de todos os formulários financeiros (`ReceivableFormModal`, `PayablesTab`, `BudgetFormModal`, `BudgetConvertModal`, `CommissionsTab`, `FinancialAccountsTab`) eliminando coerções silenciosas `?? 0` sobre entradas opcionais malformadas.
- **`HT-BUG-003` — Validação de Datas Civis (`src/lib/date.ts`, regras financeiras e `src/domain/storeIntegrityRules.ts`)**:
  - Endurecimento de `isValidIsoDate` / `isValidCivilDate` validando existência real de mês/dia e anos bissextos (rejeita `2026-02-31`, `2026-02-29`, `2026-13-01`, `2026-04-31`; aceita `2028-02-29`), aplicado a todos os fluxos financeiros e à liquidação de cartões.
  - Detecção não destrutiva de eventuais datas históricas inconsistentes (`findInconsistentFinancialDates`) com aviso na Visão Geral Financeira sem alterar dados existentes.
- **`HT-BUG-004` — Saldo Inicial com Data de Referência (`src/types/financial.ts`, `financialMath.ts`, `cashFlowRules.ts`, `FinancialAccountsTab.tsx`, `localStorageRepository.ts`)**:
  - Adição de `initialBalanceDate` e `initialBalanceDateSource` (`'configured' | 'migrated_unreviewed'`) em `FinancialAccount`, impedindo dupla contagem de movimentações estritamente anteriores à data de referência e suportando saldo na data de corte.
  - Migração retrocompatível (`schemaVersion: "2.6.0"` → `"2.7.0"`) atribuindo data de referência compatível com a movimentação mais antiga de cada conta legada, preservando 100% dos saldos atuais e sinalizando revisão administrativa na interface.
  - Separação explícita entre saldo disponível em contas ativas e valores previstos a liquidar em cartão (`cartao_recebimento`) tanto em Contas Financeiras quanto na Visão Geral.
- **`HT-BUG-005` — Backup, Migrações e Integridade Referencial (`src/repositories/localStorageRepository.ts`, `src/services/clinicService.ts`, `src/domain/storeIntegrityRules.ts`)**:
  - Verificação obrigatória do retorno de `safeWriteLocalStorage(MIGRATION_BACKUP_STORAGE_KEY, ...)` antes de migrações locais e antes da importação de backup JSON, abortando a operação e preservando o estado anterior caso a cópia de segurança falhe.
  - Validação estrutural e de integridade referencial (`validateStoreReferentialIntegrity`) na importação de backups JSON, rejeitando registros órfãos, referências cruzadas inválidas, valores monetários inválidos ou datas corrompidas.
- **`HT-BUG-006` — Integridade de Prontuários, Documentos e Anexos (`src/services/clinicService.ts`)**:
  - Validação centralizada (`validateClinicalEntityLinks`) verificando existência e pertencimento à organização/clínica ativa de paciente, profissional e atendimento (exigindo `appointment.patientId === patientId`) em `createClinicalDocument`, `finalizeClinicalDocument`, `createClinicalAttachment`, `saveClinicalFormRecord`, `savePatientClinicalAlerts`, `saveOdontogramRecord` e `createVitalSignsRecord`.
  - Bloqueio de refinalização/sobrescrita em `finalizeClinicalDocument` para documentos já finalizados, preservando autoria e conteúdo, além de validação de data civil em `createClinicalAttachment`.
- **`HT-MEL-007` — Separação Metodológica Financeira (`src/domain/financialReportingRules.ts`, `src/modules/finance/FinanceOverviewTab.tsx`)**:
  - Separação rigorosa entre **Competência** (`recognizedBillingCents`, `recognizedPayablesCents`, `recognizedCommissionsCents` por `referenceDate` e `recognizedCardFeesCents` por `transactionDate`) e **Referência de Caixa** (`cashResultCents`, `paidPayoutsCents` por `paidAt` e `settledCardFeesCents` por `actualSettlementDate`), sem misturar bases no Resultado Gerencial Simplificado (Não DRE) e exibindo notas metodológicas e limitações explícitas.
- **Testes Automatizados Permanentes (`tests/financialStabilization.test.ts`, `package.json`)**:
  - Criação da suíte automatizada (`npm test`) cobrindo `HT-BUG-002` a `HT-BUG-006`, `HT-MEL-007`, parcelamentos, taxas de cartão, transferências, ajustes manuais e estornos.

## [0.3.6] — Incremento 009-G (Visão Geral Financeira, Relatórios e Exportação CSV Segura)
### Adicionado e Aprimorado
- **Visão Geral Financeira (`src/domain/financialReportingRules.ts`, `src/modules/finance/FinanceOverviewTab.tsx`)**:
  - Painel executivo com filtro de período e atalhos rápidos (`Últimos 30 dias`, `Este mês`, `Mês anterior`).
  - Cálculo dinâmico de 11 indicadores a partir dos registros armazenados: Faturamento reconhecido, Recebimentos efetivos, Despesas reconhecidas, Pagamentos efetivos, Resultado de caixa, Saldo disponível em contas (excluindo conta de liquidação de cartão, exibida separadamente), Contas a receber em aberto, Contas a pagar em aberto, Valores em atraso, Previsão de fluxo projetado e Ticket médio.
  - Gráficos em barras simples para Receitas por categoria, Despesas por categoria e Faturamento por especialidade.
  - Quadro dedicado de **Resultado Gerencial Simplificado (Competência — Não Contábil / Não é DRE)** estritamente separado do Resultado de Caixa.
- **10 Relatórios Financeiros e Exportação CSV Segura (`src/modules/finance/FinanceReportsTab.tsx`, `src/lib/csvExport.ts`)**:
  - Relatórios filtráveis de Contas a receber, Contas a pagar, Fluxo de caixa realizado e projetado, Extrato por conta, Receitas/despesas por categoria, Por centro de custo, Faturamento por profissional/procedimento, Orçamentos e conversão, Comissões e repasses e Inadimplência.
  - Exportação em CSV compatível com Excel `pt-BR` (`UTF-8 BOM`, delimitador `;`) com neutralização de caracteres de injeção de fórmulas (`=`, `+`, `-`, `@`, `\t`, `\r`).
- **Integração no Dashboard e Versão (`DashboardPage.tsx`, `FinancePage.tsx`)**:
  - Card compacto **"Resumo Financeiro (Demo)"** no Dashboard principal com atalho direto para `/financeiro/visao-geral`.
  - Migração incremental para `schemaVersion` `"2.6.0"` (`appVersion` `"0.3.6"`), preservando integralmente dados anteriores.

## [0.3.5] — Incremento 009-F (Comissões e Repasses a Profissionais)
### Adicionado e Aprimorado
- **Regras de Comissão com Precedência (`src/domain/commissionRules.ts`, `src/modules/finance/CommissionsTab.tsx`)**:
  - Cadastro, edição e inativação de regras gerais por profissional e exceções específicas por procedimento (`resolveCommissionRule` prioriza regra específica ativa sobre regra geral).
  - Modalidades em centavos fixos (`fixed_cents`), percentual em pontos-base (`percentage_bp`) ou sem repasse (`none`), com bases (`gross_procedure`, `net_after_discount`, `actually_received`, `custom_base`) e gatilhos (`procedure_completed`, `financial_receipt`, `manual_approval`).
  - Preservação histórica: cada `CommissionEntry` grava `ruleDescriptionSnapshot` imutável, impedindo reescrita retroativa ao editar regras.
- **Apurações, Aprovações, Estornos e Repasses (`clinicService.ts`)**:
  - Apuração explícita (`generatePendingCommissionEntries`) com chave `sourceKey` para evitar duplicidades sobre o mesmo atendimento, etapa ou recebimento.
  - Fluxo completo de lançamento manual, aprovação em lote, estorno justificado e fechamento de repasse (`createProfessionalPayout`) gerando exatamente uma `FinancialMovement` (`origin: 'repasse'`) sem duplicar despesa em Contas a pagar.
- **Migração incremental**: Atualização para `schemaVersion` `"2.5.0"` com regras, apurações e 1 repasse demonstrativo inicial.

## [0.3.4] — Incremento 009-E (Orçamentos Comerciais e Aba Financeira do Paciente)
### Adicionado e Aprimorado
- **Orçamentos Comerciais (`src/domain/budgetRules.ts`, `src/modules/finance/BudgetsTab.tsx`, `BudgetFormModal.tsx`, `BudgetPrintPreview.tsx`, `BudgetConvertModal.tsx`)**:
  - Criação e edição de orçamentos com código sequencial (`ORC-0001`), vínculo opcional a plano de tratamento, itens do catálogo de procedimentos (com snapshot) ou itens livres, descontos por item e desconto global em centavos inteiros.
  - Fluxo de status comercial (`rascunho`, `apresentado`, `em_negociacao`, `aceito`, `recusado`, `expirado`, `cancelado`) com aviso explícito de que o aceite comercial demonstrativo não substitui assinatura digital nem recebimento em caixa.
  - Visualização para impressão com carimbo demonstrativo sem validade fiscal.
  - Conversão explícita em Contas a Receber (`convertBudgetToReceivables`) com geração de título e parcelas, bloqueio estrito de conversão duplicada e preservação de não-automação de caixa/etapas clínicas.
  - Atalho `"Gerar orçamento"` no modal de detalhes do plano de tratamento (`TreatmentPlanDetailModal.tsx`).
- **Aba Financeira no Perfil do Paciente (`src/modules/patients/PatientFinancialTab.tsx`, `PatientProfilePage.tsx`)**:
  - Visão administrativa-financeira isolada por `patientId` com totais contratados, baixados, em aberto e vencidos, lista de orçamentos, títulos/parcelas e histórico de recebimentos.
- **Migração incremental**: Atualização para `schemaVersion` `"2.4.0"` com carga inicial de 3 orçamentos demonstrativos.

## [0.3.3] — Incremento 009-D (Fluxo de Caixa Realizado e Projetado, Transferências e Estornos)
### Adicionado e Aprimorado
- **Fluxo de Caixa Realizado e Projetado (`src/domain/cashFlowRules.ts`, `src/modules/finance/CashFlowTab.tsx`)**:
  - Visão Realizada com saldo inicial, entradas operacionais, saídas operacionais, resultado de caixa do período e saldo final, filtráveis por período, conta, categoria, centro de custo e origem.
  - Visão Projetada derivada exclusivamente das parcelas a receber pendentes, liquidações futuras de cartão e contas a pagar pendentes, separada visualmente do caixa disponível.
- **Transferências entre Contas e Estornos (`clinicService.ts`)**:
  - Transferência entre contas (`createAccountTransfer`) gerando movimentações vinculadas (`transferencia_saida` e `transferencia_entrada`), preservando o saldo consolidado sem inflar receitas/despesas operacionais.
  - Estorno compensatório (`createFinancialReversal`) com justificativa e confirmação obrigatórias, suporte a recebimentos (inclusive cartão pendente), liquidações de cartão e pagamentos, bloqueando estorno duplicado ou excedente e recompondo corretamente o saldo pendente do título/parcela.
- **Migração incremental**: Atualização para `schemaVersion` `"2.3.0"` com transferência demonstrativa inicial entre Caixa Físico e Conta Bancária.

## [0.3.2] — Incremento 009-C (Contas a Pagar, Fornecedores, Pagamentos e Recorrências Finitas)
### Adicionado e Aprimorado
- **Contas a Pagar e Baixas (`src/domain/payablesRules.ts`, `src/modules/finance/PayablesTab.tsx`, `clinicService.ts`)**:
  - Cadastro de contas a pagar com classificação obrigatória em despesa fixa/variável/não classificada, fornecedor opcional, categoria de despesa, centro de custo e competência.
  - Pagamentos parciais ou totais com juros, multa e desconto (`totalOutflowCents = principal + juros + multa - desconto`), debitando a conta financeira selecionada via `FinancialMovement` deduplicada.
- **Despesas Recorrentes Finitas e Fornecedores (`src/data/financialSeedData.ts`)**:
  - Modelos de despesa recorrente exigindo data final ou limite de ocorrências (1–60), com pré-visualização explícita antes da geração e bloqueio de duplicidades por `recurringOccurrenceKey`.
  - Edição de modelo recorrente preserva integralmente títulos passados já gerados ou pagos.
  - Cadastro, edição e inativação de fornecedores demonstrativos.
- **Migração incremental**: Atualização para `schemaVersion` `"2.2.0"` com carga inicial de 4 fornecedores, 2 modelos recorrentes e 4 títulos a pagar (pago, em aberto, parcial e vencido).

## [0.3.1] — Incremento 009-B (Contas a Receber, Parcelamentos, Liquidação de Cartões e Inadimplência)
### Adicionado e Aprimorado
- **Títulos e Parcelamentos (`src/domain/receivablesRules.ts`, `src/modules/finance/ReceivableFormModal.tsx`, `clinicService.ts`)**:
  - Criação de títulos manuais ou vinculados a atendimentos, procedimentos e planos de tratamento mediante confirmação explícita (sem geração ou baixa automática ao concluir ou cancelar atendimento).
  - Parcelamento com entrada opcional e rateio determinístico de centavos inteiros garantindo soma exata ao valor líquido.
  - Status derivados dinamicamente (`aberto`, `parcial`, `recebida`, `vencida`, `cancelada`).
- **Recebimentos, Cartões e Inadimplência (`src/modules/finance/ReceivablesTab.tsx`)**:
  - Suporte a recebimentos parciais e totais. Meios diretos (dinheiro, PIX, transferência, boleto) geram movimentação imediata na conta selecionada.
  - Vendas em cartão (`requiresCardSettlement`) baixam a parcela do paciente e registram `CardSettlementRecord` pendente com cálculo de taxa e líquido esperado, sem creditar saldo bancário disponível até a liquidação explícita (`settleCardSettlement`), evitando desconto duplicado de taxa.
  - Painel de inadimplência com faixas de atraso (`<= 30`, `31–60`, `61–90`, `> 90 dias`) e totalização por paciente.
  - Atalhos explícitos `"Gerar conta a receber"` nos modais de agendamento e plano de tratamento.
- **Migração incremental**: Atualização para `schemaVersion` `"2.1.0"` com massa inicial de títulos, recebimento parcial, vencidos e cartões pendente/liquidado.

## [0.3.0] — Incremento 009-A (Fundação Financeira, Contas, Categorias, Centros de Custo e Meios de Pagamento)
### Adicionado e Aprimorado
- **Modelo Monetário em Centavos Inteiros (`src/types/financial.ts`, `src/domain/financialMath.ts`)**:
  - Padronização estrita de valores monetários em centavos inteiros (`MoneyCents`) e percentuais em pontos-base (`BasisPoints`), com parser/formatador BRL (`pt-BR`), rateio determinístico de parcelas sem perda de centavos e derivação do saldo das contas a partir de `initialBalanceCents + movimentações`.
  - Adição da estrutura `FinancialPricingPrep` ao catálogo de procedimentos para futuro módulo de precificação, sem engine ativa de preços nesta versão.
- **Fundação Financeira Demonstrativa (`src/data/financialSeedData.ts`, `src/domain/financialFoundationRules.ts`, `src/services/clinicService.ts`)**:
  - Carga demonstrativa de 4 contas financeiras (Caixa Físico, Conta Bancária Demo, Conta Digital PIX Demo e Conta Liquidação Cartão Demo), 7 categorias de receita, 16 categorias de despesa (classificadas em custo fixo/variável), 7 centros de custo e 8 meios de pagamento configuráveis.
  - Ajuste manual de saldo exigindo justificativa e registrando `FinancialMovement` rastreável sem impactar resultado operacional.
  - Proteção referencial impedindo exclusão definitiva de categorias e centros de custo vinculados (orientando inativação).
- **Interface Inicial do Módulo Financeiro (`src/modules/finance/FinancePage.tsx`, `FinancialAccountsTab.tsx`, `FinancialSettingsTab.tsx`, `AppRouter.tsx`, `Sidebar.tsx`)**:
  - Ativação do item **Financeiro** na barra lateral (`/financeiro`) com estrutura de 9 abas horizontais e implementação ativa de **Contas financeiras** e **Configurações financeiras**.
  - Migração incremental para `schemaVersion` `"2.0.0"` preservando todos os dados clínicos e agendamentos anteriores.

## [0.2.13] — Incremento 008-D (Prontuário Médico e Pediátrico, SOAP, Sinais Vitais e Histórico de Responsáveis)
### Adicionado e Aprimorado
- **Prontuário Médico e Pediátrico (`src/data/clinicalTemplatesSeed.ts`, `TemplateAnamnesisPanel.tsx`)**:
  - Expansão do modelo `ANAM-MEDICA` (15 campos clínicos estruturados em 3 seções com aviso de responsabilidade profissional) e do modelo `ANAM-PEDIATRIA` (21 campos cobrindo informante, antecedentes gestacionais/perinatais/neonatais, aleitamento/alimentação, imunização, desenvolvimento, alergias, internações, rotina escolar e campos marcados com `optionalByAgeGroup` conforme faixa etária).
  - Gravação de `pediatricInformantSnapshot` nos registros pediátricos preservando o informante declarado e os responsáveis legais vigentes à época do atendimento.
- **Evoluções Clínicas no Modelo SOAP (`src/domain/clinicalRecordRules.ts`, `ClinicalNotesPanel.tsx`, `clinicService.ts`)**:
  - Alternância opcional entre `Evolução livre` e `Modelo SOAP` (Subjetivo, Objetivo, Avaliação e Plano), mantendo rascunho editável, finalização imutável pela interface e retificação vinculada.
- **Sinais Vitais e Antropometria (`src/domain/vitalSignsRules.ts`, `src/modules/clinical-records/VitalSignsPanel.tsx`, `SharedClinicalWorkspace.tsx`)**:
  - Registro estruturado com unidades explícitas (`mmHg`, `bpm`, `irpm`, `°C`, `%`, `kg`, `cm`, `kg/m²`), cálculo exclusivo de IMC (Peso / Altura²), validação matemática (rejeitando negativos e sistólica ≤ diastólica) e confirmação explícita para valores incomuns sem alterar os números digitados e sem gerar diagnósticos ou alertas clínicos automatizados.
- **Idade Pediátrica e Histórico de Responsáveis (`src/lib/date.ts`, `clinicService.ts`, `PatientProfilePage.tsx`, `seedData.ts`)**:
  - Cálculo dinâmico de idade em dias (`< 1 mês`), meses e dias (`< 1 ano`), anos e meses (`< 12 anos`) e anos (`>= 12 anos`).
  - Preservação automática de snapshots em `Patient.guardianHistory` ao atualizar responsáveis do paciente, com exibição dedicada na aba `Responsáveis e contatos`.
- **Migração incremental**: Atualização do armazenamento local para `schemaVersion` `"1.9.0"`, inicializando `vitalSignsRecords` e atualizando modelos padrão não modificados (`version === 1`) sem alterar modelos customizados ou registros históricos.

## [0.2.12] — Incremento 008-C (Odontograma Interativo em Notação FDI)
### Adicionado e Aprimorado
- **Odontograma Interativo (`src/domain/odontogramRules.ts`, `src/modules/clinical-records/InteractiveOdontogram.tsx`, `SharedClinicalWorkspace.tsx`)**:
  - Arcadas em notação FDI com separação explícita entre **Lado Direito do Paciente (Q1/Q4/Q5/Q8)** e **Lado Esquerdo do Paciente (Q2/Q3/Q6/Q7)**, alternância manual entre dentição `Permanente`, `Decídua` e `Mista` sem inferência automática por idade e sem perda de registros.
  - Suporte a seleção de elemento único ou múltiplos elementos e seleção granular de faces (`M`, `D`, `V`, `L/P`, `O/I` e `Todo o elemento`), acumulando múltiplos achados e procedimentos simultâneos no mesmo dente.
  - Cobertura de 14 categorias de achados/procedimentos com legenda acessível por código textual + cor (`OK`, `CAR`, `REST`, `FRAT`, `AUS`, `IMP`, `COR`, `PROT`, `ENDO`, `LES`, `MOB`, `PLAN`, `REAL`, `OUT`).
  - Fluxo de rascunho, finalização imutável pela interface e retificação vinculada sem sobrescrever registros finalizados.
- **Integração com Planos de Tratamento (`src/services/clinicService.ts`)**:
  - Ação `Planejar no plano` criando ou anexando etapas com status `planejada` vinculadas ao catálogo de procedimentos e criando registro `procedimento_planejado` no odontograma, sem conclusão automática.
- **Migração incremental**: Atualização do armazenamento local para `schemaVersion` `"1.8.0"`, inicializando `odontogramRecords` com preservação integral dos dados anteriores.

## [0.2.11] — Incremento 008-B (Prontuário Odontológico, Cirurgia Bucomaxilofacial e Implantodontia)
### Adicionado e Aprimorado
- **Anamnese Odontológica Completa (`src/data/clinicalTemplatesSeed.ts`)**:
  - Expansão do modelo `ANAM-ODONTO` em 3 seções (`História Médica`, `História Odontológica` e `Avaliação Clínica`) com 31 campos estruturados, mantendo registro exclusivo do profissional para hipóteses diagnósticas, diagnósticos e conduta.
- **Cirurgia Bucomaxilofacial (`ANAM-BMF`)**:
  - Estruturação completa em 3 seções (história atual, antecedentes cirúrgicos, avaliação facial/assimetrias, abertura bucal, avaliação funcional, neurossensorial, intraoral, exames complementares, descrição dos achados de imagem, hipóteses, planejamento cirúrgico, conduta e orientações) com aviso explícito de responsabilidade profissional e ausência de interpretação automática de imagens.
- **Implantodontia e Preparo Estrutural (`ANAM-IMPLANT`, `TemplateAnamnesisPanel.tsx`, `src/types/models.ts`)**:
  - Estruturação completa dos campos de região de interesse, dentes ausentes (FDI), histórico de perda dentária, condições locais, tecidos moles, avaliação óssea, exames de imagem, planejamento protético/implantes e necessidade de procedimentos complementares.
  - Adição de campos estruturais preparatórios (`implantTraceabilityPrep`) para futura rastreabilidade de sistema/componentes/lote sem implementar módulo de estoque cirúrgico.
- **Migração incremental**: Atualização do armazenamento local para `schemaVersion` `"1.7.0"`, enriquecendo modelos padrão não modificados (`version === 1`) sem alterar modelos customizados ou registros históricos.

## [0.2.10] — Incremento 008-A (Arquitetura Compartilhada do Prontuário, Modelos Versionados e Alertas Clínicos)
### Adicionado e Aprimorado
- **Arquitetura compartilhada do Prontuário (`src/modules/clinical-records/SharedClinicalWorkspace.tsx`, `ClinicalRecordsPage.tsx`, `PatientProfilePage.tsx`)**:
  - Workspace clínico unificado com 12 áreas (`Resumo clínico`, `Anamnese`, `Consultas e atendimentos`, `Exame clínico`, `Evoluções`, `Condições clínicas`, `Medicamentos em uso`, `Alergias`, `Planos de tratamento`, `Documentos`, `Anexos` e `Histórico clínico`), integrado ao módulo Prontuários e à aba `Prontuário completo` do perfil do paciente.
  - Suporte demonstrativo para documentos textuais locais e metadados referenciais de anexos sem envio externo, assinatura digital ou interpretação automatizada.
- **Modelos de Anamnese e Fichas Clínicas Versionados (`src/domain/clinicalTemplateRules.ts`, `src/data/clinicalTemplatesSeed.ts`, `src/modules/settings/ClinicalTemplatesSection.tsx`, `TemplateAnamnesisPanel.tsx`)**:
  - Carga inicial de 6 modelos especializados (`Anamnese Geral`, `Anamnese Odontológica`, `Anamnese de Cirurgia Bucomaxilofacial`, `Anamnese de Implantodontia`, `Anamnese Médica` e `Anamnese Pediátrica`) com 9 tipos de campo (`short_text`, `long_text`, `number`, `date`, `single_select`, `multi_select`, `yes_no`, `yes_no_unknown`, `observations`).
  - Edição e criação em **Configurações** incrementando automaticamente `version`, bloqueio de exclusão de modelos vinculados a fichas salvas (orientando inativação), e gravação de snapshots nos registros (`ClinicalFormRecord`) impedindo alterações retroativas e preservando registros finalizados com retificação vinculada.
- **Alertas Clínicos em 4 Estados (`src/modules/clinical-records/ClinicalAlertsPanel.tsx`)**:
  - Exibição e atualização explícita de 6 categorias (`Alergias`, `Medicamentos em uso`, `Condições sistêmicas`, `Uso de anticoagulantes`, `Necessidades especiais`, `Outras observações`) diferenciando `Condição presente`, `Condição negada`, `Informação desconhecida` e `Informação ainda não preenchida` sem inferência automatizada.
- **Migração incremental**: Atualização do armazenamento local para `schemaVersion` `"1.6.0"` preservando registros existentes.

## [0.2.9] — Incremento 007-E (Planos de Tratamento, Backup Demonstrativo JSON e Documentação Final)
### Adicionado e Aprimorado
- **Módulo de Planos de Tratamento (`src/domain/treatmentPlanRules.ts`, `src/modules/treatment-plans/`, `PatientProfilePage.tsx`)**:
  - Gestão completa de planos terapêuticos/administrativos (`/planos-tratamento` ativado na barra lateral e integrado à aba `Planos de tratamento` no perfil individual do paciente) com filtros por paciente, situação e profissional responsável.
  - Etapas sequenciais vinculáveis ao catálogo de procedimentos (com snapshot histórico), reordenação via setas (`reorderTreatmentStages`), proteção contra remoção ou regressão de etapas já marcadas como `realizada`, cálculo de progresso administrativo excluindo etapas canceladas (sem alegar prognóstico clínico) e aviso administrativo explícito ao registrar status `aceito`.
  - Integração bidirecional com a Agenda (`AppointmentFormModal`, `AppointmentDetailModal`, `clinicService`): ação `"Agendar etapa"` avança etapa `planejada` para `agendada`, e o cancelamento do agendamento vinculado reverte a etapa `agendada` para `planejada` sem jamais concluir etapas automaticamente.
  - Proteção referencial ampliada em `isProcedureReferenced` para impedir exclusão de procedimentos vinculados a etapas de planos de tratamento.
- **Backup demonstrativo JSON em Configurações (`src/services/clinicService.ts`, `src/modules/settings/SettingsPage.tsx`)**:
  - Exportação de arquivo JSON padronizado (`healthtech-demo-backup-YYYY-MM-DD.json`) e importação com validação prévia (`validateDemoBackupPayload`), pré-visualização de resumo e confirmação explícita, preservando cópia de segurança dos dados anteriores em `MIGRATION_BACKUP_STORAGE_KEY`.
- **Migração incremental e documentação (`src/lib/storage.ts`, `localStorageRepository.ts`, `seedData.ts`, `docs/`)**:
  - Migração incremental para `schemaVersion` `1.5.0` e atualização completa da documentação (`README.md`, `CHANGELOG.md`, `docs/ARCHITECTURE.md`, `docs/ROADMAP.md`, `docs/ACCEPTANCE_TESTS.md`).

## [0.2.8] — Incremento 007-D (Gestão Avançada de Pacientes)
### Adicionado e Aprimorado
- **Modelo estendido e retrocompatível de paciente (`src/types/models.ts`, `src/domain/patientValidation.ts`)**:
  - Inclusão de nome social, documento adicional fictício, telefone secundário, contato de emergência, preferência de contato, origem/indicação, profissional de referência, convênio informativo e lista estruturada `contactsGuardians` com separação explícita entre **Responsável legal**, **Responsável financeiro** e **Contato principal**.
  - Lembrete informativo para pacientes menores de 18 anos sem equiparar responsabilidade financeira à tutela legal ou idade à capacidade jurídica.
- **Alerta não bloqueante de possível duplicidade e busca ampliada (`PatientsPage.tsx`, `PatientFormModal.tsx`)**:
  - Detecção de possíveis duplicidades por CPF fictício, telefone ou nome completo + data de nascimento sem impedir salvamento e sem fusão automática.
  - Pesquisa unificada por nome completo, nome social, código interno, telefones, CPF fictício e nome/telefone dos responsáveis vinculados.
- **Reativação assistida no agendamento e perfil enriquecido (`AppointmentFormModal.tsx`, `PatientProfilePage.tsx`)**:
  - Bloqueio de novo agendamento para paciente inativo com atalho `"Reativar paciente e prosseguir"`, preservando todo o histórico clínico.
  - Perfil individual ampliado com abas `Resumo`, `Cadastro`, `Responsáveis e contatos`, `Anamnese`, `Evoluções clínicas`, `Agendamentos` e `Planos de tratamento`, além de resumo com próximo/último atendimento, profissional de referência e alertas diretos da anamnese (sem inferência por IA).
  - Migração incremental de esquema local para `1.4.0`.

## [0.2.7] — Incremento 007-C (Catálogo de Procedimentos)
### Adicionado e Aprimorado
- **Catálogo de procedimentos personalizável (`src/domain/procedureRules.ts`, `src/modules/settings/ProcedureCatalogSection.tsx`)**:
  - Gestão completa em **Configurações** com busca por nome/código/categoria/especialidade, filtros por classificação (`consulta`, `procedimento`, `cirurgia`) e situação (`ativo`/`inativo`), duração padrão sugerida editável (`5` a `480` min) e preparação estrutural para futura tabela de preços/convênios sem implementar cobrança ou faturamento.
  - Proteção referencial: procedimentos vinculados a agendamentos não podem ser excluídos definitivamente (orientando inativação para preservar histórico).
- **Integração com a Agenda e snapshots históricos (`AppointmentFormModal.tsx`, `AppointmentDetailModal.tsx`, `src/services/clinicService.ts`)**:
  - Seleção opcional de procedimento no agendamento preenchendo automaticamente a duração sugerida (mantendo o horário final manualmente editável e preservando o tipo de atendimento selecionado).
  - Gravação de snapshot histórico (`procedureNameSnapshot`, `plannedDurationMinutesSnapshot`) no agendamento para que edições ou inativações posteriores no catálogo nunca alterem registros históricos.
- **Carga inicial e migração (`src/data/seedData.ts`, `src/repositories/localStorageRepository.ts`)**:
  - Migração incremental para `schemaVersion` `1.3.0` com carga inicial de 14 procedimentos editáveis (odontológicos e pediátricos) exclusivamente quando o campo `procedures` ainda não existia na base migrada.

## [0.2.6] — Incremento 007-B (Bloqueios e Aprimoramentos da Agenda)
### Adicionado e Aprimorado
- **Bloqueios de agenda (`src/domain/scheduleBlockRules.ts`, `src/modules/appointments/ScheduleBlockModal.tsx`)**:
  - Suporte a 10 tipos de bloqueio (reunião interna, manutenção, treinamento, evento, feriado, licença/afastamento, férias, congresso, almoço/pausa estendida, outro), escopo da clínica inteira ou individual por profissional, dia inteiro ou horário parcial, data única, intervalo de datas ou recorrência semanal configurável.
  - Separação estrita entre modalidade `restritivo` (bloqueia criação, edição e drag-and-drop sem possibilidade de contorno por encaixe ou fora de expediente) e modalidade `flexivel` (exige confirmação e justificativa explícita via `FlexibleBlockConfirmModal`, registrada em `Appointment.flexibleBlockException`).
  - Alerta prévio com contagem e listagem de atendimentos ativos afetados ao criar/editar bloqueio, sem cancelar ou mover automaticamente os registros existentes.
- **Aprimoramentos visuais da agenda (`DailyCalendarView.tsx`, `WeeklyCalendar.tsx`, `MonthlyCalendar.tsx`, `AppointmentsPage.tsx`)**:
  - Exibição dos bloqueios nos modos diário, semanal, mensal e em lista.
  - Linha indicadora do horário atual (`Agora · HH:mm`) nas visualizações diária e semanal do dia corrente, com rolagem inicial posicionada próximo ao início do expediente (`07:45`) sem impedir rolagem para horários anteriores.
  - Filtros combináveis por profissional, situação e tipo de atendimento, além de contador dinâmico de atendimentos ativos no período exibido.
- **Lista de espera básica (`src/domain/waitlistRules.ts`, `src/modules/appointments/WaitlistPanel.tsx`, `src/modules/appointments/WaitlistFormModal.tsx`)**:
  - Cadastro, edição, filtros por situação e prioridade administrativa (com aviso explícito de que não constitui triagem clínica automatizada) e exclusão.
  - Ação direta `"Agendar"` que abre `AppointmentFormModal` pré-preenchido e atualiza atomicamente o registro da lista de espera para `agendado` com vínculo bidirecional (`linkedAppointmentId` / `waitlistEntryId`) sem duplicar agendamentos.
- **Migração de esquema local (`src/lib/storage.ts`, `src/repositories/localStorageRepository.ts`)**:
  - Migração incremental para `schemaVersion` `1.2.0` preservando dados prévios com cópia de segurança em `MIGRATION_BACKUP_STORAGE_KEY`.

## [0.2.5] — Incremento 007-A (Disponibilidade Profissional)
### Adicionado e Aprimorado
- **Configuração de disponibilidade semanal por profissional (`src/domain/availabilityRules.ts`, `src/modules/settings/ProfessionalAvailabilitySection.tsx`, `src/modules/settings/SettingsPage.tsx`)**:
  - Grade individual de 7 dias com múltiplos períodos por dia (suportando intervalo de almoço/alinhamento), cópia de horários para outros dias da semana, limpeza para estado não configurado (`Horários não configurados`) e união automática de períodos consecutivos (`mergeConsecutivePeriods`).
  - Validação de períodos sobrepostos e término anterior/igual ao início, mantendo separação explícita entre profissional sem configuração (livre de restrição de expediente) e profissional com dia fechado.
  - Alerta informativo sobre atendimentos futuros afetados antes de salvar alterações de grade sem cancelar ou mover registros automaticamente.
- **Visualização e autorização independente de atendimentos fora do expediente (`src/modules/appointments/DailyCalendarView.tsx`, `src/modules/appointments/WeeklyCalendar.tsx`, `src/modules/appointments/OutOfScheduleConfirmModal.tsx`)**:
  - Sombreamento visual discreto de faixas indisponíveis no calendário diário e no calendário semanal exclusivamente quando um profissional específico está selecionado (evitando falso conceito de disponibilidade coletiva ao filtrar "Todos os profissionais").
  - Fluxo de confirmação independente para atendimentos fora do expediente (`OutOfScheduleConfirmModal`) em criação, edição e reagendamento por drag and drop, com registro em `Appointment.outOfSchedule` sem interferir com a confirmação de encaixe (`OverbookingConfirmModal`).
- **Migração de esquema local (`src/lib/storage.ts`, `src/repositories/localStorageRepository.ts`)**:
  - Migração incremental de `schemaVersion` `1.0.0` para `1.1.0` com cópia de segurança prévia em `MIGRATION_BACKUP_STORAGE_KEY`.

## [0.2.4] — Incremento 006 (Drag and Drop na Agenda Diária e Semanal)
### Adicionado e Aprimorado
- **Reagendamento visual por arrastar e soltar com Pointer Events nativos (`src/domain/appointmentDragDrop.ts`, `src/hooks/useAppointmentDragDrop.ts`, `src/modules/appointments/DragDropPreview.tsx`)**:
  - Movimentação na agenda **Diária** (troca de horário e entre colunas de profissionais da mesma organização/clínica) e na agenda **Semanal** (troca de horário e entre dias da semana), sem adicionar dependências externas.
  - Limiar de 6 px para diferenciar clique convencional de arraste (preservando abertura de `AppointmentDetailModal` no clique), intervalos de encaixe de 15 minutos exclusivamente durante o arraste, preservação exata da duração original, cancelamento via tecla `Escape` ou soltura fora de área válida, e auto-rolagem nas bordas.
  - Restrição por situação: apenas atendimentos `agendado` e `confirmado` podem ser arrastados; atendimentos `em_atendimento`, `concluido`, `cancelado` e `nao_compareceu` permanecem bloqueados para arraste mantendo consulta e edição administrativa.
- **Confirmação, conflitos, alteração de profissional e histórico (`src/modules/appointments/RescheduleConfirmModal.tsx`, `src/services/clinicService.ts`, `src/modules/appointments/AppointmentDetailModal.tsx`)**:
  - Janela de confirmação exibindo paciente, data/horários anteriores e novos, alteração de profissional (com confirmação explícita), motivo opcional do reagendamento e integração direta com o fluxo existente de `OverbookingConfirmModal` sem reutilizar autorizações anteriores para novos conflitos.
  - Persistência atômica via `clinicService.rescheduleAppointmentViaDragDrop` preservando ID original, paciente, tipo, situação, observações e registros clínicos vinculados, registrando `rescheduleHistory` retrocompatível (exibido de forma compacta nos detalhes com aviso de histórico demonstrativo local).

## [0.2.3] — Incremento 005 (Calendário Mensal)
### Adicionado e Aprimorado
- **Calendário mensal (`src/modules/appointments/MonthlyCalendar.tsx`)**:
  - Grade de 7 colunas (segunda-feira a domingo) com quantidade dinâmica de semanas (4, 5 ou 6) conforme o mês, incluindo anos bissextos e transições dezembro/janeiro (`getMonthGridDates`, `addMonthsToIsoDate`, `getDaysInMonth` e `formatMonthYearPtBr` em `src/lib/date.ts`).
  - Identificação discreta dos dias de meses adjacentes, destaque do dia atual (`Hoje`) no fuso horário configurado e destaque da data selecionada.
  - Indicadores diários calculados dinamicamente em `computeMonthlyDayMetrics` (`src/domain/appointmentCalendarLayout.ts`) a partir dos atendimentos filtrados: total de atendimentos não cancelados, cirurgias e encaixes autorizados (subconjuntos exibidos com ícones e rótulos textuais sem duplicação no total e atualizados imediatamente ao alterar ou cancelar registros).
  - Interações integradas: clique no dia abre a visualização `Diária` naquela data; botão discreto de ação rápida cria novo agendamento pré-preenchido com a data e o profissional filtrado (quando específico), reutilizando `AppointmentFormModal`, detecção de conflitos e autorização de encaixes.
  - Atributos `data-calendar-date` nas células mensais e colunas semanais para preparar futuros incrementos de arrastar e soltar sem instalar bibliotecas extras nem alterar regras centralizadas.
- **Alternância completa de visualizações (`src/modules/appointments/AppointmentsPage.tsx`)**:
  - Seletor unificado entre `Diária`, `Semanal`, `Mensal` e `Lista` preservando data selecionada e filtro por profissional.

## [0.2.2] — Incremento 004 (Calendário Semanal)
### Adicionado e Aprimorado
- **Calendário semanal vertical (`src/modules/appointments/WeeklyCalendar.tsx`)**:
  - Grade de 7 colunas (segunda-feira a domingo) com dia abreviado, data, contador de horários, destaque discreto do dia atual (`Hoje`) e eixo horário fixo à esquerda (`sticky`) com linhas de referência a cada 30 minutos e expansão automática fora da janela padrão `07:00–20:00`.
  - Reutilização das funções compartilhadas de faixa horária (`computeCalendarTimeRange`) e layout proporcional lado a lado (`computeDailyOverlapLayout`) em `src/domain/appointmentCalendarLayout.ts` para blocos simultâneos (2, 3+ atendimentos, inclusive entre profissionais distintos), mantendo cores por situação, borda âmbar e rótulo `"Encaixe"`.
  - Identificação textual discreta do profissional nos blocos e legenda clara sem depender apenas de cor.
  - Interações completas: clique em bloco abre `AppointmentDetailModal`; clique em espaço livre de 30 minutos abre `AppointmentFormModal` pré-preenchido com data, horário inicial, término (+30 min) e profissional filtrado (quando selecionado); clique no cabeçalho do dia abre o `Calendário diário` daquela data.
  - Scroll horizontal responsivo preservando a legibilidade do eixo horário em telas menores.
- **Seletor unificado na Agenda (`src/modules/appointments/AppointmentsPage.tsx`)**:
  - Alternância entre `Calendário diário`, `Calendário semanal` e `Lista` (com escopo `Dia` / `Semana` preservado), mantendo data selecionada, filtro de profissional, navegação `±1` dia / `±7` dias e retorno via `Hoje`.

## [0.2.1] — Incremento Complementar 003-A (Agenda Visual Diária e Encaixes)
### Adicionado e Aprimorado
- **Agenda visual diária com sobreposição proporcional (`src/modules/appointments/DailyCalendarView.tsx`, `src/domain/appointmentCalendarLayout.ts`)**:
  - Grade horária diária com posicionamento vertical por horário, altura proporcional à duração e algoritmo de distribuição proporcional lado a lado para 2, 3 ou mais atendimentos simultâneos do mesmo profissional sem ocultar nenhum registro.
  - Identificação visual discreta de encaixes com borda âmbar e rótulo `"Encaixe"`, preservando as cores por situação do atendimento, tanto no calendário diário quanto na visualização em lista e no perfil do paciente.
- **Confirmação explícita e motivo do encaixe (`src/modules/appointments/OverbookingConfirmModal.tsx`, `src/domain/appointmentRules.ts`, `src/services/clinicService.ts`)**:
  - Detecção de todos os atendimentos conflitantes do profissional e alerta específico quando o mesmo paciente possui atendimento simultâneo (exigindo justificativa adicional).
  - Seleção obrigatória de motivo (`Urgência ou emergência`, `Encaixe autorizado`, `Atendimento rápido`, `Outro motivo` com justificativa textual) e registro retrocompatível em `Appointment.overbooking` com responsável demonstrativo, data/hora e IDs conflitantes.
  - Reavaliação automática e revalidação no salvamento definitivo sempre que horário, data, paciente ou profissional forem alterados.
  - Documentado que a autorização demonstrativa não representa controle seguro de permissões nem auditoria de produção.

## [0.1.1] — Correção Funcional HT-BUG-001
### Corrigido e Aprimorado
- **Validação de conflitos de horários na agenda (`src/domain/appointmentRules.ts`, `src/lib/date.ts`)**:
  - Função reutilizável `findAppointmentConflict` e comparação temporal completa de instantes (`novoInicio < fimExistente AND novoFim > inicioExistente`) no fuso horário configurado da clínica (`toZonedInstantMs`), validando mesma organização (`organizationId`), mesmo profissional (`professionalId`) e agendamentos não cancelados.
  - Validação estrita de horário `HH:mm` em 24h e bloqueio explícito quando horário final é igual ou anterior ao inicial.
  - Exibição clara da mensagem padrão de conflito na interface (`AppointmentFormModal`), acompanhada dos detalhes do atendimento conflitante (horário, paciente demonstrativo, tipo de atendimento e profissional), preservando os dados digitados no formulário sem sobrescrever ou alterar automaticamente o horário.
  - Integração centralizada no `clinicService` para fluxos de criação, edição e reativação de agendamentos cancelados (tanto pela Agenda quanto pelo Perfil do paciente).

## [0.1.0] — Versão Inicial Demonstrativa
### Adicionado
- Estrutura modular em camadas (`types`, `domain`, `repositories`, `services`, `hooks`, `modules`).
- Persistência local em `LocalStorage` versionada (`schemaVersion: "1.0.0"`) com carga inicial automática apenas quando vazia.
- Dados sintéticos iniciais: 1 organização, 1 clínica, 2 profissionais fictícios (Cirurgião-Dentista e Médica Pediatra), 20 pacientes fictícios (adultos e pediátricos), agendamentos diários/semanais, anamneses e evoluções clínicas.
- Sessão demonstrativa simulada (`DemoSession`) com seleção de profissional e aviso permanente de ambiente demonstrativo.
- Layout compartilhado com barra lateral recolhível (15 itens, sendo 5 operacionais e 10 indicados como planejados) e barra superior responsiva.
- Dashboard com KPIs calculados dinamicamente, lista cronológica de hoje e gráfico semanal.
- Módulo de Pacientes com pesquisa, filtro, ordenação, validação, idade dinâmica, inativação confirmada e Perfil Individual em 5 abas.
- Módulo de Agenda com visualização diária/semanal, filtro por profissional, validação de horários e detecção de conflitos.
- Módulo de Prontuário Básico com anamnese tri-estado (Desconhecido, Nega, Informado) e evoluções clínicas (rascunho, finalização imutável pela UI e retificação vinculada).
- Configurações da clínica, profissionais, fuso horário (`America/Maceio`), `pt-BR`/`BRL` e restauração confirmada dos dados demonstrativos.
