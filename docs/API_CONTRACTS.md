# Contratos da API REST v1 — HealthTech V0.9.7

Base URL local padrão: `http://127.0.0.1:3001/api/v1`

> **Autenticação, CSRF e Multi-Tenancy (Pacote 016)**:
> - Sessões autenticadas utilizam cookie `HttpOnly` `ht_session` (`SameSite=Lax`, `Secure` em `production`) enviado com `credentials: 'include'`.
> - Toda requisição de mutação (`POST`, `PATCH`, `PUT`, `DELETE`) em sessão autenticada exige o cabeçalho `X-CSRF-Token` (mantido exclusivamente em memória no cliente, jamais em `LocalStorage` ou URLs).
> - O `organizationId` é derivado **exclusivamente da sessão autenticada no servidor**. O modo de bypass dev/test (`ENABLE_LOCAL_DEV_DATA_API=true` + `SERVER_DEV_TENANT_ORG_ID`) é estritamente bloqueado em `production`.
> - Todas as rotas de dados aplicam **RBAC deny-by-default** (`requirePermission`).

---

## 1. Envelope Padronizado de Respostas e Erros

### Sucesso
```json
{
  "ok": true,
  "data": {},
  "meta": {
    "requestId": "uuid",
    "timestamp": "2026-12-02T10:00:00.000Z",
    "apiVersion": "v1",
    "persistenceMode": "backend_dev"
  }
}
```

### Erro
```json
{
  "ok": false,
  "error": {
    "code": "VERSION_CONFLICT",
    "message": "Mensagem segura ao cliente sem stack trace ou SQL.",
    "fieldErrors": {},
    "retryable": true
  },
  "meta": { "requestId": "uuid", "timestamp": "...", "apiVersion": "v1", "persistenceMode": "backend_dev" }
}
```

| HTTP | Código | Semântica |
|---|---|---|
| `200` / `201` | — | Operação concluída / recurso criado |
| `400` | `VALIDATION_ERROR` / `UNEXPECTED_FIELDS` | JSON inválido, UUID malformado ou campos extras não permitidos |
| `401` | `UNAUTHORIZED` / `INVALID_CREDENTIALS` | Sessão ausente/expirada/revogada ou credenciais inválidas (mensagem genérica) |
| `403` | `FORBIDDEN` / `CSRF_INVALID` | Permissão RBAC insuficiente, escalonamento bloqueado, CSRF inválido ou spoofing de tenant |
| `404` | `NOT_FOUND` | Registro inexistente ou pertencente a outra organização (não vaza existência) |
| `409` | `CONFLICT` / `VERSION_CONFLICT` / `DUPLICATE_OPERATION` | Conflito de agenda, registro finalizado imutável, saldo insuficiente, `rowVersion` desatualizada ou proteção do último `org_admin` |
| `422` | `VALIDATION_ERROR` / `INTEGRITY_ERROR` | Regra de domínio violada ou referência inválida/cross-tenant |
| `429` | `RATE_LIMITED` | Limite de tentativas excedido em login/recuperação |
| `503` | `DATA_API_DISABLED_WITHOUT_AUTH` / `SERVICE_UNAVAILABLE` | API de dados desabilitada sem sessão/dev flag ou banco indisponível |

---

## 2. Endpoints de Autenticação, Sessões, RBAC e Segurança (`Pacote 016`)

| Método | Rota | Regras / Proteções | Status |
|---|---|---|---|
| `POST` | `/api/v1/auth/login` | `scrypt` + `timingSafeEqual`, rate limiting, resposta genérica, emite cookie `HttpOnly` `ht_session` + `csrfToken` em memória | Implementado |
| `POST` | `/api/v1/auth/logout` | Exige CSRF; revoga sessão atual e limpa cookie | Implementado |
| `GET` | `/api/v1/auth/me` | Sem efeitos colaterais por padrão; `?refreshCsrf=1` reidrata `csrfToken` em recarregamento | Implementado |
| `GET` | `/api/v1/auth/sessions` | Lista sessões ativas/históricas do usuário (zero tokens expostos) | Implementado |
| `POST` | `/api/v1/auth/sessions/:sessionId/revoke` | Exige CSRF; revoga sessão específica do usuário | Implementado |
| `POST` | `/api/v1/auth/sessions/revoke-others` | Exige CSRF; revoga todas as demais sessões do usuário | Implementado |
| `POST` | `/api/v1/auth/switch-organization` | Exige CSRF; valida vínculo ativo e rotaciona sessão/CSRF | Implementado |
| `POST` | `/api/v1/auth/password-reset/request` | Resposta sempre genérica (anti-enumeração), token de uso único com TTL, adaptador sem e-mail externo | Implementado |
| `POST` | `/api/v1/auth/password-reset/confirm` | Valida token único, aplica novo hash `scrypt` e revoga sessões anteriores | Implementado |
| `POST` | `/api/v1/auth/change-password` | Exige senha atual + CSRF; rotaciona/revoga demais sessões | Implementado |
| `GET` | `/api/v1/auth/mfa/status` | Retorna estado estrutural MFA TOTP (sem códigos fixos falsos) | Implementado |
| `GET` / `POST` | `/api/v1/roles/custom` | Exige `security.roles.manage` + CSRF; bloqueia escalonamento de privilégios | Implementado |
| `PATCH` | `/api/v1/memberships/:id/role` | Exige `security.memberships.manage` + CSRF; bloqueia remoção do último `org_admin` | Implementado |
| `GET` | `/api/v1/security/events` | Exige `audit.read`; consulta trilha append-only sem segredos ou corpo clínico | Implementado |

