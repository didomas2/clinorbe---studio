# Lacunas de Segurança e Limites Regulatórios Pré-Produção — HealthTech V0.12.9

> **Classificação**: A versão **V0.12.9** permanece estritamente para **desenvolvimento local e demonstração com dados sintéticos**. **Não está autorizada para produção, exposição pública, guarda clínica definitiva, assinatura eletrônica com validade jurídica, faturamento oficial TISS/ANS ou tratamento de dados reais de pacientes** até a validação em PostgreSQL 16+ real, a integração de Object Storage privado + antimalware, a homologação de assinatura digital/TISS/ANS e o encerramento dos requisitos pré-produção listados na Seção 2.

---

## 1. Salvaguardas Implementadas até a V0.12.9 (Pacotes 015, 016, 017, 018 e 019)
- **Autenticação e Hash de Senhas (`server/src/security/passwordHash.ts`, `authService.ts`)**: `scrypt` (`node:crypto`) com salt aleatório individual e `timingSafeEqual`, erros genéricos contra enumeração de contas, rate limiting de login/recuperação e ausência de senhas administrativas fixas em código.
- **Sessões Opacas Revogáveis e CSRF (`csrfAndCookies.ts`, `apiClient.ts`)**: cookie `HttpOnly` (`ht_session`, `SameSite=Lax`, `Secure` em produção) com hash SHA-256 no servidor, expiração por inatividade e absoluta, rotação, revogação individual/global e `X-CSRF-Token` exclusivamente em memória (jamais em `LocalStorage` ou URLs).
- **RBAC Deny-by-Default (`shared/rbacCatalog.ts`, `authorize.ts`)**: **9 papéis canônicos × 60 permissões granulares** aplicadas no servidor e refletidas na UI, bloqueio total de acesso clínico para `platform_tech_admin` (`audit.view` apenas) e `financial` (zero `clinical_records.*` ou `documents.gallery.view`), exigência de vínculo assistencial explícito (`hasClinicalCareLink: true`) para `org_admin` em permissões clínicas, proteção anti-escalonamento e bloqueio de remoção do último administrador da organização.
- **Multi-Tenancy e Isolamento (`tenantContext.ts`, migrations `001..014`)**: `organizationId` derivado exclusivamente da sessão autenticada no servidor, bloqueio de bypass dev/test em `production`, retorno `404` para IDs de outro tenant, FKs compostas `(organization_id, id)`, `ENABLE + FORCE ROW LEVEL SECURITY` em todas as tabelas tenant-scoped (inclusive `011`, `012`, `013` e `014`) e role `healthtech_app` sem `SUPERUSER`/`BYPASSRLS`.
- **Salvaguardas da Central de Documentos, Arquivos, Assinaturas e Compartilhamento (`Pacote 019 — Partes 1/2 e 2/2`)**:
  - Sanitização HTML estrita por allowlist + renderização AST nativa sem `dangerouslySetInnerHTML` (`documentSanitizer.ts`, `SafeDocumentRenderer.tsx`);
  - Validação de anexos por extensão, MIME, limites de tamanho/cota e **magic bytes** bloqueando executáveis (`.exe`, `.sh`, PE `MZ`, ELF, Mach-O, HTML/SVG/`<script>`) mesmo renomeados, sem nunca executar arquivos enviados;
  - Separação estrita entre binários sintéticos em **IndexedDB** (`healthtech_demo_binaries_v1`) e metadados em `LocalStorage`, com verificação de integridade **SHA-256** no download e na restauração de backup;
  - Provedores de Object Storage (`UnconfiguredObjectStorageProvider`, `malwareInspectionAvailable: false`) e Assinatura Eletrônica (`UnconfiguredSignatureProvider`) declarados explicitamente como não configurados, com aviso permanente `"Assinatura demonstrativa — sem validade jurídica."` e `verificationLevel: 'demonstrativa_simulada'`;
  - Governança clínica impedindo `responsavel_financeiro` em termos de consentimento informado (`informed_consent`), invalidando assinaturas da versão anterior ao emitir aditivo e proibindo URLs públicas permanentes (`hasPublicPermanentUrl: false`), compartilhamento genérico de prontuário completo ou exclusão física genérica (`preventGenericHardDelete: true`);
  - Trilha de auditoria documental append-only (`DocumentAuditEvent` + trigger `prevent_document_audit_mutation()` em SQL `014`) sem registro do corpo clínico integral.
