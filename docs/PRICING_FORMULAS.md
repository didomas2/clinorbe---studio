# Fórmulas de Precificação, Custos e Rentabilidade — HealthTech V0.4.6

Este documento registra todas as fórmulas econômicas, políticas de arredondamento, exemplos resolvidos e limitações implementadas no **Pacote 010 (`HT-DEV-PRM-010`, `V0.4.0`–`V0.4.6`)**.

> **Natureza do módulo**: ferramenta **gerencial e demonstrativa** de formação de preços e análise de margens. Não substitui contabilidade formal, apuração tributária oficial, DRE contábil ou auditoria financeira.

---

## 1. Padrão Numérico e Política de Arredondamento

- **Valores monetários**: armazenados e operados em **centavos inteiros (`MoneyCents`)** (`R$ 100,00 = 10000`).
- **Percentuais e alíquotas**: armazenados em **pontos-base inteiros (`BasisPoints`)** (`100 bp = 1,00%`, `10000 bp = 100,00%`).
- **Aritmética racional exata**: o motor de precificação (`src/domain/pricing/pricingEngine.ts`) e o ponto de equilíbrio (`src/domain/pricing/profitabilityRules.ts`) utilizam inteiros `BigInt` em escala `10^12` (`RATIO_SCALE = 1_000_000_000_000n`) para eliminar desvios binários de ponto flutuante (IEEE-754).
- **Política de arredondamento**:
  - **Equivalência mensal de custos** (trimestral `÷ 3`, semestral `÷ 6`, anual `÷ 12`): arredondamento ao centavo mais próximo (`Math.round`).
  - **Custo da hora clínica e custo fixo alocado por duração**: arredondamento ao centavo mais próximo (half-up via `BigInt`).
  - **Preço de cobertura, preço-alvo e ponto de equilíbrio em receita**: arredondamento **para cima ao centavo (`ceil`)** quando houver resto não nulo, garantindo que o valor sugerido cubra integralmente custos e deduções.
  - **Rateio de custo compartilhado**: quando a soma das parcelas for exatamente `100%` (`10000 bp`), aplica método do maior resto (*largest remainder*) para soma exata ao centavo; quando parcial (`< 100%`), exibe explicitamente o percentual e valor não alocados.

---

## 2. Capacidade Produtiva e Custo da Hora Clínica (`capacityRules.ts`)

1. **Horas disponíveis brutas mensais**:
   $$\text{HorasBrutas} = \text{DiasMensais} \times \text{HorasDiárias}$$
2. **Horas disponíveis líquidas mensais**:
   - Se `hoursAlreadyNetOfBreaks === true` (horas diárias já informadas líquidas de intervalos/tempo administrativo):
     $$\text{HorasLíquidas} = \text{HorasBrutas}$$
   - Se `hoursAlreadyNetOfBreaks === false`:
     $$\text{HorasLíquidas} = \text{HorasBrutas} - \text{HorasNãoProdutivas} - \text{HorasAdministrativas}$$
3. **Horas produtivas estimadas** (por cenário de ocupação $O \in (0, 1]$):
   $$\text{HorasProdutivas} = \text{HorasLíquidas} \times O$$
4. **Custo fixo da hora clínica**:
   $$\text{HoraClínica} = \frac{\text{CustosFixosAlocadosPerfil}}{\text{HorasProdutivas}}$$
   - **Proteção contra divisão por zero**: se $\text{DiasMensais} \le 0$, $\text{HorasDiárias} \le 0$, $\text{HorasLíquidas} \le 0$ ou $O \le 0$, o motor retorna `valid: false` com mensagem explícita de configuração incompleta (nunca `Infinity` ou `NaN`).
5. **Referência real de horas na agenda**: intervalos agendados do mesmo profissional na mesma data são unidos antes da soma (*interval merging*), impedindo dupla contagem de encaixes simultâneos e separando horas **agendadas** de horas **efetivamente concluídas**.

**Exemplo (Teste 1)**: Custos fixos mensais `R$ 12.000,00`, `160h` líquidas, ocupação `75%` $\Rightarrow$ `120h` produtivas $\Rightarrow$ **`R$ 100,00/h`**.

