import { calculateBasisPointsCents } from '@/src/domain/financialMath';
import { derivePayableTitleStatus } from '@/src/domain/payablesRules';
import { deriveInstallmentStatus, deriveReceivableTitleStatus } from '@/src/domain/receivablesRules';
import { addDaysToIsoDate, addMonthsToIsoDate } from '@/src/lib/date';
import { generateUuid } from '@/src/lib/uuid';
import {
  AccountTransfer,
  Budget,
  BudgetItem,
  CardSettlementRecord,
  CommissionEntry,
  CommissionRule,
  CostCenter,
  EntityId,
  FinancialAccount,
  FinancialCategory,
  FinancialMovement,
  Patient,
  PayableTitle,
  PaymentMethodConfig,
  PaymentRecord,
  ProcedureCatalogItem,
  Professional,
  ProfessionalPayout,
  ReceiptRecord,
  ReceivableInstallment,
  ReceivableTitle,
  RecurringExpenseTemplate,
  Supplier,
  TreatmentPlan,
} from '@/src/types/models';

export interface FinancialFoundationSeed {
  financialAccounts: FinancialAccount[];
  financialCategories: FinancialCategory[];
  costCenters: CostCenter[];
  paymentMethods: PaymentMethodConfig[];
}

export function createFinancialFoundationSeed(
  organizationId: EntityId,
  clinicId: EntityId,
  nowIso: string,
  todayIso?: string
): FinancialFoundationSeed {
  const cashAccountId = generateUuid();
  const bankAccountId = generateUuid();
  const digitalAccountId = generateUuid();
  const cardClearingAccountId = generateUuid();

  const refDate = todayIso ?? nowIso.slice(0, 10);
  const openingDate = addDaysToIsoDate(refDate, -30);

  const financialAccounts: FinancialAccount[] = [
    {
      id: cashAccountId,
      organizationId,
      clinicId,
      name: 'Caixa Físico Recepção (Demo)',
      type: 'caixa_fisico',
      institutionDemo: 'Cofre / Caixa Interno',
      initialBalanceCents: 85000, // R$ 850,00
      initialBalanceDate: openingDate,
      initialBalanceDateSource: 'configured',
      active: true,
      notes: 'Caixa demonstrativo para recebimentos e pequenos pagamentos em espécie.',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: bankAccountId,
      organizationId,
      clinicId,
      name: 'Conta Bancária Demo Principal',
      type: 'conta_bancaria',
      institutionDemo: 'Banco Demonstrativo S.A.',
      initialBalanceCents: 1450000, // R$ 14.500,00
      initialBalanceDate: openingDate,
      initialBalanceDateSource: 'configured',
      active: true,
      notes: 'Conta bancária fictícia principal da unidade.',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: digitalAccountId,
      organizationId,
      clinicId,
      name: 'Conta Digital PIX Demo',
      type: 'conta_digital',
      institutionDemo: 'Instituição Digital Demo',
      initialBalanceCents: 320000, // R$ 3.200,00
      initialBalanceDate: openingDate,
      initialBalanceDateSource: 'configured',
      active: true,
      notes: 'Conta fictícia utilizada para recebimentos via PIX.',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: cardClearingAccountId,
      organizationId,
      clinicId,
      name: 'Conta Liquidação Cartão Demo',
      type: 'cartao_recebimento',
      institutionDemo: 'Adquirente Simulada Demo',
      initialBalanceCents: 0,
      initialBalanceDate: openingDate,
      initialBalanceDateSource: 'configured',
      active: true,
      notes: 'Conta destino padrão para liquidação de recebíveis em cartão.',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const incomeNames: Array<{ name: string; description: string }> = [
    { name: 'Consultas', description: 'Consultas odontológicas, médicas e avaliações iniciais.' },
    { name: 'Procedimentos odontológicos', description: 'Dentística, endodontia, profilaxia e estética.' },
    { name: 'Cirurgias bucomaxilofaciais', description: 'Exodontias e cirurgias orais.' },
    { name: 'Implantodontia', description: 'Instalação de implantes e etapas protéticas.' },
    { name: 'Pediatria', description: 'Consultas pediátricas, puericultura e retornos.' },
    { name: 'Retornos / Avaliações', description: 'Reavaliações clínicas e pós-operatórios remunerados.' },
    { name: 'Outras receitas', description: 'Demais receitas operacionais da clínica.' },
  ];

  const expenseSpecs: Array<{
    name: string;
    behavior: 'fixed' | 'variable';
    description: string;
  }> = [
    { name: 'Aluguel', behavior: 'fixed', description: 'Locação do imóvel da clínica.' },
    { name: 'Condomínio / IPTU', behavior: 'fixed', description: 'Encargos condominiais e prediais.' },
    { name: 'Energia elétrica', behavior: 'fixed', description: 'Consumo mensal de energia elétrica.' },
    { name: 'Água', behavior: 'fixed', description: 'Abastecimento e saneamento.' },
    { name: 'Internet / Telefonia', behavior: 'fixed', description: 'Conectividade e linhas telefônicas.' },
    { name: 'Software / Sistemas', behavior: 'fixed', description: 'Licenças e plataformas de gestão.' },
    { name: 'Materiais odontológicos', behavior: 'variable', description: 'Insumos e descartáveis odontológicos.' },
    { name: 'Materiais médicos / pediátricos', behavior: 'variable', description: 'Insumos de atendimento clínico médico.' },
    { name: 'Laboratório protético', behavior: 'variable', description: 'Serviços externos de prótese dentária.' },
    { name: 'Implantes e componentes', behavior: 'variable', description: 'Componentes cirúrgicos e implantodônticos.' },
    { name: 'Descartáveis / Esterilização', behavior: 'variable', description: 'Materiais de biossegurança e esterilização.' },
    { name: 'Folha / Encargos administrativos', behavior: 'fixed', description: 'Despesas com equipe administrativa (demo).' },
    { name: 'Serviços contábeis / terceirizados', behavior: 'fixed', description: 'Assessoria contábil e serviços recorrentes.' },
    { name: 'Manutenção de equipamentos', behavior: 'variable', description: 'Manutenção preventiva e corretiva de consultórios.' },
    { name: 'Taxas bancárias / operadoras', behavior: 'variable', description: 'Tarifas financeiras administrativas.' },
    { name: 'Outras despesas', behavior: 'variable', description: 'Despesas operacionais diversas.' },
  ];

  const financialCategories: FinancialCategory[] = [
    ...incomeNames.map((item) => ({
      id: generateUuid(),
      organizationId,
      clinicId,
      name: item.name,
      kind: 'income' as const,
      active: true,
      isSystemDefault: true,
      description: item.description,
      createdAt: nowIso,
      updatedAt: nowIso,
    })),
    ...expenseSpecs.map((item) => ({
      id: generateUuid(),
      organizationId,
      clinicId,
      name: item.name,
      kind: 'expense' as const,
      expenseBehavior: item.behavior,
      active: true,
      isSystemDefault: true,
      description: item.description,
      createdAt: nowIso,
      updatedAt: nowIso,
    })),
  ];

  const costCenterSpecs: Array<{ code: string; name: string; description: string }> = [
    { code: 'CC-GERAL', name: 'Clínica Geral', description: 'Operação geral compartilhada da unidade.' },
    { code: 'CC-ODONTO', name: 'Odontologia Clínica', description: 'Atendimentos odontológicos clínicos.' },
    { code: 'CC-BMF', name: 'Cirurgia Bucomaxilofacial', description: 'Centro cirúrgico ambulatorial e BMF.' },
    { code: 'CC-IMP', name: 'Implantodontia', description: 'Reabilitação com implantes dentários.' },
    { code: 'CC-PED', name: 'Pediatria', description: 'Consultório e atendimentos pediátricos.' },
    { code: 'CC-ADM', name: 'Administração', description: 'Recepção, gestão e estrutura administrativa.' },
    { code: 'CC-EST', name: 'Estrutura Física', description: 'Manutenção predial, utilidades e infraestrutura.' },
  ];

  const costCenters: CostCenter[] = costCenterSpecs.map((item) => ({
    id: generateUuid(),
    organizationId,
    clinicId,
    code: item.code,
    name: item.name,
    description: item.description,
    active: true,
    futureAllocationReady: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  }));

  const paymentMethods: PaymentMethodConfig[] = [
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      name: 'Dinheiro',
      kind: 'dinheiro',
      supportsInstallments: false,
      requiresCardSettlement: false,
      defaultSettlementDays: 0,
      defaultFeeBp: 0,
      defaultAccountId: cashAccountId,
      active: true,
      isSystemDefault: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      name: 'PIX',
      kind: 'pix',
      supportsInstallments: false,
      requiresCardSettlement: false,
      defaultSettlementDays: 0,
      defaultFeeBp: 0,
      defaultAccountId: digitalAccountId,
      active: true,
      isSystemDefault: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      name: 'Cartão de débito',
      kind: 'debito',
      supportsInstallments: false,
      requiresCardSettlement: true,
      defaultSettlementDays: 1,
      defaultFeeBp: 150, // 1,50%
      defaultAccountId: cardClearingAccountId,
      active: true,
      isSystemDefault: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      name: 'Cartão de crédito à vista',
      kind: 'credito_avista',
      supportsInstallments: false,
      requiresCardSettlement: true,
      defaultSettlementDays: 30,
      defaultFeeBp: 320, // 3,20%
      defaultAccountId: cardClearingAccountId,
      active: true,
      isSystemDefault: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      name: 'Cartão de crédito parcelado',
      kind: 'credito_parcelado',
      supportsInstallments: true,
      requiresCardSettlement: true,
      defaultSettlementDays: 30,
      defaultFeeBp: 480, // 4,80%
      defaultAccountId: cardClearingAccountId,
      active: true,
      isSystemDefault: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      name: 'Transferência bancária',
      kind: 'transferencia',
      supportsInstallments: false,
      requiresCardSettlement: false,
      defaultSettlementDays: 0,
      defaultFeeBp: 0,
      defaultAccountId: bankAccountId,
      active: true,
      isSystemDefault: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      name: 'Boleto demonstrativo',
      kind: 'boleto',
      supportsInstallments: true,
      requiresCardSettlement: false,
      defaultSettlementDays: 2,
      defaultFeeBp: 0,
      defaultAccountId: bankAccountId,
      active: true,
      isSystemDefault: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      name: 'Convênio (preparo futuro)',
      kind: 'convenio_futuro',
      supportsInstallments: false,
      requiresCardSettlement: false,
      defaultSettlementDays: 30,
      defaultFeeBp: 0,
      defaultAccountId: bankAccountId,
      active: true,
      isSystemDefault: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  return {
    financialAccounts,
    financialCategories,
    costCenters,
    paymentMethods,
  };
}



export interface ReceivablesSeedResult {
  receivableTitles: ReceivableTitle[];
  receivableInstallments: ReceivableInstallment[];
  receiptRecords: ReceiptRecord[];
  cardSettlements: CardSettlementRecord[];
  financialMovements: FinancialMovement[];
}

export function createReceivablesSeed(params: {
  organizationId: EntityId;
  clinicId: EntityId;
  todayIso: string;
  nowIso: string;
  accounts: FinancialAccount[];
  categories: FinancialCategory[];
  costCenters: CostCenter[];
  paymentMethods: PaymentMethodConfig[];
  patients: Patient[];
  professionals: Professional[];
  procedures: ProcedureCatalogItem[];
}): ReceivablesSeedResult {
  const {
    organizationId,
    clinicId,
    todayIso,
    nowIso,
    accounts,
    categories,
    costCenters,
    paymentMethods,
    patients,
    professionals,
    procedures,
  } = params;

  const cashAcc = accounts.find((a) => a.type === 'caixa_fisico') ?? accounts[0];
  const bankAcc = accounts.find((a) => a.type === 'conta_bancaria') ?? accounts[0];
  const digitalAcc = accounts.find((a) => a.type === 'conta_digital') ?? bankAcc;
  const cardClearingAcc =
    accounts.find((a) => a.type === 'cartao_recebimento') ?? bankAcc;

  const catImplant =
    categories.find((c) => c.kind === 'income' && c.name.includes('Implantodontia')) ??
    categories.find((c) => c.kind === 'income')!;
  const catOdonto =
    categories.find((c) => c.kind === 'income' && c.name.includes('Procedimentos')) ?? catImplant;
  const catCirurgia =
    categories.find((c) => c.kind === 'income' && c.name.includes('Cirurgias')) ?? catImplant;
  const catPed =
    categories.find((c) => c.kind === 'income' && c.name.includes('Pediatria')) ?? catImplant;

  const ccImp = costCenters.find((cc) => cc.code === 'CC-IMP') ?? costCenters[0];
  const ccOdonto = costCenters.find((cc) => cc.code === 'CC-ODONTO') ?? costCenters[0];
  const ccBmf = costCenters.find((cc) => cc.code === 'CC-BMF') ?? costCenters[0];
  const ccPed = costCenters.find((cc) => cc.code === 'CC-PED') ?? costCenters[0];

  const pmPix = paymentMethods.find((m) => m.kind === 'pix') ?? paymentMethods[0];
  const pmDinheiro = paymentMethods.find((m) => m.kind === 'dinheiro') ?? paymentMethods[0];
  const pmDebito = paymentMethods.find((m) => m.kind === 'debito') ?? paymentMethods[0];
  const pmCredito = paymentMethods.find((m) => m.kind === 'credito_avista') ?? paymentMethods[0];

  const dentist = professionals[0];
  const pediatrician = professionals[1] ?? professionals[0];

  const p1 = patients[0];
  const p2 = patients[1] ?? patients[0];
  const p3 = patients[2] ?? patients[0];
  const p4 = patients[3] ?? patients[0];
  const p5 = patients[4] ?? patients[0];

  const procImplant = procedures.find((p) => p.code === 'OD-007');
  const procRest = procedures.find((p) => p.code === 'OD-003');
  const procSiso = procedures.find((p) => p.code === 'OD-006');
  const procPed = procedures.find((p) => p.code === 'PED-001');

  const receivableTitles: ReceivableTitle[] = [];
  const receiptRecords: ReceiptRecord[] = [];
  const cardSettlements: CardSettlementRecord[] = [];
  const financialMovements: FinancialMovement[] = [];

  // Title 1: Parcelado 3x (1ª parcela paga via PIX, 2ª e 3ª em aberto)
  if (p1) {
    const titleId = generateUuid();
    const inst1Id = generateUuid();
    const inst2Id = generateUuid();
    const inst3Id = generateUuid();
    const receiptId = generateUuid();

    const d1 = addDaysToIsoDate(todayIso, -5);
    const d2 = addDaysToIsoDate(todayIso, 25);
    const d3 = addDaysToIsoDate(todayIso, 55);

    const insts: ReceivableInstallment[] = [
      {
        id: inst1Id,
        installmentNumber: 1,
        totalInstallments: 3,
        dueDate: d1,
        amountCents: 120000,
        paidAmountCents: 120000,
        status: 'recebida',
        paidAt: d1,
      },
      {
        id: inst2Id,
        installmentNumber: 2,
        totalInstallments: 3,
        dueDate: d2,
        amountCents: 120000,
        paidAmountCents: 0,
        status: deriveInstallmentStatus({ amountCents: 120000, paidAmountCents: 0, dueDate: d2 }, false, todayIso),
      },
      {
        id: inst3Id,
        installmentNumber: 3,
        totalInstallments: 3,
        dueDate: d3,
        amountCents: 120000,
        paidAmountCents: 0,
        status: deriveInstallmentStatus({ amountCents: 120000, paidAmountCents: 0, dueDate: d3 }, false, todayIso),
      },
    ];

    receivableTitles.push({
      id: titleId,
      organizationId,
      clinicId,
      patientId: p1.id,
      professionalId: dentist?.id,
      procedureId: procImplant?.id,
      procedureNameSnapshot: procImplant?.name ?? 'Instalação de Implante Dentário',
      categoryId: catImplant.id,
      costCenterId: ccImp?.id,
      origin: 'procedimento',
      description: 'Instalação de Implante Dentário — Região 46 (Demo 3x)',
      grossAmountCents: 380000,
      discountCents: 20000,
      additionCents: 0,
      netAmountCents: 360000,
      issueDate: addDaysToIsoDate(todayIso, -7),
      competenceDate: addDaysToIsoDate(todayIso, -7),
      dueDate: d1,
      paymentMethodId: pmPix.id,
      installments: insts,
      status: deriveReceivableTitleStatus(insts, false, todayIso),
      notes: 'Parcelamento demonstrativo em 3x.',
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    receiptRecords.push({
      id: receiptId,
      organizationId,
      clinicId,
      receivableTitleId: titleId,
      installmentId: inst1Id,
      paymentMethodId: pmPix.id,
      financialAccountId: digitalAcc.id,
      receivedAt: d1,
      grossAmountCents: 120000,
      feeCents: 0,
      netAmountCents: 120000,
      isCardPendingSettlement: false,
      reversedAmountCents: 0,
      notes: 'Entrada paga via PIX (demo).',
      recordedByName: dentist?.name,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    financialMovements.push({
      id: generateUuid(),
      organizationId,
      clinicId,
      accountId: digitalAcc.id,
      direction: 'in',
      origin: 'recebimento',
      amountCents: 120000,
      occurredAt: d1,
      competenceDate: addDaysToIsoDate(todayIso, -7),
      categoryId: catImplant.id,
      costCenterId: ccImp?.id,
      patientId: p1.id,
      professionalId: dentist?.id,
      paymentMethodId: pmPix.id,
      sourceType: 'receipt',
      sourceId: receiptId,
      description: 'Recebimento 1/3 — Instalação de Implante Dentário (Demo)',
      isTransfer: false,
      isReversal: false,
      affectsOperationalResult: true,
      recordedByName: dentist?.name,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  // Title 2: Recebimento parcial em dinheiro (R$ 450 total, R$ 200 recebido, R$ 250 pendente)
  if (p3) {
    const titleId = generateUuid();
    const instId = generateUuid();
    const receiptId = generateUuid();
    const dDue = addDaysToIsoDate(todayIso, 4);
    const dRec = addDaysToIsoDate(todayIso, -2);

    const insts: ReceivableInstallment[] = [
      {
        id: instId,
        installmentNumber: 1,
        totalInstallments: 1,
        dueDate: dDue,
        amountCents: 45000,
        paidAmountCents: 20000,
        status: 'parcial',
      },
    ];

    receivableTitles.push({
      id: titleId,
      organizationId,
      clinicId,
      patientId: p3.id,
      professionalId: dentist?.id,
      procedureId: procRest?.id,
      procedureNameSnapshot: procRest?.name ?? 'Restauração em Resina Composta',
      categoryId: catOdonto.id,
      costCenterId: ccOdonto?.id,
      origin: 'atendimento',
      description: 'Restauração em Resina Composta (recebimento parcial demo)',
      grossAmountCents: 45000,
      discountCents: 0,
      additionCents: 0,
      netAmountCents: 45000,
      issueDate: dRec,
      competenceDate: dRec,
      dueDate: dDue,
      paymentMethodId: pmDinheiro.id,
      installments: insts,
      status: 'parcial',
      notes: 'Sinal recebido em dinheiro; saldo restante programado.',
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    receiptRecords.push({
      id: receiptId,
      organizationId,
      clinicId,
      receivableTitleId: titleId,
      installmentId: instId,
      paymentMethodId: pmDinheiro.id,
      financialAccountId: cashAcc.id,
      receivedAt: dRec,
      grossAmountCents: 20000,
      feeCents: 0,
      netAmountCents: 20000,
      isCardPendingSettlement: false,
      reversedAmountCents: 0,
      notes: 'Pagamento parcial em espécie.',
      recordedByName: dentist?.name,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    financialMovements.push({
      id: generateUuid(),
      organizationId,
      clinicId,
      accountId: cashAcc.id,
      direction: 'in',
      origin: 'recebimento',
      amountCents: 20000,
      occurredAt: dRec,
      competenceDate: dRec,
      categoryId: catOdonto.id,
      costCenterId: ccOdonto?.id,
      patientId: p3.id,
      professionalId: dentist?.id,
      paymentMethodId: pmDinheiro.id,
      sourceType: 'receipt',
      sourceId: receiptId,
      description: 'Recebimento parcial — Restauração em Resina Composta',
      isTransfer: false,
      isReversal: false,
      affectsOperationalResult: true,
      recordedByName: dentist?.name,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  // Title 3: Vencido (18 dias de atraso) para aging <= 30 dias
  if (p4) {
    const titleId = generateUuid();
    const dDue = addDaysToIsoDate(todayIso, -18);
    const insts: ReceivableInstallment[] = [
      {
        id: generateUuid(),
        installmentNumber: 1,
        totalInstallments: 1,
        dueDate: dDue,
        amountCents: 85000,
        paidAmountCents: 0,
        status: 'vencida',
      },
    ];
    receivableTitles.push({
      id: titleId,
      organizationId,
      clinicId,
      patientId: p4.id,
      professionalId: dentist?.id,
      procedureId: procSiso?.id,
      procedureNameSnapshot: procSiso?.name ?? 'Exodontia de Terceiro Molar',
      categoryId: catCirurgia.id,
      costCenterId: ccBmf?.id,
      origin: 'procedimento',
      description: 'Exodontia de Terceiro Molar — título em atraso (demo)',
      grossAmountCents: 85000,
      discountCents: 0,
      additionCents: 0,
      netAmountCents: 85000,
      issueDate: addDaysToIsoDate(todayIso, -25),
      competenceDate: addDaysToIsoDate(todayIso, -25),
      dueDate: dDue,
      installments: insts,
      status: 'vencida',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  // Title 4: Vencido (45 dias de atraso) para aging 31-60 dias
  if (p2) {
    const titleId = generateUuid();
    const dDue = addDaysToIsoDate(todayIso, -45);
    const insts: ReceivableInstallment[] = [
      {
        id: generateUuid(),
        installmentNumber: 1,
        totalInstallments: 1,
        dueDate: dDue,
        amountCents: 32000,
        paidAmountCents: 0,
        status: 'vencida',
      },
    ];
    receivableTitles.push({
      id: titleId,
      organizationId,
      clinicId,
      patientId: p2.id,
      professionalId: pediatrician?.id,
      procedureId: procPed?.id,
      procedureNameSnapshot: procPed?.name ?? 'Consulta Pediátrica de Rotina',
      categoryId: catPed.id,
      costCenterId: ccPed?.id,
      origin: 'atendimento',
      description: 'Consulta Pediátrica de Rotina — pendência 45d (demo)',
      grossAmountCents: 32000,
      discountCents: 0,
      additionCents: 0,
      netAmountCents: 32000,
      issueDate: addDaysToIsoDate(todayIso, -50),
      competenceDate: addDaysToIsoDate(todayIso, -50),
      dueDate: dDue,
      financialResponsibleName: p2.guardianName ?? 'Responsável Demo',
      installments: insts,
      status: 'vencida',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  // Title 5: Recebimento em cartão de crédito com liquidação PENDENTE (não creditado no banco ainda!)
  if (p5) {
    const titleId = generateUuid();
    const instId = generateUuid();
    const receiptId = generateUuid();
    const settlementId = generateUuid();
    const dTx = addDaysToIsoDate(todayIso, -3);
    const dExpected = addDaysToIsoDate(dTx, pmCredito.defaultSettlementDays || 30);
    const gross = 60000; // R$ 600,00
    const feeBp = pmCredito.defaultFeeBp || 320;
    const feeCents = calculateBasisPointsCents(gross, feeBp);
    const netExpected = gross - feeCents;

    const insts: ReceivableInstallment[] = [
      {
        id: instId,
        installmentNumber: 1,
        totalInstallments: 1,
        dueDate: dTx,
        amountCents: gross,
        paidAmountCents: gross,
        status: 'recebida',
        paidAt: dTx,
      },
    ];

    receivableTitles.push({
      id: titleId,
      organizationId,
      clinicId,
      patientId: p5.id,
      professionalId: dentist?.id,
      categoryId: catOdonto.id,
      costCenterId: ccOdonto?.id,
      origin: 'manual',
      description: 'Tratamento odontológico recebido no cartão (aguardando liquidação)',
      grossAmountCents: gross,
      discountCents: 0,
      additionCents: 0,
      netAmountCents: gross,
      issueDate: dTx,
      competenceDate: dTx,
      dueDate: dTx,
      paymentMethodId: pmCredito.id,
      installments: insts,
      status: 'recebida',
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    receiptRecords.push({
      id: receiptId,
      organizationId,
      clinicId,
      receivableTitleId: titleId,
      installmentId: instId,
      paymentMethodId: pmCredito.id,
      financialAccountId: cardClearingAcc.id,
      receivedAt: dTx,
      grossAmountCents: gross,
      feeCents,
      netAmountCents: netExpected,
      isCardPendingSettlement: true,
      cardSettlementId: settlementId,
      reversedAmountCents: 0,
      notes: 'Passado na maquininha demo — aguardando liquidação na conta destino.',
      recordedByName: dentist?.name,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    cardSettlements.push({
      id: settlementId,
      organizationId,
      clinicId,
      receiptRecordId: receiptId,
      receivableTitleId: titleId,
      installmentId: instId,
      paymentMethodId: pmCredito.id,
      destinationAccountId: bankAcc.id,
      transactionDate: dTx,
      expectedSettlementDate: dExpected,
      grossAmountCents: gross,
      operatorFeeBp: feeBp,
      operatorFeeCents: feeCents,
      expectedNetAmountCents: netExpected,
      status: 'pendente',
      notes: 'Liquidação futura prevista — ainda não disponível no saldo bancário.',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  // Title 6: Cartão de débito JÁ liquidado (demonstra taxa descontada apenas 1 vez)
  if (p2) {
    const titleId = generateUuid();
    const instId = generateUuid();
    const receiptId = generateUuid();
    const settlementId = generateUuid();
    const dTx = addDaysToIsoDate(todayIso, -4);
    const dSettled = addDaysToIsoDate(todayIso, -3);
    const gross = 35000;
    const feeBp = pmDebito.defaultFeeBp || 150;
    const feeCents = calculateBasisPointsCents(gross, feeBp);
    const netSettled = gross - feeCents;

    receivableTitles.push({
      id: titleId,
      organizationId,
      clinicId,
      patientId: p2.id,
      professionalId: pediatrician?.id,
      categoryId: catPed.id,
      costCenterId: ccPed?.id,
      origin: 'atendimento',
      description: 'Consulta de Puericultura — débito liquidado (demo)',
      grossAmountCents: gross,
      discountCents: 0,
      additionCents: 0,
      netAmountCents: gross,
      issueDate: dTx,
      competenceDate: dTx,
      dueDate: dTx,
      paymentMethodId: pmDebito.id,
      installments: [
        {
          id: instId,
          installmentNumber: 1,
          totalInstallments: 1,
          dueDate: dTx,
          amountCents: gross,
          paidAmountCents: gross,
          status: 'recebida',
          paidAt: dTx,
        },
      ],
      status: 'recebida',
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    receiptRecords.push({
      id: receiptId,
      organizationId,
      clinicId,
      receivableTitleId: titleId,
      installmentId: instId,
      paymentMethodId: pmDebito.id,
      financialAccountId: cardClearingAcc.id,
      receivedAt: dTx,
      grossAmountCents: gross,
      feeCents,
      netAmountCents: netSettled,
      isCardPendingSettlement: false,
      cardSettlementId: settlementId,
      reversedAmountCents: 0,
      recordedByName: pediatrician?.name,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    cardSettlements.push({
      id: settlementId,
      organizationId,
      clinicId,
      receiptRecordId: receiptId,
      receivableTitleId: titleId,
      installmentId: instId,
      paymentMethodId: pmDebito.id,
      destinationAccountId: bankAcc.id,
      transactionDate: dTx,
      expectedSettlementDate: dSettled,
      actualSettlementDate: dSettled,
      grossAmountCents: gross,
      operatorFeeBp: feeBp,
      operatorFeeCents: feeCents,
      expectedNetAmountCents: netSettled,
      settledNetAmountCents: netSettled,
      status: 'liquidada',
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    financialMovements.push({
      id: generateUuid(),
      organizationId,
      clinicId,
      accountId: bankAcc.id,
      direction: 'in',
      origin: 'liquidacao_cartao',
      amountCents: netSettled,
      occurredAt: dSettled,
      competenceDate: dTx,
      categoryId: catPed.id,
      costCenterId: ccPed?.id,
      patientId: p2.id,
      professionalId: pediatrician?.id,
      paymentMethodId: pmDebito.id,
      sourceType: 'card_settlement',
      sourceId: settlementId,
      description: 'Liquidação de cartão (débito) — valor líquido creditado',
      isTransfer: false,
      isReversal: false,
      affectsOperationalResult: true,
      recordedByName: pediatrician?.name,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  return {
    receivableTitles,
    receivableInstallments: receivableTitles.flatMap((t) => t.installments),
    receiptRecords,
    cardSettlements,
    financialMovements,
  };
}



export interface PayablesSeedResult {
  suppliers: Supplier[];
  payableTitles: PayableTitle[];
  paymentRecords: PaymentRecord[];
  recurringExpenseTemplates: RecurringExpenseTemplate[];
  financialMovements: FinancialMovement[];
}

export function createPayablesSeed(params: {
  organizationId: EntityId;
  clinicId: EntityId;
  todayIso: string;
  nowIso: string;
  accounts: FinancialAccount[];
  categories: FinancialCategory[];
  costCenters: CostCenter[];
  paymentMethods: PaymentMethodConfig[];
}): PayablesSeedResult {
  const {
    organizationId,
    clinicId,
    todayIso,
    nowIso,
    accounts,
    categories,
    costCenters,
    paymentMethods,
  } = params;

  const bankAcc = accounts.find((a) => a.type === 'conta_bancaria') ?? accounts[0];
  const digitalAcc = accounts.find((a) => a.type === 'conta_digital') ?? bankAcc;

  const expCats = categories.filter((c) => c.kind === 'expense');
  const catAluguel = expCats.find((c) => c.name === 'Aluguel') ?? expCats[0];
  const catEnergia = expCats.find((c) => c.name.includes('Energia')) ?? expCats[0];
  const catSoftware = expCats.find((c) => c.name.includes('Software')) ?? expCats[0];
  const catMateriais = expCats.find((c) => c.name.includes('Materiais odontológicos')) ?? expCats[0];
  const catLab = expCats.find((c) => c.name.includes('Laboratório')) ?? expCats[0];

  const ccAdm = costCenters.find((cc) => cc.code === 'CC-ADM') ?? costCenters[0];
  const ccEst = costCenters.find((cc) => cc.code === 'CC-EST') ?? costCenters[0];
  const ccOdonto = costCenters.find((cc) => cc.code === 'CC-ODONTO') ?? costCenters[0];
  const ccImp = costCenters.find((cc) => cc.code === 'CC-IMP') ?? costCenters[0];

  const pmPix = paymentMethods.find((m) => m.kind === 'pix') ?? paymentMethods[0];
  const pmTransf = paymentMethods.find((m) => m.kind === 'transferencia') ?? pmPix;
  const pmBoleto = paymentMethods.find((m) => m.kind === 'boleto') ?? pmPix;

  const supImovelId = generateUuid();
  const supDentalId = generateUuid();
  const supLabId = generateUuid();
  const supUtilId = generateUuid();

  const suppliers: Supplier[] = [
    {
      id: supImovelId,
      organizationId,
      clinicId,
      name: 'Imobiliária Demo Centro Comercial',
      categoryHint: 'Locação predial',
      documentDemo: '00.000.001/0001-00 (demo)',
      phone: '(82) 3000-0201',
      email: 'locacao-demo@example.com',
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: supDentalId,
      organizationId,
      clinicId,
      name: 'Dental Suprimentos Demo Ltda',
      categoryHint: 'Materiais odontológicos e descartáveis',
      documentDemo: '00.000.002/0001-00 (demo)',
      phone: '(82) 3000-0202',
      email: 'suprimentos-demo@example.com',
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: supLabId,
      organizationId,
      clinicId,
      name: 'Laboratório Prótese Horizonte Demo',
      categoryHint: 'Prótese dentária e coroas',
      documentDemo: '00.000.003/0001-00 (demo)',
      phone: '(82) 3000-0203',
      email: 'protese-demo@example.com',
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: supUtilId,
      organizationId,
      clinicId,
      name: 'Concessionária Energia Demo',
      categoryHint: 'Energia elétrica',
      documentDemo: '00.000.004/0001-00 (demo)',
      phone: '(82) 3000-0204',
      email: 'energia-demo@example.com',
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const tplRentId = generateUuid();
  const tplSoftId = generateUuid();
  const rentStart = `${todayIso.slice(0, 7)}-05`;

  const recurringExpenseTemplates: RecurringExpenseTemplate[] = [
    {
      id: tplRentId,
      organizationId,
      clinicId,
      description: 'Aluguel Unidade Clínica Demo',
      supplierId: supImovelId,
      categoryId: catAluguel.id,
      costCenterId: ccEst?.id,
      expenseBehavior: 'fixed',
      amountCents: 420000, // R$ 4.200,00
      frequency: 'monthly',
      startDate: rentStart,
      maxOccurrences: 12,
      active: true,
      notes: 'Contrato demonstrativo anual (12 ocorrências).',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: tplSoftId,
      organizationId,
      clinicId,
      description: 'Licença Sistema Clínico Demo',
      categoryId: catSoftware.id,
      costCenterId: ccAdm?.id,
      expenseBehavior: 'fixed',
      amountCents: 39000, // R$ 390,00
      frequency: 'monthly',
      startDate: `${todayIso.slice(0, 7)}-10`,
      maxOccurrences: 6,
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const payableTitles: PayableTitle[] = [];
  const paymentRecords: PaymentRecord[] = [];
  const financialMovements: FinancialMovement[] = [];

  // Payable 1: Aluguel do mês atual já pago (via transferência)
  {
    const payableId = generateUuid();
    const paymentId = generateUuid();
    const dDue = rentStart;
    const dPaid = addDaysToIsoDate(todayIso, -4);
    const paidTitle: PayableTitle = {
      id: payableId,
      organizationId,
      clinicId,
      supplierId: supImovelId,
      supplierNameSnapshot: 'Imobiliária Demo Centro Comercial',
      categoryId: catAluguel.id,
      costCenterId: ccEst?.id,
      expenseBehavior: 'fixed',
      description: 'Aluguel Unidade Clínica Demo (mês corrente)',
      amountCents: 420000,
      issueDate: addDaysToIsoDate(dDue, -10),
      competenceDate: dDue,
      dueDate: dDue,
      paidAmountCents: 420000,
      status: 'paga',
      recurringTemplateId: tplRentId,
      recurringOccurrenceKey: `${tplRentId}:${dDue}`,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    payableTitles.push(paidTitle);

    paymentRecords.push({
      id: paymentId,
      organizationId,
      clinicId,
      payableTitleId: payableId,
      paymentMethodId: pmTransf.id,
      financialAccountId: bankAcc.id,
      paidAt: dPaid,
      principalPaidCents: 420000,
      interestCents: 0,
      fineCents: 0,
      discountCents: 0,
      totalOutflowCents: 420000,
      reversedAmountCents: 0,
      notes: 'Transferência mensal demonstrativa.',
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    financialMovements.push({
      id: generateUuid(),
      organizationId,
      clinicId,
      accountId: bankAcc.id,
      direction: 'out',
      origin: 'pagamento',
      amountCents: 420000,
      occurredAt: dPaid,
      competenceDate: dDue,
      categoryId: catAluguel.id,
      costCenterId: ccEst?.id,
      paymentMethodId: pmTransf.id,
      sourceType: 'payment',
      sourceId: paymentId,
      description: 'Pagamento — Aluguel Unidade Clínica Demo',
      isTransfer: false,
      isReversal: false,
      affectsOperationalResult: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  // Payable 2: Materiais odontológicos (em aberto futuro)
  {
    const dDue = addDaysToIsoDate(todayIso, 6);
    const title: PayableTitle = {
      id: generateUuid(),
      organizationId,
      clinicId,
      supplierId: supDentalId,
      supplierNameSnapshot: 'Dental Suprimentos Demo Ltda',
      categoryId: catMateriais.id,
      costCenterId: ccOdonto?.id,
      expenseBehavior: 'variable',
      description: 'Reposição de resinas, luvas e anestésicos (demo)',
      amountCents: 148000, // R$ 1.480,00
      issueDate: addDaysToIsoDate(todayIso, -3),
      competenceDate: addDaysToIsoDate(todayIso, -3),
      dueDate: dDue,
      paidAmountCents: 0,
      status: derivePayableTitleStatus(
        { amountCents: 148000, paidAmountCents: 0, dueDate: dDue },
        todayIso
      ),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    payableTitles.push(title);
  }

  // Payable 3: Laboratório protético (parcialmente pago via PIX)
  {
    const payableId = generateUuid();
    const paymentId = generateUuid();
    const dDue = addDaysToIsoDate(todayIso, 10);
    const dPaid = addDaysToIsoDate(todayIso, -1);
    payableTitles.push({
      id: payableId,
      organizationId,
      clinicId,
      supplierId: supLabId,
      supplierNameSnapshot: 'Laboratório Prótese Horizonte Demo',
      categoryId: catLab.id,
      costCenterId: ccImp?.id,
      expenseBehavior: 'variable',
      description: 'Confecção de coroa sobre implante (demo)',
      amountCents: 95000,
      issueDate: addDaysToIsoDate(todayIso, -5),
      competenceDate: addDaysToIsoDate(todayIso, -5),
      dueDate: dDue,
      paidAmountCents: 45000,
      status: 'parcial',
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    paymentRecords.push({
      id: paymentId,
      organizationId,
      clinicId,
      payableTitleId: payableId,
      paymentMethodId: pmPix.id,
      financialAccountId: digitalAcc.id,
      paidAt: dPaid,
      principalPaidCents: 45000,
      interestCents: 0,
      fineCents: 0,
      discountCents: 0,
      totalOutflowCents: 45000,
      reversedAmountCents: 0,
      notes: 'Sinal ao laboratório protético.',
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    financialMovements.push({
      id: generateUuid(),
      organizationId,
      clinicId,
      accountId: digitalAcc.id,
      direction: 'out',
      origin: 'pagamento',
      amountCents: 45000,
      occurredAt: dPaid,
      competenceDate: addDaysToIsoDate(todayIso, -5),
      categoryId: catLab.id,
      costCenterId: ccImp?.id,
      paymentMethodId: pmPix.id,
      sourceType: 'payment',
      sourceId: paymentId,
      description: 'Pagamento parcial — Laboratório Prótese Horizonte Demo',
      isTransfer: false,
      isReversal: false,
      affectsOperationalResult: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  // Payable 4: Energia elétrica vencida (5 dias de atraso)
  {
    const dDue = addDaysToIsoDate(todayIso, -5);
    payableTitles.push({
      id: generateUuid(),
      organizationId,
      clinicId,
      supplierId: supUtilId,
      supplierNameSnapshot: 'Concessionária Energia Demo',
      categoryId: catEnergia.id,
      costCenterId: ccEst?.id,
      expenseBehavior: 'fixed',
      description: 'Fatura Energia Elétrica — Unidade Demo',
      amountCents: 68500,
      issueDate: addDaysToIsoDate(todayIso, -20),
      competenceDate: addMonthsToIsoDate(todayIso, -1),
      dueDate: dDue,
      paidAmountCents: 0,
      status: 'vencida',
      notes: 'Boleto demonstrativo vencido para teste de juros/multa.',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  // Also ensure pmBoleto is referenced cleanly in notes/seed if needed
  void pmBoleto;

  return {
    suppliers,
    payableTitles,
    paymentRecords,
    recurringExpenseTemplates,
    financialMovements,
  };
}



export interface CashFlowSeedResult {
  accountTransfers: AccountTransfer[];
  financialMovements: FinancialMovement[];
}

export function createCashFlowSeed(params: {
  organizationId: EntityId;
  clinicId: EntityId;
  todayIso: string;
  nowIso: string;
  accounts: FinancialAccount[];
}): CashFlowSeedResult {
  const { organizationId, clinicId, todayIso, nowIso, accounts } = params;
  const cashAcc = accounts.find((a) => a.type === 'caixa_fisico') ?? accounts[0];
  const bankAcc = accounts.find((a) => a.type === 'conta_bancaria') ?? accounts[1] ?? cashAcc;

  if (!cashAcc || !bankAcc || cashAcc.id === bankAcc.id) {
    return { accountTransfers: [], financialMovements: [] };
  }

  const transferId = generateUuid();
  const transferDate = addDaysToIsoDate(todayIso, -1);
  const amountCents = 15000; // R$ 150,00 sangria de caixa para banco (demo)

  const accountTransfers: AccountTransfer[] = [
    {
      id: transferId,
      organizationId,
      clinicId,
      sourceAccountId: cashAcc.id,
      destinationAccountId: bankAcc.id,
      amountCents,
      transferDate,
      description: 'Depósito de sangria do caixa físico para conta bancária (demo)',
      notes: 'Transferência interna: não altera o caixa consolidado nem o resultado operacional.',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const financialMovements: FinancialMovement[] = [
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      accountId: cashAcc.id,
      direction: 'out',
      origin: 'transferencia_saida',
      amountCents,
      occurredAt: transferDate,
      sourceType: 'account_transfer',
      sourceId: transferId,
      description: `Transferência para ${bankAcc.name}`,
      isTransfer: true,
      isReversal: false,
      affectsOperationalResult: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      accountId: bankAcc.id,
      direction: 'in',
      origin: 'transferencia_entrada',
      amountCents,
      occurredAt: transferDate,
      sourceType: 'account_transfer',
      sourceId: transferId,
      description: `Transferência recebida de ${cashAcc.name}`,
      isTransfer: true,
      isReversal: false,
      affectsOperationalResult: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  return {
    accountTransfers,
    financialMovements,
  };
}



export interface BudgetsSeedResult {
  budgets: Budget[];
  linkedReceivableTitles: ReceivableTitle[];
  linkedReceivableInstallments: ReceivableInstallment[];
}

export function createBudgetsSeed(params: {
  organizationId: EntityId;
  clinicId: EntityId;
  todayIso: string;
  nowIso: string;
  patients: Patient[];
  professionals: Professional[];
  procedures: ProcedureCatalogItem[];
  treatmentPlans?: TreatmentPlan[];
  categories: FinancialCategory[];
  costCenters: CostCenter[];
  paymentMethods: PaymentMethodConfig[];
}): BudgetsSeedResult {
  const {
    organizationId,
    clinicId,
    todayIso,
    nowIso,
    patients,
    professionals,
    procedures,
    treatmentPlans = [],
    categories,
    costCenters,
    paymentMethods,
  } = params;

  const p1 = patients[0];
  const p3 = patients[2] ?? patients[0];
  const p6 = patients[5] ?? patients[1] ?? patients[0];
  if (!p1) {
    return { budgets: [], linkedReceivableTitles: [], linkedReceivableInstallments: [] };
  }

  const dentist = professionals.find((p) => p.category.toLowerCase().includes('dent')) ?? professionals[0];
  const pediatrician = professionals.find((p) => p.specialty.toLowerCase().includes('pediat')) ?? professionals[0];

  const procImplant = procedures.find((pr) => pr.code === 'OD-007') ?? procedures[0];
  const procAval = procedures.find((pr) => pr.code === 'OD-001') ?? procedures[0];
  const procRest = procedures.find((pr) => pr.code === 'OD-003') ?? procedures[0];
  const procPed = procedures.find((pr) => pr.code === 'PED-001') ?? procedures[1] ?? procedures[0];

  const catOdonto =
    categories.find((c) => c.kind === 'income' && c.name.includes('Odontol')) ??
    categories.find((c) => c.kind === 'income');
  const ccImp = costCenters.find((c) => c.code === 'CC-IMP') ?? costCenters[0];
  const pmPix = paymentMethods.find((m) => m.kind === 'pix') ?? paymentMethods[0];

  const budgets: Budget[] = [];
  const linkedReceivableTitles: ReceivableTitle[] = [];
  const linkedReceivableInstallments: ReceivableInstallment[] = [];

  // Budget 1 (ORC-0001): Aceito e já convertido em título a receber (2 parcelas futuras)
  if (p6 && dentist && catOdonto) {
    const budgetId = generateUuid();
    const titleId = generateUuid();
    const items: BudgetItem[] = [
      {
        id: generateUuid(),
        procedureId: procAval?.id,
        procedureCodeSnapshot: procAval?.code ?? 'OD-001',
        nameSnapshot: procAval?.name ?? 'Avaliação Odontológica Inicial',
        specialtySnapshot: procAval?.specialty ?? 'Odontologia Clínica',
        quantity: 1,
        unitPriceCents: 22000,
        discountCents: 0,
        totalCents: 22000,
      },
      {
        id: generateUuid(),
        procedureId: procRest?.id,
        procedureCodeSnapshot: procRest?.code ?? 'OD-003',
        nameSnapshot: procRest?.name ?? 'Restauração em Resina Composta',
        specialtySnapshot: procRest?.specialty ?? 'Odontologia Clínica',
        quantity: 2,
        unitPriceCents: 38000,
        discountCents: 6000,
        totalCents: 70000,
        notes: 'Duas faces estéticas (valor demonstrativo).',
      },
    ];

    const subtotalCents = 22000 + 76000;
    const itemDiscountsTotalCents = 6000;
    const globalDiscountCents = 2000;
    const netTotalCents = subtotalCents - itemDiscountsTotalCents - globalDiscountCents; // 90000

    const dIssue = addDaysToIsoDate(todayIso, -5);
    const d1 = addDaysToIsoDate(todayIso, 10);
    const d2 = addDaysToIsoDate(todayIso, 40);

    const insts: ReceivableInstallment[] = [
      {
        id: generateUuid(),
        installmentNumber: 1,
        totalInstallments: 2,
        dueDate: d1,
        amountCents: 45000,
        paidAmountCents: 0,
        status: 'aberto',
      },
      {
        id: generateUuid(),
        installmentNumber: 2,
        totalInstallments: 2,
        dueDate: d2,
        amountCents: 45000,
        paidAmountCents: 0,
        status: 'aberto',
      },
    ];

    budgets.push({
      id: budgetId,
      organizationId,
      clinicId,
      code: 'ORC-0001',
      patientId: p6.id,
      professionalId: dentist.id,
      title: 'Reabilitação Estética Anterior (Demo)',
      status: 'aceito',
      issueDate: dIssue,
      validUntil: addDaysToIsoDate(todayIso, 25),
      items,
      subtotalCents,
      itemDiscountsTotalCents,
      globalDiscountCents,
      netTotalCents,
      suggestedPaymentSummary: '2x de R$ 450,00 via PIX ou cartão (sem juros demo)',
      notes: 'Orçamento demonstrativo já convertido em conta a receber.',
      acceptedAt: nowIso,
      convertedReceivableTitleId: titleId,
      convertedAt: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    linkedReceivableTitles.push({
      id: titleId,
      organizationId,
      clinicId,
      patientId: p6.id,
      professionalId: dentist.id,
      budgetId,
      categoryId: catOdonto.id,
      costCenterId: ccImp?.id,
      origin: 'orcamento',
      description: 'Orçamento ORC-0001 — Reabilitação Estética Anterior (Demo)',
      grossAmountCents: subtotalCents,
      discountCents: itemDiscountsTotalCents + globalDiscountCents,
      additionCents: 0,
      netAmountCents: netTotalCents,
      issueDate: dIssue,
      competenceDate: dIssue,
      dueDate: d1,
      paymentMethodId: pmPix?.id,
      installments: insts,
      status: 'aberto',
      notes: 'Título demonstrativo originado da conversão do orçamento ORC-0001.',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    linkedReceivableInstallments.push(...insts);
  }

  // Budget 2 (ORC-0002): Apresentado — pronto para aceitação e conversão manual na UI
  if (p3 && dentist) {
    const items: BudgetItem[] = [
      {
        id: generateUuid(),
        procedureId: procImplant?.id,
        procedureCodeSnapshot: procImplant?.code ?? 'OD-007',
        nameSnapshot: procImplant?.name ?? 'Instalação de Implante Dentário',
        specialtySnapshot: procImplant?.specialty ?? 'Cirurgia Oral',
        quantity: 1,
        unitPriceCents: 280000,
        discountCents: 0,
        totalCents: 280000,
      },
      {
        id: generateUuid(),
        procedureCodeSnapshot: 'PROT-DEMO',
        nameSnapshot: 'Coroa Provisória sobre Implante (Item livre demo)',
        specialtySnapshot: 'Implantodontia',
        quantity: 1,
        unitPriceCents: 65000,
        discountCents: 5000,
        totalCents: 60000,
      },
    ];
    const subtotalCents = 345000;
    const itemDiscountsTotalCents = 5000;
    const globalDiscountCents = 10000;
    const netTotalCents = 330000;

    budgets.push({
      id: generateUuid(),
      organizationId,
      clinicId,
      code: 'ORC-0002',
      patientId: p3.id,
      professionalId: dentist.id,
      title: 'Planejamento Implantodontia Unitário (Demo)',
      status: 'apresentado',
      issueDate: addDaysToIsoDate(todayIso, -2),
      validUntil: addDaysToIsoDate(todayIso, 28),
      items,
      subtotalCents,
      itemDiscountsTotalCents,
      globalDiscountCents,
      netTotalCents,
      suggestedPaymentSummary: 'Entrada de R$ 1.300,00 + 4x mensais de R$ 500,00',
      notes: 'Aguardando retorno do paciente para conversão em contas a receber.',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  // Budget 3 (ORC-0003): Rascunho vinculado a plano de tratamento (quando houver) ou paciente p1
  const linkedPlan = treatmentPlans.find((tp) => tp.patientId === p1.id) ?? treatmentPlans[0];
  const pForDraft = linkedPlan
    ? patients.find((pt) => pt.id === linkedPlan.patientId) ?? p1
    : p1;
  const profForDraft =
    (linkedPlan
      ? professionals.find((pr) => pr.id === linkedPlan.responsibleProfessionalId)
      : undefined) ??
    pediatrician ??
    dentist;

  if (pForDraft && profForDraft) {
    const items: BudgetItem[] = [
      {
        id: generateUuid(),
        procedureId: procPed?.id,
        procedureCodeSnapshot: procPed?.code ?? 'PED-001',
        nameSnapshot: procPed?.name ?? 'Consulta Pediátrica de Rotina',
        specialtySnapshot: procPed?.specialty ?? 'Pediatria',
        quantity: 2,
        unitPriceCents: 28000,
        discountCents: 0,
        totalCents: 56000,
        notes: 'Pacote demonstrativo de acompanhamento semestral.',
      },
    ];
    budgets.push({
      id: generateUuid(),
      organizationId,
      clinicId,
      code: 'ORC-0003',
      patientId: pForDraft.id,
      professionalId: profForDraft.id,
      treatmentPlanId: linkedPlan?.id,
      title: linkedPlan
        ? `Orçamento — ${linkedPlan.title}`
        : 'Programa Preventivo de Acompanhamento (Demo)',
      status: 'rascunho',
      issueDate: todayIso,
      validUntil: addDaysToIsoDate(todayIso, 15),
      items,
      subtotalCents: 56000,
      itemDiscountsTotalCents: 0,
      globalDiscountCents: 0,
      netTotalCents: 56000,
      suggestedPaymentSummary: 'À vista no PIX ou 2x de R$ 280,00',
      notes: 'Rascunho demonstrativo editável.',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  return {
    budgets,
    linkedReceivableTitles,
    linkedReceivableInstallments,
  };
}

export interface CommissionsSeedResult {
  commissionRules: CommissionRule[];
  commissionEntries: CommissionEntry[];
  professionalPayouts: ProfessionalPayout[];
  financialMovements: FinancialMovement[];
}

export function createCommissionsSeed(params: {
  organizationId: EntityId;
  clinicId: EntityId;
  todayIso: string;
  nowIso: string;
  professionals: Professional[];
  procedures: ProcedureCatalogItem[];
  patients: Patient[];
  accounts: FinancialAccount[];
  paymentMethods: PaymentMethodConfig[];
  categories: FinancialCategory[];
}): CommissionsSeedResult {
  const {
    organizationId,
    clinicId,
    todayIso,
    nowIso,
    professionals,
    procedures,
    patients,
    accounts,
    paymentMethods,
    categories,
  } = params;

  const dentist =
    professionals.find((p) => p.category.toLowerCase().includes('dent')) ?? professionals[0];
  const pediatrician =
    professionals.find((p) => p.specialty.toLowerCase().includes('pediat')) ??
    professionals[1] ??
    dentist;
  if (!dentist) {
    return {
      commissionRules: [],
      commissionEntries: [],
      professionalPayouts: [],
      financialMovements: [],
    };
  }

  const procImplant = procedures.find((p) => p.code === 'OD-007');
  const procRest = procedures.find((p) => p.code === 'OD-003') ?? procedures[0];
  const procPed = procedures.find((p) => p.code === 'PED-001') ?? procedures[0];

  const bankAcc = accounts.find((a) => a.type === 'conta_bancaria') ?? accounts[0];
  const pmPix = paymentMethods.find((m) => m.kind === 'pix') ?? paymentMethods[0];
  const catRepasse =
    categories.find((c) => c.kind === 'expense' && c.name.toLowerCase().includes('repasse')) ??
    categories.find((c) => c.kind === 'expense');

  const ruleDentistGeneralId = generateUuid();
  const ruleDentistImplantId = generateUuid();
  const rulePedGeneralId = generateUuid();

  const commissionRules: CommissionRule[] = [
    {
      id: ruleDentistGeneralId,
      organizationId,
      clinicId,
      professionalId: dentist.id,
      modality: 'percentage_bp',
      percentageBp: 3500, // 35,00%
      calculationBase: 'net_after_discount',
      trigger: 'procedure_completed',
      active: true,
      notes: 'Regra geral demonstrativa do cirurgião-dentista sobre valor líquido.',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    ...(procImplant
      ? [
          {
            id: ruleDentistImplantId,
            organizationId,
            clinicId,
            professionalId: dentist.id,
            procedureId: procImplant.id,
            modality: 'fixed_cents' as const,
            fixedAmountCents: 85000, // R$ 850,00 fixo
            calculationBase: 'gross_procedure' as const,
            trigger: 'procedure_completed' as const,
            active: true,
            notes: 'Exceção específica por procedimento (prevalece sobre a regra geral).',
            createdAt: nowIso,
            updatedAt: nowIso,
          },
        ]
      : []),
    ...(pediatrician && pediatrician.id !== dentist.id
      ? [
          {
            id: rulePedGeneralId,
            organizationId,
            clinicId,
            professionalId: pediatrician.id,
            modality: 'percentage_bp' as const,
            percentageBp: 4000, // 40,00%
            calculationBase: 'actually_received' as const,
            trigger: 'financial_receipt' as const,
            active: true,
            notes: 'Regra geral demonstrativa para pediatria após recebimento financeiro.',
            createdAt: nowIso,
            updatedAt: nowIso,
          },
        ]
      : []),
  ];

  const commissionEntries: CommissionEntry[] = [];
  const professionalPayouts: ProfessionalPayout[] = [];
  const financialMovements: FinancialMovement[] = [];

  const paidEntryId = generateUuid();
  const payoutId = generateUuid();
  const movementId = generateUuid();
  const dPaid = addDaysToIsoDate(todayIso, -3);

  // Entry 1: Paga com repasse registrado (1 movimento financeiro sem PayableTitle duplicado)
  if (bankAcc && pmPix) {
    commissionEntries.push({
      id: paidEntryId,
      organizationId,
      clinicId,
      professionalId: dentist.id,
      patientId: patients[0]?.id,
      procedureId: procRest?.id,
      procedureNameSnapshot: procRest?.name ?? 'Restauração em Resina Composta',
      ruleId: ruleDentistGeneralId,
      ruleDescriptionSnapshot: '35,00% — Regra geral do profissional',
      sourceKey: 'seed:commission:paid:1',
      baseAmountCents: 40000,
      commissionAmountCents: 14000,
      referenceDate: addDaysToIsoDate(todayIso, -4),
      status: 'paid',
      payoutId,
      notes: 'Comissão demonstrativa já paga em repasse anterior.',
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    professionalPayouts.push({
      id: payoutId,
      organizationId,
      clinicId,
      professionalId: dentist.id,
      periodStart: addDaysToIsoDate(todayIso, -15),
      periodEnd: dPaid,
      paidAt: dPaid,
      financialAccountId: bankAcc.id,
      paymentMethodId: pmPix.id,
      commissionEntryIds: [paidEntryId],
      totalAmountCents: 14000,
      movementId,
      notes: 'Repasse demonstrativo referente à quinzena anterior.',
      recordedByName: dentist.name,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    financialMovements.push({
      id: movementId,
      organizationId,
      clinicId,
      accountId: bankAcc.id,
      direction: 'out',
      origin: 'repasse',
      amountCents: 14000,
      occurredAt: dPaid,
      competenceDate: dPaid,
      categoryId: catRepasse?.id,
      professionalId: dentist.id,
      paymentMethodId: pmPix.id,
      sourceType: 'professional_payout',
      sourceId: payoutId,
      description: `Repasse a profissional — ${dentist.name}`,
      isTransfer: false,
      isReversal: false,
      affectsOperationalResult: true,
      recordedByName: dentist.name,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  // Entry 2: Aprovada pronta para pagamento de repasse na UI
  commissionEntries.push({
    id: generateUuid(),
    organizationId,
    clinicId,
    professionalId: dentist.id,
    patientId: patients[2]?.id ?? patients[0]?.id,
    procedureId: procImplant?.id,
    procedureNameSnapshot: procImplant?.name ?? 'Instalação de Implante Dentário',
    ruleId: procImplant ? ruleDentistImplantId : ruleDentistGeneralId,
    ruleDescriptionSnapshot: procImplant
      ? `R$ 850,00 fixo — Regra específica (${procImplant.name})`
      : '35,00% — Regra geral do profissional',
    sourceKey: 'seed:commission:approved:2',
    baseAmountCents: 280000,
    commissionAmountCents: 85000,
    referenceDate: addDaysToIsoDate(todayIso, -1),
    status: 'approved',
    notes: 'Aprovada e aguardando fechamento de repasse.',
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  // Entry 3: Pendente de aprovação (pediatra)
  commissionEntries.push({
    id: generateUuid(),
    organizationId,
    clinicId,
    professionalId: pediatrician.id,
    patientId: patients[1]?.id ?? patients[0]?.id,
    procedureId: procPed?.id,
    procedureNameSnapshot: procPed?.name ?? 'Consulta Pediátrica de Rotina',
    ruleId: pediatrician.id !== dentist.id ? rulePedGeneralId : ruleDentistGeneralId,
    ruleDescriptionSnapshot:
      pediatrician.id !== dentist.id
        ? '40,00% — Regra geral do profissional'
        : '35,00% — Regra geral do profissional',
    sourceKey: 'seed:commission:pending:3',
    baseAmountCents: 35000,
    commissionAmountCents: pediatrician.id !== dentist.id ? 14000 : 12250,
    referenceDate: todayIso,
    status: 'pending_approval',
    notes: 'Aguardando conferência e aprovação para repasse.',
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  return {
    commissionRules,
    commissionEntries,
    professionalPayouts,
    financialMovements,
  };
}





