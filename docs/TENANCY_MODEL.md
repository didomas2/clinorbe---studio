# Modelo Multi-Tenant — HealthTech V0.10.9

> **STATUS NA V0.10.9:**
> - **Modo `demo_local` (Preview AI Studio)**: o isolamento entre organizações continua sendo **simulação lógica em `LocalStorage`** (`schemaVersion: 2.13.0`) com seletor de organizações demonstrativas — **não oferece segurança de produção**.
> - **Modo Backend (`backend_dev` / `production`)**: o `organizationId` efetivo é derivado **exclusivamente da sessão autenticada no servidor** (`server/src/middleware/tenantContext.ts`), com bypass dev/test bloqueado em `production`, retorno `404` para IDs de outro tenant e políticas `ENABLE + FORCE ROW LEVEL SECURITY` nas migrations `001..011` *(execução real contra PostgreSQL 16+ ainda pendente — ver `docs/PROGRAMMER_HANDOFF.md`)*.

---

## 1. Separação entre Organização Proprietária (`organizationId`), Unidade (`clinicId`) e Local de Atendimento (`serviceLocationId`)

O domínio da HealthTech separa identidade, organização proprietária, unidades próprias e estabelecimentos externos:

| Conceito | Campo / Entidade | Papel Arquitetural |
| --- | --- | --- |
| **Identidade / Conta** | `User` (`users`) | Credencial única de acesso; pode ter vínculos (`UserOrganizationMembership`) em 1 ou mais organizações, sem misturar dados entre sessões. |
| **Organização Proprietária (Tenant)** | `organizationId` / `OrganizationProfile` | Fronteira soberana de posse dos dados, auditoria, papéis e isolamento no banco. **Suporta profissional autônomo (`requiresOwnPhysicalClinic: false`) sem exigir clínica física própria.** |
| **Unidade / Clínica Própria** | `clinicId` (`clinics`) | Unidade operacional própria pertencente à organização (opcional em operações autônomas/externas). |
| **Local de Atendimento** | `ServiceLocation` (`service_locations`) | Estabelecimento próprio (`unidade_propria`) ou externo (`local_externo`: consultório alugado, clínica parceira, hospital, centro cirúrgico, domiciliar, teleatendimento), desacoplado da posse do tenant. |

### Regra de Isolamento em Estabelecimentos Externos e Profissionais Autônomos
- Todo local externo (`ownership: 'local_externo'`) possui `clinicId = undefined` e `isolateRecordsFromExternalOwner = true`: pacientes, prontuários, agendas, casos cirúrgicos e valores financeiros pertencem exclusivamente à `organizationId` do profissional/equipe e **nunca** são compartilhados automaticamente com o proprietário do hospital ou consultório alugado.
- No comparativo gerencial de unidades (`computeUnitPerformanceRows`), locais externos excluem explicitamente receitas de terceiros e exibem nota de não comparabilidade direta frente a unidades próprias.

---

## 2. Matriz de Propriedade e Isolamento por Domínio

| Domínio / Coleção | Chave de Tenant (`organizationId`) | Escopo Complementar | Isolamento Aplicado (V0.10.9) |
| --- | --- | --- | --- |
| Identidade, Vínculos, Sessões e Papéis (`users`, `user_organization_memberships`, `auth_sessions`, `custom_roles`, `security_audit_events`) | Obrigatória nas tabelas tenant-scoped | `clinic_ids` opcional | Sessão opaca vinculada a um único `activeOrganizationId`; troca explícita via `POST /api/v1/auth/switch-organization` com rotação de sessão/CSRF. |
| Organização, Unidades, Salas, Recursos, Escalas, Ausências e Remuneração (Pacote 017 — Migration `011`) | Obrigatória | `clinicId?` / `serviceLocationId` | FKs compostas `(organization_id, id)` + `ENABLE + FORCE ROW LEVEL SECURITY` + trigger de imutabilidade em `fee_calculation_records` + `REVOKE DELETE` para `healthtech_app`. |
| Equipes, Colaboradores Sem App, Convites Demo, Tarefas e Comunicados (Pacote 017 — Migration `011`) | Obrigatória | `teamId?` / `serviceLocationId?` | Equipe não concede permissão clínica/financeira; tarefas filtradas por permissões RBAC; `UNIQUE(organization_id, occurrence_key)` para recorrência idempotente. |
| Preferências de Ambiente (`user_workspace_preferences`) | Obrigatória | **`userId` obrigatório** | Isolamento estrito por `(organization_id, user_id)`: alterar preferências de um usuário nunca altera outro usuário da mesma organização. |
| Pacientes, Agenda, Prontuário, Financeiro, Precificação, Cirurgias, Estoque, CRM e Analytics | Obrigatória | Unidade / Local / Perfil | FKs compostas `(organization_id, id)` + `ENABLE + FORCE ROW LEVEL SECURITY` nas migrations `001..010`; `404` para IDs cross-tenant. |

---

## 3. Controles Multi-Tenant Implementados na V0.10.9

1. **Derivação exclusivamente server-side (`server/src/middleware/tenantContext.ts`)**: o tenant ativo vem da sessão validada no cookie `ht_session`. Spoofing de `organizationId` ou bypass em `production` são bloqueados.
2. **Autorização por objeto sem vazamento de existência**: consultas ou mutações de IDs de outro tenant retornam `404 NOT_FOUND`.
3. **Troca segura de organização no Frontend (`TopBar.tsx` + `SessionContext.tsx`)**: lista apenas organizações com vínculo ativo; ao trocar, limpa caches locais incompatíveis e rotaciona sessão/CSRF no servidor.
4. **Defesa em profundidade no PostgreSQL (`008`, `010` e `011`)**: `ENABLE + FORCE ROW LEVEL SECURITY` vinculada a `app.current_organization_id` por transação + role `healthtech_app` sem `SUPERUSER`/`BYPASSRLS` *(validação em PostgreSQL 16+ real pendente via `npm run test:pg`)*.

