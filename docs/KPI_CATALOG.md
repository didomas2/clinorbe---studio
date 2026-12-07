# Catálogo Central de Indicadores (KPIs) — HealthTech V0.7.7

Todos os indicadores executivos da plataforma são definidos em **`KPI_CATALOG` (`src/domain/analytics/kpiCatalogAndComparisonRules.ts`)** e calculados exclusivamente por reutilização direta dos serviços de domínio de origem — **zero fórmulas concorrentes**.

---

## 1. Convenções Metodológicas Obrigatórias

1. **Classificação explícita de base de dados (`KpiDataBasis`)**:
   - `apurado`: derivado diretamente de registros operacionais/financeiros/clínicos ocorridos.
   - `estimado`: derivado de fichas técnicas, estruturas de precificação ou médias ponderadas.
   - `previsto`: derivado de compromissos futuros ou projeções lineares simples (sem IA).
   - `indisponivel`: exibido quando faltam dados suficientes ou o denominador é zero (`value: null`) — **nunca convertido em `0`, `NaN` ou `Infinity`**.
2. **Separações conceituais obrigatórias**:
   - **Faturamento reconhecido (competência)** ≠ **Recebimentos efetivos (caixa)**.
   - **Resultado operacional de caixa** ≠ **Lucro contábil / DRE** e exclui transferências internas entre contas.
   - **Valor patrimonial do estoque próprio** exclui estritamente itens `consignado`, `hospital` e `terceiros`.
   - **Novos pacientes atendidos** (primeiro atendimento `concluido` no período) ≠ **Cadastro de pacientes** ≠ **Novos pacientes adquiridos no CAC**.
   - **Horas ocupadas** usam união de intervalos (`mergeAppointmentIntervalsMinutes`), evitando dupla contagem em encaixes simultâneos.
   - **Variação temporal** retorna `percentChange: null` quando o período anterior é `0` ou indisponível.

---

## 2. Catálogo Completo (20 Indicadores Padronizados)

