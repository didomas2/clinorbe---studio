# Critérios e Roteiro de Testes de Aceitação — V0.7.7

Este documento consolida os critérios funcionais, matemáticos e de integridade da plataforma HealthTech até o **Pacote 014: Inteligência Gerencial, Produtividade, Metas, Alertas Administrativos e Central de Relatórios Integrados (`HT-DEV-PRM-014-R`, `0.6.14` → `0.7.7`, `schemaVersion: "2.12.0"`)**.

## Critérios Consolidados
1. **Inicialização, Migração e Backup (`HT-BUG-005` + `2.12.0`)**: Migração retrocompatível (`1.0.0`–`2.11.0` → `2.12.0`) condicionada à gravação bem-sucedida de `MIGRATION_BACKUP_STORAGE_KEY`; em falha de gravação do backup, a operação aborta preservando integralmente o estado anterior. Backup JSON preserva todas as coleções (incluindo `managerialGoals`, `alertStates`, `dashboardPreferences`, `favoriteReports`) e valida integridade referencial.
2. **Regressão dos Módulos Anteriores (`009-A` + `010` + `011` + `012` + `013`)**: Preservação integral dos 85 testes anteriores (17 Financeiro, 19 Precificação, 14 Cirurgias, 18 Estoque, 17 CRM).
3. **Produtividade e Variação Temporal (Testes 1–4 do Pacote 014)**: Taxa de ocupação `30h / 40h = 75%` e `null` quando `0h` disponíveis; união de intervalos sobrepostos (`2 × 1h simultâneas = 1h`); variação temporal `20.000 → 25.000 = +25%`; período anterior `0` retorna `null` (nunca `Infinity` ou `NaN`).
4. **Metas Gerenciais e Inteligência Financeira (Testes 5–10)**: Meta de crescimento `40.000 / 50.000 = 80%` (não atingida); meta de redução `4% <= 5%` (atingida, 100%); ponto de equilíbrio `R$ 10.000 / 50% = R$ 20.000`; resultado de caixa exclui transferências internas; ausência de dados suficientes retorna `indisponivel` (`null`), nunca zero artificial.
5. **Alertas Administrativos, Consistência Cross-Module, Estoque Próprio e Base de Dados (Testes 11–15)**: Deduplicação por `alertKey` determinística; `isRead = true` nunca altera `isResolved` enquanto a causa persistir; indicadores da Central coincidem exatamente com os motores de origem (`runManagerialDiagnostics.allChecksConsistent === true`); valoração de estoque próprio exclui itens consignados/terceiros; separação explícita entre indicadores `apurado` e `estimado`.
6. **Exportação CSV Segura**: Sanitização contra formula injection (`=`, `+`, `-`, `@`) nos 8 relatórios integrados de `/relatorios`.

## Limitação Conhecida
Persistência em `LocalStorage`, backup JSON local, autenticação simulada, perfis visuais de dashboard e cálculos gerenciais não substituem autenticação real, RBAC, isolamento multi-tenant de servidor, assinatura digital ICP-Brasil, validade contábil/fiscal/sanitária ou conformidade LGPD/SBIS/CFM/CFO (detalhes em `docs/PRODUCTION_GAPS.md` e `docs/MODULE_INVENTORY.md`).

## Registro de Execução (V0.7.7)
- **Verificações automatizadas executadas (`npm run lint`, `npm run build`, `npm test`) — detalhes completos em `docs/TEST_REPORT.md`**:
  - `tsc --noEmit`: aprovado (0 erros).
  - `vite build`: aprovado.
  - `npm test`: **100/100 testes aprovados em 21 suítes** (`financialStabilization`: 17, `pricingEngine`: 19, `surgeryModule`: 14, `inventoryModule`: 18, `crmModule`: 17, `analyticsModule`: 15).
- **Verificações manuais pendentes (navegador)**:
  - Alternância dos 4 perfis do Dashboard Executivo (`/`), reordenação/ocultação de cartões e persistência após `F5`.
  - Navegação pelas 7 abas de `/relatorios`, filtros globais, criação/edição/arquivamento de metas e marcação de alertas como lidos (`isRead`) confirmando que permanecem ativos até regularização na origem.
  - Download CSV nos 8 relatórios integrados, favoritos, impressão nativa (`window.print()`) e responsividade mobile.