---

## 3. Ficha Técnica e Conversão de Insumos (`technicalSheetRules.ts`)

1. **Unidades totais de utilização por compra**:
   $$U_{\text{total}} = \text{QuantidadeComprada} \times \text{FatorConversão}$$
2. **Custo unitário de utilização**:
   $$C_{\text{un}} = \frac{\text{ValorTotalCompra}}{U_{\text{total}}}$$
3. **Custo de consumo com quantidade fracionária e perda estimada ($p$)**:
   $$C_{\text{item}} = \operatorname{round}\!\left(C_{\text{un}} \times Q_{\text{consumida}} \times (1 + p)\right)$$
4. **Itens pagos diretamente pelo paciente a terceiros** (`paidDirectlyByPatientToThirdParty === true`, ex.: OPME/hospital): são contabilizados separadamente como valor informativo ao paciente e **não** entram no custo próprio da clínica/profissional.

**Exemplo (Teste 10)**: Caixa com `100` unidades por `R$ 80,00` $\Rightarrow$ `R$ 0,80/un`; consumo de `5` unidades $\Rightarrow$ **`R$ 4,00`**.

---

## 4. Resolução Encadeada de Despesas Proporcionais (`pricingEngine.ts`)

As deduções proporcionais não são somadas ingenuamente quando possuem bases diferentes. Cada regra informa sua base:

- `gross_revenue` ou `net_after_discount`: fator de base $f = 1$.
- `net_after_card_fees`: fator de base $f_{\text{apósCartão}} = 1 - \sum r_{\text{cartão/antecipação}}$.
- `net_after_clinic_share`: fator de base $f_{\text{apósRepasse}} = 1 - \sum r_{\text{cartão/antecipação}} - r_{\text{repasse,efetivo}}$.

A taxa efetiva total sobre a receita bruta é:
$$T_{\text{efetiva}} = \sum_{i} r_i \cdot f_i$$

**Exemplo (Teste 15)**: Taxa de cartão `4%` sobre bruta + repasse à clínica `30%` sobre líquida após cartão:
$$T_{\text{efetiva}} = 4\% + 30\% \times (1 - 4\%) = 4\% + 28{,}80\% = \mathbf{32{,}80\%} \quad (\text{e não } 34\%)$$

---

## 5. Custo do Procedimento, Preço de Cobertura, Preço-Alvo, Markup e Margem

1. **Custo fixo alocado ao procedimento**:
   $$C_{\text{fixo,proc}} = \operatorname{round}\!\left(\text{HoraClínica} \times \frac{\text{DuraçãoMin}}{60}\right)$$
2. **Custo total estimado do procedimento**:
   $$C_{\text{total}} = C_{\text{fixo,proc}} + C_{\text{variável,direto}} + C_{\text{aluguel,direto}} + C_{\text{remuneração,adicional}}$$
   - **Anti-duplicidade**: se o aluguel de sala ou a remuneração fixa do profissional já integrarem o pool de custos fixos da estrutura (`structureRentalAlreadyInFixedPool` / `remunerationAlreadyInFixedPool`), a parcela adicional **não** é somada novamente (com alerta explícito na memória de cálculo).
3. **Preço de cobertura** (margem operacional zero, protegendo $1 - T_{\text{efetiva}} > 0$):
   $$P_{\text{cobertura}} = \left\lceil \frac{C_{\text{total}}}{1 - T_{\text{efetiva}}} \right\rceil_{\text{centavo}}$$
4. **Preço-alvo com margem desejada $M$ sobre a receita** (protegendo $1 - T_{\text{efetiva}} - M > 0$):
   $$P_{\text{alvo}} = \left\lceil \frac{C_{\text{total}}}{1 - T_{\text{efetiva}} - M} \right\rceil_{\text{centavo}}$$
5. **Margem de contribuição** (NUNCA subtrai custos fixos alocados):
   $$MC = P - \text{Deduções}(P) - C_{\text{variável,direto}}, \qquad MC\% = \frac{MC}{P}$$
