# Metodologia de Estoque, Compras e Custeio — HealthTech V0.6.7 (Pacote 012)

Este documento descreve as regras operacionais, contábeis/gerenciais e matemáticas aplicadas no módulo **Estoque, Compras e Fornecedores** (`Pacote 012`, `V0.6.0` → `V0.6.7`, `schemaVersion: "2.10.0"`).

> **Aviso de escopo demonstrativo:** Este módulo tem caráter exclusivamente gerencial e demonstrativo em persistência local (`LocalStorage`). Não constitui escrituração contábil/fiscal oficial, validação junto à Anvisa, controle de medicamentos controlados/psicotrópicos, ERP hospitalar ou conformidade regulatória (LGPD/SBIS).

---

## 1. Derivação de Saldos por Livro-Razão (Ledger)
- Nenhum saldo físico é editável diretamente.
- O **Saldo Físico** (`physicalQty`) em qualquer combinação `(organizationId, productId, variantId?, locationId?, lotId?, ownership?)` é derivado exclusivamente da soma algébrica das movimentações registradas (`InventoryMovement`) com escala inteira controlada de 4 casas decimais (`QTY_SCALE = 10_000`) para evitar erros de ponto flutuante (ex.: `0,5 g`, `0,25 ml`):
  - **Entradas (+)**: `entrada_inicial`, `entrada_compra`, `entrada_transferencia`, `entrada_devolucao`, `ajuste_inventario_positivo`, `estorno_saida`.
  - **Saídas (-)**: `saida_consumo_clinico`, `saida_consumo_cirurgico`, `saida_transferencia`, `saida_perda_descarte`, `ajuste_inventario_negativo`, `estorno_entrada`.
- **Diferenciação de saldos**:
  - `physicalQty`: saldo físico efetivo no local.
  - `reservedQty`: soma das reservas ativas (`InventoryReservation` com `status = 'ativa'`).
  - `availableQty`: `max(0, physicalQty - reservedQty)`.
  - `onOrderQty`: soma das quantidades pendentes em pedidos de compra ativos (`emitido`, `enviado`, `confirmado`, `recebido_parcialmente`) convertidas para a unidade de consumo. Pedido confirmado **nunca** gera entrada física antes do recebimento efetivo (`PurchaseReceipt`).

## 2. Conversão de Unidades e Fatores
- Cada produto define `purchaseUnit`, `storageUnit` e `consumptionUnit`, com `purchaseToStorageFactor > 0` e `storageToConsumptionFactor > 0`.
- Conversão da unidade de compra para consumo:
  $$\text{qty}_{\text{consumo}} = \text{round}_4(\text{qty}_{\text{compra}} \times F_{\text{compra}\to\text{armaz}} \times F_{\text{armaz}\to\text{consumo}})$$
- Produtos com `allowFractionalConsumption = false` exigem quantidades inteiras na unidade de consumo.
- Relatórios e KPIs **jamais somam quantidades físicas de unidades incompatíveis** (ex.: unidades + gramas + mililitros); agregações de estoque exibem contagem de itens/SKUs e valoração monetária própria (`MoneyCents`).

## 3. Posse e Propriedade dos Materiais (Segregação Patrimonial)
- **Estoque Próprio** (`proprio_clinica`, `proprio_profissional`): compõe valoração patrimonial, custo médio ponderado e custo econômico de procedimentos.
- **Materiais de Terceiros** (`consignado_fornecedor`, `material_hospitalar`, `material_terceiros`): preservam saldo operacional segregado e rastreabilidade completa (`Lote ↔ Paciente/Cirurgia`), porém têm custo próprio forçado a `R$ 0,00` e **nunca** inflam o valor do estoque próprio nem o custo direto do profissional/clínica.

## 4. Rateio de Custo de Aquisição e Custeio de Consumo
- **Custo total de aquisição de um pedido de compra**:
  $$\text{Total Aquisição} = \sum \text{Produtos} - \text{Descontos} + \text{Frete} + \text{Outras Despesas} + \text{Impostos Não Recuperáveis (informados pelo usuário)}$$
- O rateio de custos acessórios entre os itens respeita o critério escolhido (`valor` ou `quantidade`) com compensação determinística de resíduo de centavos no item de maior base para garantir soma exata (`sum(allocated) === totalToAllocate`).
- **Critérios de custeio**:
  - **Custo Médio Ponderado Móvel** (`custo_medio_ponderado`, padrão para insumos fungíveis): recalculado cronologicamente a cada entrada própria:
    $$\text{CMP}_{\text{novo}} = \text{round}\left(\frac{V_{\text{anterior}} + V_{\text{entrada}}}{Q_{\text{anterior}} + Q_{\text{entrada}}}\right)$$
  - **Custo Específico** (`custo_especifico`, padrão para implantes/materiais rastreáveis): utiliza prioritariamente o custo unitário do item serializado ou do lote específico, com fallback transparente para o custo médio do produto/referência.
- **Imutabilidade de custo histórico**: cada saída grava `unitCostCents` e `totalCostCents` no momento do evento; alterações posteriores de preço de fornecedor ou novas compras jamais reescrevem o custo histórico de consumos anteriores.

## 5. Separação entre FEFO Físico e Custeio Econômico
- A sugestão **FEFO** (*First Expired, First Out*) atua exclusivamente na **ordenação operacional de lotes elegíveis** para retirada física (priorizando lotes ativos não vencidos com validade mais próxima).
- FEFO **não é confundido** com o método de custeio contábil/gerencial (Custo Médio Ponderado Móvel ou Custo Específico), que permanece explicitamente configurado por produto.
- Lotes `vencido`, `quarentena`, `interditado` ou `recall` são **bloqueados para uso operacional normal**. Se um procedimento já executado envolver divergência documental de saldo insuficiente ou lote bloqueado, o registro clínico é preservado e é criada uma **pendência administrativa de conciliação** (`InventoryConsumptionPendingItem`), sem jamais gerar saldo negativo.

## 6. Proteção contra Dupla Contagem (Aquisição × Consumo)
- **Compras / Contas a Pagar (`PayableTitle` com `isInventoryAcquisition = true`)** representam desembolso de caixa para formação de ativo em estoque (geradas somente mediante confirmação explícita do usuário e com bloqueio anti-duplicação por `purchaseOrderId`).
- **Consumo Clínico / Cirúrgico (`saida_consumo_clinico` / `saida_consumo_cirurgico`)** representa o custo econômico efetivo dos materiais utilizados no atendimento.
- Nos relatórios de rentabilidade (`ProfitabilityAndBreakEvenTab`), a aquisição de caixa e o custo econômico de consumo são exibidos separadamente, **jamais somados como custo econômico duplo do mesmo procedimento**, e variações de custo nunca alteram preços já contratados com pacientes.

## 7. Estornos, Inventário e Análise Descritiva de Consumo
- **Estorno compensatório**: movimentações concluídas nunca são apagadas; o estorno gera movimentação compensatória vinculada (`reversesMovementId`) somente após verificar que o saldo resultante não ficará negativo.
- **Inventário físico**: rascunhos (`em_contagem` / `em_revisao`) nunca alteram saldos. Na conclusão, o sistema revalida eventuais movimentações ocorridas após o snapshot e gera os ajustes justificados **uma única vez** (`adjustmentsApplied = true`).
- **Análise de consumo mensal**: estritamente descritiva (média móvel simples sobre histórico local de movimentações próprias efetivas com hipóteses explícitas e dias de cobertura estimados), sem inteligência artificial ou compra automática.
