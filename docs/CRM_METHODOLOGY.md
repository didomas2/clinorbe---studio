# Metodologia Comercial, Atribuição e Indicadores do CRM — HealthTech V0.6.14

Este documento detalha as fórmulas, critérios de coorte, atribuição, anti-duplicação e limitações regulatórias do módulo **CRM, Captação de Pacientes e Gestão Comercial (`Pacote 013`, `HT-DEV-PRM-013`, `0.6.8` → `0.6.14`, `schemaVersion: "2.11.0"`)**.

---

## 1. Separação Conceitual Obrigatória

1. **Origem de Aquisição vs. Canal de Contato**:
   - **Origem de aquisição** (`acquisitionChannelId` / `firstOriginChannelId`): identifica *como* o interessado conheceu a clínica (ex.: `Google Ads`, `Instagram Ads`, `Indicação de paciente`, `Google Maps / Perfil da Empresa`).
   - **Canal de contato inicial** (`initialContactChannel`): identifica *por qual meio* ocorreu a conversa (ex.: `WhatsApp`, `Telefone`, `Formulário do site`, `Presencial`).
   - Um lead oriundo de `Google Ads` que entrou em contato via `WhatsApp` preserva `Google Ads` como origem de aquisição e `WhatsApp` como canal de contato.

2. **Separação de Estágios Financeiros (Sem Dupla Contagem)**:
   - **Valor estimado de pipeline** (`estimatedPipelineValueCents`): estimativa administrativa em oportunidades abertas — **nunca** é tratado como receita.
   - **Valor de propostas apresentadas** (`presentedProposalsValueCents`): soma líquida de orçamentos `apresentado` / `em_negociacao`.
   - **Valor contratado** (`contractedValueCents`): orçamentos aceitos (e contratações sem orçamento vinculado), sem somar novamente o mesmo orçamento quando convertido em `ReceivableTitle`.
   - **Receita reconhecida atribuída** (`attributedRecognizedRevenueCents`): títulos em `store.receivableTitles` (não cancelados) vinculados uma única vez.
   - **Receita recebida atribuída** (`attributedReceiptsCents`): liquidações efetivas em `store.receiptRecords` vinculadas aos títulos atribuídos, sem multiplicação.

3. **Separação CRM × Agenda × Financeiro**:
   - Mover um card no Kanban (ex.: para `Avaliação realizada` ou `Convertido`) **nunca** conclui automaticamente consultas na Agenda e **nunca** gera automaticamente lançamentos financeiros ou contas a receber.
   - Quando o usuário move para uma etapa verificável sem o evento correspondente na Agenda/Orçamentos, o sistema exibe um aviso explícito preservando a integridade dos módulos clínicos e financeiros.

---

## 2. Fórmulas Matemáticas e Critérios de Coorte

Todas as taxas exibem numerador e denominador explícitos. Quando o denominador é `0`, o indicador retorna `null` (**Indisponível**) — nunca `Infinity`, `NaN` ou `0%` artificial.

### 2.1 Taxas de Conversão (Coorte de Leads Elegíveis)
- **Taxa de agendamento**: `Avaliações agendadas na coorte ÷ Total de leads elegíveis da coorte × 100`.
- **Taxa de comparecimento**: `Avaliações realizadas (concluídas) ÷ Avaliações agendadas elegíveis × 100`.
- **Taxa de aprovação de orçamentos**: `Orçamentos aceitos ÷ Orçamentos apresentados × 100`.
- **Taxa de conversão comercial geral**: `Oportunidades convertidas ÷ Leads elegíveis da coorte × 100`.

### 2.2 CPL (Custo por Lead)
- **CPL de mídia**: `Investimento realizado em mídia (centavos) ÷ Quantidade de leads atribuídos`.
- **CPL total de aquisição**: `Investimento total realizado de aquisição (mídia + conteúdo + agência + outros) ÷ Quantidade de leads atribuídos`.
- Arredondamento determinístico (`roundHalfUp`) em centavos inteiros (`MoneyCents`).

### 2.3 CAC (Custo de Aquisição de Cliente/Paciente)
- **CAC de mídia**: `Investimento realizado em mídia ÷ Novos pacientes efetivamente adquiridos`.
- **CAC ampliado**: `Investimento total de aquisição ÷ Novos pacientes efetivamente adquiridos`.
- **Regra de exclusão de recorrentes**: pacientes já existentes que contratam novos tratamentos (`isRecurringPatientConversion === true` ou `isExistingPatientLead === true`) são contabilizados separadamente como conversões recorrentes e **nunca** entram no denominador de novos pacientes do CAC.

### 2.4 ROAS (Retorno sobre Investimento em Mídia)
- `ROAS = Receita atribuída à mídia ÷ Investimento realizado em mídia`.
- A base de receita utilizada (`reconhecida`, `contratada` ou `recebida`) é exibida explicitamente.
- **ROAS nunca é apresentado como lucro líquido.**

### 2.5 ROI Gerencial de Marketing
- `ROI gerencial = (Margem de contribuição atribuível antes dos custos de aquisição − Investimento total de aquisição) ÷ Investimento total de aquisição × 100`.
- Apurado prioritariamente a partir das fichas técnicas ativas vinculadas aos procedimentos contratados (receita menos custos diretos variáveis de materiais). Quando incompleto, utiliza apenas margem de contribuição estimada configurada explicitamente pelo usuário (com sinalização de *estimado*). Quando indisponível, retorna `null` (**Indisponível**) — **faturamento bruto nunca é usado como lucro** e o investimento de aquisição nunca é deduzido duas vezes.

### 2.6 Tempos de Conversão
- Apuração de **média** e **mediana** (em dias) para:
  1. Primeiro contato → Avaliação.
  2. Avaliação → Conversão.
  3. Primeiro contato → Conversão.
- Registros com datas incompletas ou inconsistentes são **excluídos** da amostra (nunca recebem `0` artificial) e contabilizados em `incompleteExcludedCount`.

---

## 3. Atribuição e Anti-Duplicação

- **Modelo padrão**: `primeira_origem` (`firstOriginChannelId`), preservada mesmo após novos contatos.
- **Modelo consultivo**: `origem_recente` (`latestOriginChannelId`), selecionável nos filtros de relatórios.
- **Auditoria de correções**: alterações manuais na atribuição registram entrada em `attribution.correctionHistory` com autor, data/hora e justificativa.
- **Anti-duplicação financeira**:
  - Cada `budgetId` entra no máximo uma vez no valor contratado.
  - Cada `receivableTitleId` entra no máximo uma vez na receita reconhecida/recebida, mesmo que referenciado por múltiplas oportunidades ou contatos.
  - Investimentos vinculados a `PayableTitle` existente (`source: 'financeiro_vinculado'`) bloqueiam re-vinculação duplicada do mesmo título.

---

## 4. Limitações de Privacidade, LGPD e Ética Profissional

- **Ambiente exclusivamente demonstrativo** com dados sintéticos em `LocalStorage`.
- O registro de preferências de contato e **opt-out promocional** bloqueia fluxos promocionais/reativação no aplicativo demonstrativo (preservando comunicações assistenciais), mas **não substitui** gestão jurídica de bases legais da LGPD, consentimento auditável em servidor ou compliance publicitário de conselhos profissionais (CFO/CFM).
- Modelos de mensagem são exclusivamente **textos administrativos reutilizáveis com cópia manual** — não há disparo automático de WhatsApp, e-mail, SMS ou integração com Meta Ads / Google Ads.
- Análises de retorno atribuído **não comprovam causalidade isolada**.