6. **Resultado estimado após custos fixos alocados**:
   $$R_{\text{op}} = MC - C_{\text{fixo,proc}} - C_{\text{aluguel,direto}} - C_{\text{remuneração,adicional}}, \qquad \text{Margem}\% = \frac{R_{\text{op}}}{P}$$
7. **Distinção explícita Markup vs. Margem sobre Receita**:
   - **Markup multiplicador**: $P / C_{\text{total}}$
   - **Acréscimo % sobre custo**: $(P - C_{\text{total}}) / C_{\text{total}}$
   - **Margem líquida % sobre receita**: $R_{\text{op}} / P$

**Exemplos (Testes 2, 3, 4 e 5)**:
- Custo `R$ 700,00`, deduções `10%`: cobertura = $\lceil 700 / 0{,}90 \rceil =$ **`R$ 777,78`**.
- Custo `R$ 700,00`, deduções `10%`, margem `20%`: alvo = $700 / (1 - 0{,}10 - 0{,}20) =$ **`R$ 1.000,00`** (markup sobre custo `42,86%`, margem sobre receita `20,00%`).
- Deduções `60%` + margem `45%` = `105%`: **rejeitado explicitamente** (denominador $\le 0$).
- Preço `R$ 1.000,00`, deduções `10%`, custo variável `R$ 300,00`: $MC =$ **`R$ 600,00` (`60,00%`)**, sem abater custos fixos alocados.

---

## 6. Ponto de Equilíbrio e Capacidade Necessária (`profitabilityRules.ts`)

1. **Ponto de equilíbrio simples**:
   $$PE = \left\lceil \frac{\text{CustosFixosMensais}}{MC\%} \right\rceil_{\text{centavo}} \quad (\text{exigindo } MC\% > 0)$$
   - **Exemplo (Teste 6)**: Fixo `R$ 12.000,00`, $MC\% = 60\%$ $\Rightarrow$ **`R$ 20.000,00`**.
2. **Ponto de equilíbrio multi-procedimento (mix ponderado)**:
   $$MC\%_{\text{ponderada}} = \frac{\sum_{i} W_i \cdot MC\%_i}{\sum_{i} W_i}$$
   onde $W_i$ é o peso de receita do procedimento $i$ no mix (nunca média aritmética simples).
3. **Verificação de capacidade física**: estima a quantidade de atendimentos e horas necessárias para atingir o ponto de equilíbrio e alerta explicitamente caso $\text{HorasNecessárias} > \text{HorasLíquidasDisponíveis}$ (ocupação necessária $> 100\%$).

---

## 7. Receita Própria vs. Honorário em Estruturas de Terceiros (`careStructureRules.ts`)

- Em perfis de clínica/consultório próprio (`isOwnRevenue === true`), a receita bruta cobrada do paciente compõe a base própria sujeita às deduções configuradas.
- Em perfis de atuação por honorário em clínica de terceiros ou hospital (`isOwnRevenue === false` ou `honorario_por_procedimento` / `honorario_fixo_recebido`), reconhece-se como receita própria **exclusivamente o honorário contratado**, separando-o do valor total cobrado pelo estabelecimento (Teste 14: paciente paga `R$ 2.000,00`, honorário `R$ 500,00` $\Rightarrow$ receita própria `R$ 500,00`).

---

## 8. Limitações Explícitas

1. Os percentuais tributários, taxas de cartão, ocupação e depreciação econômica são **parâmetros gerenciais** inseridos pelo usuário — não constituem apuração fiscal, contábil ou DRE oficial.
2. Simulações no Simulador de Negociação **não** geram lançamentos financeiros nem alteram o catálogo ou orçamentos.
3. Atualizações de insumos, fichas técnicas (versionamento `v+1`) e preços de referência no catálogo **não** alteram retroativamente snapshots aprovados nem orçamentos já emitidos/aceitos.
4. O módulo depende de persistência demonstrativa em `LocalStorage` e utiliza exclusivamente dados sintéticos nesta versão `V0.4.6`.
