# HealthTech — Autenticação (`V0.9.7`)

> **Aviso de Estágio:** Implementação de base no Pacote 016 (`HT-DEV-PRM-016`). A suíte automatizada de API/segurança foi validada em loopback com adaptador em memória (`26/26` testes aprovados). A validação definitiva contra PostgreSQL real e homologação de produção continuam **pendentes**.

## 1. Modelo de Identidade

O sistema separa estritamente as entidades de identidade e atuação (contratos em `shared/authContracts.ts` e Migration `009_auth_identity_sessions_rbac.sql`):

| Entidade | Papel na Arquitetura |
| :--- | :--- |
| **User (`users`)** | Identidade autenticável (e-mail normalizado, `auth_identifier`, `password_hash`, `account_status`, `email_verified_at`, `mfa_enabled`). Um mesmo usuário pode atuar em múltiplas organizações. |
| **Organization (`organizations`)** | Tenant principal (isolamento lógico e futuro RLS). |
| **Clinic (`clinics`)** | Unidade física ou jurídica vinculada a uma organização. |
| **ServiceLocation (`service_locations`)** | Consultório, sala cirúrgica, hospital parceiro ou unidade externa de atendimento. |
| **Professional (`professionals`)** | Registro assistencial com conselho e especialidade; não se confunde com credencial de login. |
| **Employee (`employees`)** | Colaborador administrativo/operacional (recepção, financeiro, estoque, comercial). |
| **Patient (`patients`)** | Paciente atendido na organização (sem credencial administrativa). |
| **Membership (`user_organization_memberships`)** | Vínculo de um `User` com uma `Organization`, definindo `role`, `custom_role_id`, `membership_status`, `has_clinical_care_link`, `professional_id`, `employee_id` e `clinic_scope_ids`. |

## 2. Estados de Conta e Vínculo

- **`account_status` (`users`)**: `pending_invite`, `pending_verification`, `active`, `suspended`, `inactive`.
- **`membership_status` (`user_organization_memberships`)**: `pending_invite`, `active`, `suspended`, `inactive`.
- Apenas usuários com `account_status = 'active'` **e** pelo menos um vínculo com `membership_status = 'active'` conseguem concluir login.
- A suspensão ou inativação de conta/vínculo bloqueia imediatamente novos acessos (`HTTP 403`) e **preserva a autoria histórica** de evoluções clínicas, cirurgias e lançamentos financeiros.

## 3. Hash de Senhas e Política Mínima

Implementado em `server/src/security/passwordHash.ts` utilizando exclusivamente `node:crypto` nativo do Node.js 22 (custo R$ 0,00, zero dependências adicionais):

- **Algoritmo**: `scrypt` (`N=16384`, `r=8`, `p=1`, `keylen=64` bytes).
- **Sal**: 16 bytes aleatórios individuais gerados por `crypto.randomBytes(16)` para cada senha.
- **Formato armazenado**: `scrypt$16384$8$1$<saltHex>$<derivedHex>`.
- **Verificação**: comparação em tempo constante via `crypto.timingSafeEqual`.
- **Evolução**: `needsPasswordRehash()` permite atualização transparente do hash em logins futuros caso os parâmetros sejam endurecidos.
- **Política mínima**: mínimo de 10 caracteres contendo letras e números (`validatePasswordStrength`).
- **Higiene**: `passwordHash` nunca é retornado em DTOs públicos (`UserIdentityPublic`) nem gravado em logs (`server/src/config/logger.ts` redige `password`, `hash`, `scrypt$`, `token`, `cookie`).

## 4. Fluxos Implementados

### 4.1 Login (`POST /api/v1/auth/login`)
- Normaliza e-mail (`trim().toLowerCase()`).
- Aplica rate limiting em janela deslizante (`SlidingWindowRateLimiter`, 5 falhas / 15 min → `HTTP 429`).
- Retorna mensagem genérica `"E-mail ou senha inválidos."` (`HTTP 401`) tanto para senha incorreta quanto para usuário inexistente (prevenção contra enumeração de contas).
- Nunca inclui credenciais fixas de administrador no código-fonte.
- Em sucesso: cria sessão opaca revogável no servidor, envia cookie `HttpOnly` `ht_session` e retorna `AuthMePayload` com `csrfToken` para memória JS.

### 4.2 Recuperação de Senha
- `POST /api/v1/auth/password-reset/request`: resposta genérica idêntica para e-mails existentes ou inexistentes; gera token aleatório de 32 bytes, persiste apenas o hash SHA-256 em `password_reset_tokens` com expiração de 30 minutos e aciona `EmailDeliveryAdapter` (por padrão `NOOP_EMAIL_ADAPTER`, sem contratação de serviço externo de e-mail nesta versão).
- `POST /api/v1/auth/password-reset/confirm`: valida força da nova senha, verifica token de uso único não expirado, atualiza `password_hash`, marca `used_at` e **revoga todas as sessões anteriores do usuário**.

### 4.3 Alteração de Senha (`POST /api/v1/auth/password/change`)
- Exige senha atual válida, valida força da nova senha, rotaciona a sessão atual (novo cookie `ht_session` e novo `csrfToken`) e revoga todas as demais sessões do usuário.

### 4.4 Preparação Estrutural para MFA (TOTP)
- Tabelas `mfa_enrollments` e `mfa_recovery_codes` definidas na Migration `009_auth_identity_sessions_rbac.sql`.
- Endpoint `GET /api/v1/auth/mfa/status` expõe o contrato de estado (`not_enrolled` | `pending_verification` | `active`).
- **Não há códigos fixos simulados**; a ativação real de TOTP (RFC 6238) depende de KMS/cofre de segredos na etapa de infraestrutura.

## 5. Separação entre `demo_local` e `backend_dev` / `production`

- **`demo_local` (padrão do Preview AI Studio)**: preserva entrada rápida demonstrativa rotulada explicitamente como `"Autenticação simulada. Este ambiente não possui segurança de produção."`, permitindo demonstrar a interface de login, recuperação de senha, troca de organização e matriz de permissões sem infraestrutura externa.
- **`backend_dev` e `production`**: desabilitam o botão de entrada rápida na interface e exigem credenciais válidas contra `/api/v1/auth/login`. Em `production`, qualquer bypass de desenvolvimento ou harness de teste é bloqueado no servidor (`HTTP 401`).