---

## 3. Endpoints de Negócio REST v1 (Todos Protegidos por `requirePermission`)

| Método | Rota | Paginação / Idempotência / Concorrência | Status |
|---|---|---|---|
| `GET` | `/api/v1/health` | Público técnico (zero dados clínicos/PII) | Implementado |
| `GET` | `/api/v1/ready` | Sonda de prontidão do PostgreSQL | Implementado |
| `GET` | `/api/v1/organizations/current` | `org.read`; tenant derivado da sessão | Implementado |
| `GET` | `/api/v1/clinics` | `clinic.read`; filtrado por tenant | Implementado |
| `GET` | `/api/v1/professionals` | `clinic.read`; filtrado por tenant | Implementado |
| `GET` | `/api/v1/patients` | `patients.read`; paginado (`page`, `pageSize <= 100`, `search`, `status`, `sortBy`, `sortOrder`, `totalItems`) | Implementado |
| `GET` | `/api/v1/patients/:id` | `patients.read`; UUID validado; retorna `404` para outros tenants | Implementado |
| `POST` | `/api/v1/patients` | `patients.write`; rejeita campos inesperados; gera `internalCode` sob lock | Implementado |
| `PATCH` | `/api/v1/patients/:id` | `patients.write` / `patients.status.manage`; exige `expectedRowVersion` (`409`) | Implementado |
| `GET` / `PUT` | `/api/v1/availabilities` | `availability.read` / `availability.write`; upsert por `(org, clinic, professional, weekday)` | Implementado |
| `GET` | `/api/v1/appointments` | `appointments.read`; paginado + `professionalId`, `patientId`, `dateFrom`, `dateTo`, `status` | Implementado |
| `POST` / `PATCH` | `/api/v1/appointments` | `appointments.write` (+ `appointments.overbooking` se encaixe); conflito + `expectedRowVersion` | Implementado |
| `GET` / `PATCH` | `/api/v1/clinical-records/notes/:id` | `clinical.read` (com auditoria de leitura) / `clinical.write`; bloqueia nota `finalizado` (`409`) | Implementado |
| `POST` | `/api/v1/clinical-records/notes/:id/amendments` | `clinical.amend`; retificação append-only preservando original | Implementado |
| `POST` | `/api/v1/finance/budgets/:id/convert` | `finance.write`; transacional; bloqueia conversão duplicada (`409`) | Implementado |
| `POST` | `/api/v1/finance/receipts` | `finance.write`; transacional + `Idempotency-Key` obrigatória | Implementado |
| `POST` | `/api/v1/finance/transfers` | `finance.write`; transacional com débito+crédito atômicos | Implementado |
| `GET` | `/api/v1/finance/accounts` e `/movements` | `finance.read`; extrato paginado do ledger | Implementado |
| `POST` | `/api/v1/inventory/consume` | `inventory.write`; transacional com `FOR UPDATE` e bloqueio de saldo negativo | Implementado |
| `PATCH` / `GET` | `/api/v1/pricing/materials/:id/cost` e `/snapshots` | `pricing.write` / `pricing.read`; preserva snapshots históricos | Implementado |
| `POST` | `/api/v1/imports/demo-backup/dry-run` | `org.manage`; simulação sem persistência + relatório de inconsistências | Implementado |
| `GET` | `/api/v1/audit-events` | `audit.read`; consulta trilha de auditoria do tenant | Implementado |

---

## 4. Matriz de Integração Frontend ↔ API REST v1 (V0.9.7)

| Domínio / Tela | Modo `demo_local` | Modo `backend_dev` | Observação |
|---|---|---|---|
| **Login, Sessões, Troca de Org, Central de Segurança** (`/seguranca`, `TopBar`) | Simulação rotulada | **Integrado à API v1** | Cookie `HttpOnly` + `X-CSRF-Token` em memória + 9 papéis × 28 permissões. |
| **Organização / Clínicas / Profissionais** (`TopBar`, `SettingsPage`) | `LocalStorage` | **Leitura via API v1** | Edição de Clínica/Profissional via API ainda pendente (bloqueada sem fallback). |
| **Pacientes** (`PatientsPage`, `PatientFormModal`, `PatientProfilePage`) | `LocalStorage` | **Integrado à API v1** | Paginação explícita (`ClinicBackendSnapshotMeta`), busca sob demanda além de 100 pacientes e `rowVersion`. |
| **Disponibilidade Profissional** (`ProfessionalAvailabilitySection`) | `LocalStorage` | **Integrado à API v1** | Leitura, salvamento e limpeza via `GET`/`PUT /api/v1/availabilities`. |
| **Agenda** (`AppointmentsPage`, `AppointmentFormModal`) | `LocalStorage` | **Integrado à API v1** | Consulta por intervalo de datas (`HT-TEC-007`), busca de paciente sob demanda, edição e drag-and-drop com `rowVersion`. |
| **Dashboard e Relatórios/Analytics** (`DashboardPage`, `AnalyticsPage`) | `LocalStorage` | **Estado explícito de indisponibilidade (`HT-TEC-009`)** | Sem zeros artificiais nem leitura silenciosa de `LocalStorage`. |
| **Prontuário, Planos, Financeiro, Precificação, Cirurgias, Estoque, CRM** | `LocalStorage` | **Isolados via `ModuleBackendUnavailableBanner` (`HT-TEC-008`)** | Impede gravação local inconsistente com registros remotos. |