- **Salvaguardas de Convênios, XML e Exportação CSV (`src/domain/insurance/insuranceRules.ts`, `insuranceBillingService.ts`)**:
  - Neutralização contra injeção de fórmulas (`=`, `+`, `-`, `@`, `\t`, `\r`) em todas as exportações CSV;
  - Escape XML estrito na geração da prévia XML TISS preparatória com transmissão oficial desabilitada (`xmlOfficialTransmissionEnabled: false`, `tissOfficialComplianceClaimed: false`, `ansRegistrationVerified: false`);
  - Glosa estruturalmente impedida de repasse automático ao paciente (`transferredToPatient: false`).
- **Auditoria de Segurança e Proteções HTTP**: `security_audit_events` append-only (`REVOKE UPDATE, DELETE` em SQL), cabeçalhos de segurança (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `Cache-Control: no-store`), CORS restrito e redação ampliada de logs.
- **Separação de Ambiente e Zero-Config no Preview**: zero segredos privados em `VITE_*`, `.env.example` sem variáveis ativas exigidas em `demo_local`, bloqueio de fallback silencioso para `LocalStorage` em modo backend e isolamento de módulos não migrados.

---

## 2. Requisitos Bloqueantes Remanescentes Antes de Qualquer Uso em Produção
1. **Validação Real em PostgreSQL 16+**: executar migrations `001..014`, seeds e os **9 testes** reais de `npm run test:pg` contra `healthtech_test` como role `healthtech_app` (pendente por ausência de PostgreSQL no ambiente AI Studio — ver `docs/PROGRAMMER_HANDOFF.md`).
2. **Object Storage Privado, Criptografia e Antimalware Real**: substituir o `IndexedDB` demonstrativo por Object Storage privado (`ObjectStorageProviderContract`) com criptografia em repouso, bucket de quarentena, inspeção antimalware assíncrona real, URLs temporárias pré-assinadas autorizadas no servidor e controle de retenção/versionamento.
3. **Provedor Real de Assinatura Eletrônica / Digital (ICP-Brasil / Avançada)**: substituir `UnconfiguredSignatureProvider` (`ElectronicSignatureProviderContract`) por integração autenticada em backend com verificação criptográfica real, carimbo do tempo e evidência jurídica auditável.
4. **Visualizador Diagnóstico DICOM / PACS (se aplicável)**: a galeria atual suporta apenas fotografias/imagens leves e referências de metadados DICOM (`diagnosticViewerAvailable: false`), não devendo ser utilizada como visualizador radiológico diagnóstico.
5. **Compartilhamento Externo / Portal do Paciente (Pacote 020+)**: o compartilhamento controlado atual é apenas registro interno de autorização (`hasPublicPermanentUrl: false`); entregas externas reais exigem autenticação do destinatário, download autorizado em backend e revogação efetiva de tokens.
6. **Homologação Regulatória TISS/TUSS (ANS)**: importar tabelas TUSS oficiais verificadas da ANS, acoplar validação real contra schemas XSD oficiais dos 5 componentes TISS vigentes e homologar comunicação com operadoras.
7. **Rate Limiter Distribuído, E-mail Real e MFA TOTP**: substituir o rate limiter em memória por Redis, conectar SMTP autenticado (SPF/DKIM/DMARC) e concluir criptografia KMS + verificação RFC 6238 do MFA TOTP.
8. **Gestão de Segredos, TLS, SIEM, Backups Testados e Conformidade Regulatória**: cofre de segredos gerenciado, HTTPS/HSTS, exportação contínua de auditoria para SIEM/WORM, backups criptografados (`pg_dump` + WAL/PITR + Object Storage) testados periodicamente, pentest independente e homologação jurídica LGPD/SBIS/CFM/CFO/ANS (incluindo definição jurídica dos prazos de retenção atualmente marcados como `null`).


