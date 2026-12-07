# Lacunas para Produção e Módulos Futuros — HealthTech V0.7.13

> **Declaração Expressa:** A versão **HealthTech V0.7.13** é um **protótipo funcional demonstrativo** utilizando exclusivamente dados sintéticos e armazenamento local (`LocalStorage`). **NÃO está autorizada para uso com dados reais de pacientes, dados financeiros reais ou operação clínica em produção.**

---

## 1. Lacunas Críticas de Infraestrutura, Segurança e Conformidade

| Área | Estado na V0.7.13 | O que Falta para Produção |
| --- | --- | --- |
| **Persistência e Concorrência** | `LocalStorage` por navegador (desacoplado via `persistenceAdapter.ts`) | Banco relacional PostgreSQL com transações ACID, locks otimistas (`row_version`), chaves de idempotência e paginação server-side. |
| **Autenticação e Sessão** | Sessão simulada (`DemoSession`) sem senha real | Provedor de autenticação seguro (Argon2id/scrypt), MFA obrigatório, cookies `HttpOnly`/`Secure` e gestão de revogação. |
| **Autorização (RBAC)** | Matriz conceitual documentada (`docs/PERMISSION_MATRIX.md`) | Enforcement deny-by-default no backend separando estritamente dados clínicos sensíveis de operações administrativas/financeiras. |
| **Isolamento Multi-Tenant** | Campo `organizationId` lógico em todas as coleções (`docs/TENANCY_MODEL.md`) | Isolamento real server-side (derivação do tenant pelo token + PostgreSQL RLS + testes de intrusão cross-tenant). |
| **Armazenamento de Arquivos** | Apenas metadados (`ClinicalAttachmentRecord`) | Object Storage privado criptografado com URLs assinadas temporárias, verificação de MIME real e varredura antimalware. |
| **Auditoria de Produção** | Timestamps locais e histórico parcial em memória | Trilha append-only imutável em servidor (escritas, estornos, retificações e **logs de leitura de prontuário**). |
| **Backups e Recuperação (DR)** | Exportação/importação JSON manual + backup pré-migração no navegador | Backups automáticos criptografados, PITR, política de retenção legal e testes periódicos de restauração. |
| **Assinatura Digital e Validade Legal** | Sem assinatura digital; finalização é trava demonstrativa de interface | Assinatura digital qualificada (ICP-Brasil) e carimbo do tempo conforme normas CFM/CFO quando aplicável. |
| **Conformidade Regulatória** | Sem homologação LGPD, SBIS-CFM, ANS ou fiscal | Adequação jurídica/técnica LGPD (DPO, RIPD, bases legais, consentimento, resposta a incidentes) e avaliação SBIS-CFM. |

---

## 2. Módulos Futuros Explicitamente Fora da V0.7.13

Os itens abaixo **não foram implementados** nesta versão (constam como planejados ou fora do escopo atual):

1. **Backend, API real e banco de dados relacional** (próxima fase estrutural — Pacote 015+).
2. **Autenticação real, gestão de usuários e RBAC em servidor**.
3. **Multi-tenancy real com isolamento criptográfico/RLS entre organizações**.
4. **Convênios e faturamento TISS/TUSS** (tela informativa `/modulos/convenios`).
5. **Automações e mensageria externa real** (WhatsApp, e-mail, SMS — tela informativa `/modulos/automacoes`).
6. **Central de Documentos com assinatura digital ICP-Brasil e prescrição eletrônica** (tela informativa `/modulos/documentos`).
7. **Emissão fiscal (NFS-e) e integração bancária / gateways de pagamento / OFX**.
8. **Portal do paciente, agendamento online público e telemedicina**.
9. **Recursos de Inteligência Artificial** (deliberadamente ausentes; toda inteligência gerencial atual é determinística).
10. **Armazenamento real de exames, imagens DICOM/radiografias e PDFs em Object Storage**.