| ID | Título | Domínio | Unidade | Base Padrão | Fórmula / Fonte de Domínio |
|---|---|---|---|---|---|
| `fin_recognized_billing` | Faturamento reconhecido (competência) | Financeiro | `currency_cents` | `apurado` | Soma de `netAmountCents` dos `ReceivableTitle` não cancelados com competência no período (`computeFinancialOverviewMetrics`). |
| `fin_effective_receipts` | Recebimentos efetivos (caixa) | Financeiro | `currency_cents` | `apurado` | Entradas operacionais liquidadas em `FinancialMovement` no período, excluindo transferências internas (`computeFinancialOverviewMetrics`). |
| `fin_effective_payments` | Pagamentos efetivos (caixa) | Financeiro | `currency_cents` | `apurado` | Saídas operacionais liquidadas em `FinancialMovement` no período, excluindo transferências internas (`computeFinancialOverviewMetrics`). |
| `fin_cash_result` | Resultado operacional de caixa | Financeiro | `currency_cents` | `apurado` | `effectiveReceiptsCents - effectivePaymentsCents`, excluindo transferências internas (≠ lucro contábil). |
| `fin_overdue_receivables` | Inadimplência / Recebíveis em atraso | Financeiro | `currency_cents` | `apurado` | Saldo aberto de parcelas a receber vencidas antes de `todayIso` (`computeFinancialOverviewMetrics`). |
| `fin_average_ticket` | Ticket médio por título faturado | Financeiro | `currency_cents` | `apurado` | `recognizedBillingCents / billedTitlesCount` (`null` / `indisponivel` se `billedTitlesCount === 0`). |
| `op_agenda_occupancy` | Taxa de ocupação da agenda | Operacional | `percent` | `apurado` | `mergedScheduledMinutes / availableNetMinutes * 100` descontando bloqueios `restritivo` (`computeAgendaProductivityMetrics`; `null` se `availableNetMinutes <= 0`). |
| `op_attended_hours` | Horas efetivamente atendidas | Operacional | `hours` | `apurado` | União de intervalos de agendamentos `concluido` no período ÷ 60 (`computeAgendaProductivityMetrics`). |
| `op_no_show_rate` | Taxa de faltas (no-show) | Operacional | `percent` | `apurado` | `noShowCount / nonCancelledAppointmentsCount * 100` (`null` se denominador = 0). |
| `op_cancellation_rate` | Taxa de cancelamento | Operacional | `percent` | `apurado` | `cancelledCount / totalAppointmentsCount * 100` (`null` se denominador = 0). |
| `op_new_patients_attended` | Novos pacientes atendidos | Operacional | `integer` | `apurado` | Contagem de pacientes cujo primeiro atendimento `concluido` em todo o histórico ocorreu no período (distinto de cadastro). |
| `eco_contribution_margin` | Margem de contribuição ponderada | Econômico | `percent` | `estimado` | Margem de contribuição média ponderada pelo mix de receitas e fichas técnicas ativas (`computePricingOverviewMetrics`). |
| `eco_break_even_revenue` | Ponto de equilíbrio mensal estimado | Econômico | `currency_cents` | `estimado` | `monthlyFixedCostsCents / weightedContributionMarginRatio` (`computeBreakEvenRevenueCents`; `null` se custos fixos ou margem $\le 0$). |
| `crm_leads_period` | Leads captados no período | Comercial | `integer` | `apurado` | Contatos comerciais (`CrmLead`) com data de primeiro contato no período (`computeCrmCommercialMetrics.newLeadsCount`). |
| `crm_lead_to_patient_conversion` | Conversão lead → paciente | Comercial | `percent` | `apurado` | Taxa de conversão da coorte (`computeCrmCommercialMetrics.commercialConversionRate`; `null` se denominador = 0). |
| `crm_cac_cents` | CAC (Custo de Aquisição de Cliente) | Comercial | `currency_cents` | `apurado` | Investimento atribuível ÷ novos pacientes efetivamente adquiridos, excluindo recorrentes (`computeCrmCommercialMetrics.cacExpanded`; `null` se denominador = 0). |
| `surg_performed_period` | Cirurgias realizadas no período | Cirúrgico | `integer` | `apurado` | Casos cirúrgicos confirmados como realizados/pós-op/encerrados no período (`computeSurgicalDashboardMetrics.performedInPeriodCount`). |
| `surg_preop_pendings` | Cirurgias com pendência pré-operatória | Cirúrgico | `integer` | `apurado` | Casos ativos em planejamento/preparação/programados com itens pré-operatórios em aberto (`computeSurgicalDashboardMetrics.withPreOpPendingsCount`). |
| `inv_own_stock_value` | Valor gerencial do estoque próprio | Estoque | `currency_cents` | `apurado` | Valoração exclusiva dos saldos de propriedade `clinica` ou `proprio_profissional` (`computeInventoryDashboardKpis.ownStockManagerialValueCents`; exclui `consignado`, `hospital` e `terceiros`). |
| `inv_below_min_count` | Itens abaixo do estoque mínimo | Estoque | `integer` | `apurado` | Produtos ativos cujo saldo disponível está abaixo do mínimo configurado (`computeInventoryDashboardKpis.belowMinProductsCount`). |

---

## 3. Fórmulas Auxiliares de Governança
- **Metas Gerenciais (`evaluateManagerialGoal`)**:
  - Direção `increase`: atingida quando `currentValue >= targetValue`; progresso $= \min(100, \max(0, (currentValue / targetValue) \times 100))$.
  - Direção `decrease`: atingida quando `currentValue <= targetValue`; progresso $= 100\%$ quando atingida ou proporcional à distância ao limite quando acima.
  - Projeção linear determinística (sem IA): `projectedValue = currentValue / (elapsedDays / totalDays)` quando há dias decorridos válidos, acompanhada de texto explícito de hipótese linear.
- **Auditoria Cross-Module (`runManagerialDiagnostics`)**: confronta 5 indicadores-chave da Central (`fin_recognized_billing`, `fin_cash_result`, `inv_own_stock_value`, `surg_performed_period`, `crm_leads_period`) diretamente contra seus motores de domínio de origem e reporta qualquer divergência.
