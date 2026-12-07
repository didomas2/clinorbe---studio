import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { APP_VERSION } from '@/shared/version';
import { createDemoSeedData } from '@/src/data/seedData';
import {
  computeCacCents,
  computeCplCents,
  computeCrmCommercialMetrics,
  computeMarketingRoi,
  computeRatioMetric,
  computeRoas,
} from '@/src/domain/crm/crmAnalyticsAndAttributionRules';
import {
  checkPromotionalContactEligibility,
  findCrmDuplicateCandidates,
} from '@/src/domain/crm/crmLeadAndDuplicateRules';
import { validateStoreReferentialIntegrity } from '@/src/domain/storeIntegrityRules';
import { sanitizeCsvCell } from '@/src/lib/csvExport';
import { APP_STORAGE_KEY, MIGRATION_BACKUP_STORAGE_KEY } from '@/src/lib/storage';
import { clinicStoreRepository } from '@/src/repositories/localStorageRepository';
import { crmService } from '@/src/services/crmService';
import type { CrmLead, CrmOpportunity } from '@/src/types/crm';
import type { Budget, ReceivableTitle, StorageSchemaV1 } from '@/src/types/models';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  public failOnKeys = new Set<string>();

  get length(): number {
    return this.map.size;
  }

  clear(): void {
    this.map.clear();
  }

  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }

  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }

  setItem(key: string, value: string): void {
    if (this.failOnKeys.has(key)) {
      throw new Error(`Simulated quota error on ${key}`);
    }
    this.map.set(key, value);
  }
}

const mockStorage = new MemoryStorage();

function installMockLocalStorage() {
  Object.defineProperty(globalThis, 'window', {
    value: { localStorage: mockStorage },
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'localStorage', {
    value: mockStorage,
    configurable: true,
    writable: true,
  });
}

const DEMO_ACTOR = {
  professionalId: 'prof-demo-01',
  name: 'Dr. Demo Cirurgião',
};

describe('Pacote 013 — CRM, Captação de Pacientes e Gestão Comercial (V0.6.14)', () => {
  beforeEach(() => {
    mockStorage.clear();
    mockStorage.failOnKeys.clear();
    installMockLocalStorage();
  });

  // --------------------------------------------------------------------------
  // TESTES 1 A 8 — FÓRMULAS MATEMÁTICAS OBRIGATÓRIAS (SEÇÃO 44)
  // --------------------------------------------------------------------------
  it('Teste 1: Investimento de R$ 1.000,00 com 50 leads gera CPL de R$ 20,00', () => {
    const cpl = computeCplCents(100_000, 50);
    assert.equal(cpl.available, true);
    assert.equal(cpl.costCents, 2_000);
    assert.equal(cpl.numeratorCents, 100_000);
    assert.equal(cpl.denominator, 50);
  });

  it('Teste 2: Investimento total de aquisição de R$ 1.500,00 com 10 novos pacientes gera CAC de R$ 150,00', () => {
    const cac = computeCacCents(150_000, 10);
    assert.equal(cac.available, true);
    assert.equal(cac.costCents, 15_000);
    assert.equal(cac.numeratorCents, 150_000);
    assert.equal(cac.denominator, 10);
  });

  it('Teste 3: 20 avaliações agendadas em 50 leads da coorte geram taxa de agendamento de 40%', () => {
    const ratio = computeRatioMetric(20, 50, 'Taxa de agendamento da coorte');
    assert.equal(ratio.available, true);
    assert.equal(ratio.ratePercent, 40);
    assert.equal(ratio.numerator, 20);
    assert.equal(ratio.denominator, 50);
  });

  it('Teste 4: 15 avaliações realizadas em 20 avaliações agendadas elegíveis geram taxa de comparecimento de 75%', () => {
    const ratio = computeRatioMetric(15, 20, 'Taxa de comparecimento à avaliação');
    assert.equal(ratio.available, true);
    assert.equal(ratio.ratePercent, 75);
    assert.equal(ratio.numerator, 15);
    assert.equal(ratio.denominator, 20);
  });

  it('Teste 5: 4 propostas aceitas em 10 propostas apresentadas geram taxa de aprovação de 40%', () => {
    const ratio = computeRatioMetric(4, 10, 'Taxa de aprovação de orçamentos');
    assert.equal(ratio.available, true);
    assert.equal(ratio.ratePercent, 40);
    assert.equal(ratio.numerator, 4);
    assert.equal(ratio.denominator, 10);
  });

  it('Teste 6: Receita atribuída de R$ 12.000,00 sobre investimento em mídia de R$ 2.000,00 gera ROAS de 6x', () => {
    const roas = computeRoas(1_200_000, 200_000, 'reconhecida');
    assert.equal(roas.available, true);
    assert.equal(roas.multiple, 6);
    assert.equal(roas.revenueBasis, 'reconhecida');
    assert.match(roas.methodologyNote, /não representa lucro/i);
  });

  it('Teste 7: Margem de contribuição atribuível antes de aquisição de R$ 5.000,00 com investimento total de R$ 2.000,00 gera ROI gerencial de 150%', () => {
    const roi = computeMarketingRoi({
      attributedContributionMarginBeforeAcquisitionCents: 500_000,
      totalAcquisitionInvestmentCents: 200_000,
      isEstimated: false,
    });
    assert.equal(roi.available, true);
    assert.equal(roi.roiPercent, 150);
    assert.equal(roi.isEstimated, false);
  });

  it('Teste 8: Campanha com gasto e 0 leads apresenta CPL indisponível (null) sem divisão por zero', () => {
    const cpl = computeCplCents(250_000, 0);
    assert.equal(cpl.available, false);
    assert.equal(cpl.costCents, null);
    assert.equal(Number.isNaN(cpl.costCents as unknown as number), false);

    // Também valida indisponibilidade de CAC, ROAS, ROI e Ratio com denominador zero
    const cacZero = computeCacCents(250_000, 0);
    assert.equal(cacZero.available, false);
    assert.equal(cacZero.costCents, null);

    const roasZero = computeRoas(500_000, 0, 'contratada');
    assert.equal(roasZero.available, false);
    assert.equal(roasZero.multiple, null);

    const roiNoMargin = computeMarketingRoi({
      attributedContributionMarginBeforeAcquisitionCents: null,
      totalAcquisitionInvestmentCents: 200_000,
      isEstimated: false,
    });
    assert.equal(roiNoMargin.available, false);
    assert.equal(roiNoMargin.roiPercent, null);

    const ratioZero = computeRatioMetric(0, 0, 'Sem base');
    assert.equal(ratioZero.available, false);
    assert.equal(ratioZero.ratePercent, null);
  });

  // --------------------------------------------------------------------------
  // TESTE 9 — EXCLUSÃO DE PACIENTES RECORRENTES DO CAC
  // --------------------------------------------------------------------------
  it('Teste 9: Paciente já existente/recorrente que contrata novo tratamento NÃO entra como novo paciente no cálculo do CAC', () => {
    const seed = createDemoSeedData();
    const orgId = seed.selectedOrganizationId;
    const clinicId = seed.selectedClinicId;
    const today = '2026-06-15';
    const googleChannel = seed.crmAcquisitionChannels!.find((c) => c.code === 'G-ADS')!;
    const convertedStage = seed.crmPipelineStages!.find(
      (s) => s.semanticCategory === 'convertido'
    )!;
    const patientNew = seed.patients[0];
    const patientRecurring = seed.patients[1];
    const prof = seed.professionals[0];

    const leadNew: CrmLead = {
      id: 'lead-t9-new',
      internalCode: 'LD-9001',
      organizationId: orgId,
      clinicId,
      name: 'Lead Novo T9',
      phone: '82999990001',
      normalizedPhone: '82999990001',
      acquisitionChannelId: googleChannel.id,
      initialContactChannel: 'whatsapp',
      firstContactDate: today,
      interestProfessionalId: prof.id,
      commercialOwnerName: DEMO_ACTOR.name,
      contactPreference: 'whatsapp',
      status: 'convertido',
      linkedPatientId: patientNew.id,
      isExistingPatientLead: false,
      promotionalContactPermission: 'autorizado',
      optedOutPromotional: false,
      attribution: {
        firstOriginChannelId: googleChannel.id,
        latestOriginChannelId: googleChannel.id,
      },
      attributionHistory: [],
      createdAt: `${today}T10:00:00Z`,
      updatedAt: `${today}T10:00:00Z`,
    };

    const leadRecurring: CrmLead = {
      ...leadNew,
      id: 'lead-t9-rec',
      internalCode: 'LD-9002',
      name: 'Paciente Recorrente T9',
      phone: '82999990002',
      normalizedPhone: '82999990002',
      linkedPatientId: patientRecurring.id,
      isExistingPatientLead: true,
    };

    const oppNew: CrmOpportunity = {
      id: 'opp-t9-new',
      code: 'OP-9001',
      organizationId: orgId,
      clinicId,
      leadId: leadNew.id,
      patientId: patientNew.id,
      acquisitionChannelId: googleChannel.id,
      serviceInterest: 'Implante unitário',
      professionalId: prof.id,
      commercialOwnerName: DEMO_ACTOR.name,
      stageId: convertedStage.id,
      status: 'convertida',
      estimatedValueCents: 300_000,
      convertedValueCents: 300_000,
      convertedAt: today,
      conversionSource: 'contratacao_registrada',
      isRecurringPatientConversion: false,
      stageHistory: [],
      reopenHistory: [],
      lastMovedAt: `${today}T12:00:00Z`,
      createdAt: `${today}T10:00:00Z`,
      updatedAt: `${today}T12:00:00Z`,
    };

    const oppRecurring: CrmOpportunity = {
      ...oppNew,
      id: 'opp-t9-rec',
      code: 'OP-9002',
      leadId: leadRecurring.id,
      patientId: patientRecurring.id,
      isRecurringPatientConversion: true,
    };

    const metrics = computeCrmCommercialMetrics({
      leads: [leadNew, leadRecurring],
      opportunities: [oppNew, oppRecurring],
      stages: seed.crmPipelineStages!,
      channels: seed.crmAcquisitionChannels!,
      contactLogs: [],
      tasks: [],
      campaigns: [
        {
          id: 'camp-t9',
          code: 'CMP-9001',
          organizationId: orgId,
          clinicId,
          name: 'Campanha Teste T9',
          channelId: googleChannel.id,
          platform: 'google_ads',
          administrativeObjective: 'Avaliações',
          startDate: today,
          plannedBudgetCents: 100_000,
          status: 'ativa',
          createdAt: `${today}T08:00:00Z`,
          updatedAt: `${today}T08:00:00Z`,
        },
      ],
      campaignInvestments: [
        {
          id: 'inv-t9',
          organizationId: orgId,
          clinicId,
          campaignId: 'camp-t9',
          category: 'midia',
          kind: 'realizado',
          source: 'manual_gerencial',
          amountCents: 100_000, // R$ 1.000,00
          occurredDate: today,
          description: 'Mídia Google Ads T9',
          createdAt: `${today}T08:00:00Z`,
          updatedAt: `${today}T08:00:00Z`,
        },
      ],
      patients: seed.patients,
      professionals: seed.professionals,
      appointments: [],
      budgets: [],
      receivableTitles: [],
      receiptRecords: [],
      todayIso: today,
    });

    // Apenas 1 novo paciente (o recorrente NÃO entra no denominador do CAC!)
    assert.equal(metrics.newlyAcquiredPatientsCount, 1);
    assert.equal(metrics.recurringPatientConversionsCount, 1);
    assert.equal(metrics.cacMedia.available, true);
    assert.equal(metrics.cacMedia.costCents, 100_000); // R$ 1.000,00 / 1 (não / 2!)
  });

  // --------------------------------------------------------------------------
  // TESTE 10 — SEPARAÇÃO ORIGEM DE AQUISIÇÃO VS CANAL DE CONTATO
  // --------------------------------------------------------------------------
  it('Teste 10: Lead vindo de Google Ads que conversou por WhatsApp preserva Google Ads como origem e WhatsApp como canal de contato', async () => {
    const init = await clinicStoreRepository.initializeIfEmpty();
    assert.equal(init.ok, true);
    const googleAds = init.data!.crmAcquisitionChannels!.find((c) => c.code === 'G-ADS')!;
    assert.ok(googleAds);

    const saved = await crmService.saveLead(
      {
        name: 'Lead Demo Google WhatsApp',
        phone: '(82) 99123-4567',
        email: 'lead.google.wa@example.com',
        acquisitionChannelId: googleAds.id,
        initialContactChannel: 'whatsapp',
        firstContactDate: '2026-06-10',
        commercialOwnerName: DEMO_ACTOR.name,
        contactPreference: 'whatsapp',
        utmSource: 'google',
        utmMedium: 'cpc',
      },
      DEMO_ACTOR
    );

    assert.equal(saved.ok, true, saved.error);
    assert.ok(saved.data);
    assert.equal(saved.data.acquisitionChannelId, googleAds.id);
    assert.equal(saved.data.attribution.firstOriginChannelId, googleAds.id);
    assert.equal(saved.data.initialContactChannel, 'whatsapp');
  });

  // --------------------------------------------------------------------------
  // TESTE 11 — ANTI-DUPLICAÇÃO DE ORÇAMENTO CONVERTIDO EM CONTA A RECEBER
  // --------------------------------------------------------------------------
  it('Teste 11: Orçamento vinculado à oportunidade e convertido em Conta a Receber NÃO duplica valor contratado/reconhecido', () => {
    const seed = createDemoSeedData();
    const orgId = seed.selectedOrganizationId;
    const clinicId = seed.selectedClinicId;
    const today = '2026-06-15';
    const googleChannel = seed.crmAcquisitionChannels!.find((c) => c.code === 'G-ADS')!;
    const convertedStage = seed.crmPipelineStages!.find(
      (s) => s.semanticCategory === 'convertido'
    )!;
    const patient = seed.patients[0];
    const prof = seed.professionals[0];

    const budgetId = 'bdg-t11';
    const recId = 'rec-t11';

    const budget: Budget = {
      id: budgetId,
      organizationId: orgId,
      clinicId,
      code: 'ORC-911',
      patientId: patient.id,
      professionalId: prof.id,
      title: 'Implante T11',
      status: 'aceito',
      issueDate: today,
      validUntil: '2026-07-15',
      items: [
        {
          id: 'bi-1',
          nameSnapshot: 'Implante unitário',
          quantity: 1,
          unitPriceCents: 400_000,
          discountCents: 0,
          totalCents: 400_000,
        },
      ],
      subtotalCents: 400_000,
      itemDiscountsTotalCents: 0,
      globalDiscountCents: 0,
      netTotalCents: 400_000,
      acceptedAt: `${today}T10:00:00Z`,
      convertedReceivableTitleId: recId,
      createdAt: `${today}T09:00:00Z`,
      updatedAt: `${today}T10:00:00Z`,
    };

    const receivable: ReceivableTitle = {
      id: recId,
      organizationId: orgId,
      clinicId,
      patientId: patient.id,
      professionalId: prof.id,
      budgetId,
      origin: 'orcamento',
      description: 'Implante T11 (originado do orçamento)',
      categoryId: seed.financialCategories![0].id,
      grossAmountCents: 400_000,
      discountCents: 0,
      additionCents: 0,
      netAmountCents: 400_000,
      issueDate: today,
      competenceDate: today,
      dueDate: today,
      installments: [
        {
          id: 'inst-t11',
          installmentNumber: 1,
          totalInstallments: 1,
          dueDate: today,
          amountCents: 400_000,
          paidAmountCents: 0,
          status: 'aberto',
        },
      ],
      status: 'aberto',
      createdAt: `${today}T10:00:00Z`,
      updatedAt: `${today}T10:00:00Z`,
    };

    const lead: CrmLead = {
      id: 'lead-t11',
      internalCode: 'LD-9011',
      organizationId: orgId,
      clinicId,
      name: 'Lead T11',
      phone: '82999990011',
      normalizedPhone: '82999990011',
      acquisitionChannelId: googleChannel.id,
      initialContactChannel: 'whatsapp',
      firstContactDate: today,
      commercialOwnerName: DEMO_ACTOR.name,
      contactPreference: 'whatsapp',
      status: 'convertido',
      linkedPatientId: patient.id,
      promotionalContactPermission: 'autorizado',
      optedOutPromotional: false,
      attribution: {
        firstOriginChannelId: googleChannel.id,
        latestOriginChannelId: googleChannel.id,
      },
      attributionHistory: [],
      createdAt: `${today}T08:00:00Z`,
      updatedAt: `${today}T10:00:00Z`,
    };

    const opp: CrmOpportunity = {
      id: 'opp-t11',
      code: 'OP-9011',
      organizationId: orgId,
      clinicId,
      leadId: lead.id,
      patientId: patient.id,
      acquisitionChannelId: googleChannel.id,
      serviceInterest: 'Implante T11',
      professionalId: prof.id,
      commercialOwnerName: DEMO_ACTOR.name,
      stageId: convertedStage.id,
      status: 'convertida',
      estimatedValueCents: 400_000,
      linkedBudgetId: budgetId,
      convertedValueCents: 400_000,
      convertedAt: today,
      conversionSource: 'orcamento_aceito',
      stageHistory: [],
      reopenHistory: [],
      lastMovedAt: `${today}T10:00:00Z`,
      createdAt: `${today}T08:00:00Z`,
      updatedAt: `${today}T10:00:00Z`,
    };

    const metrics = computeCrmCommercialMetrics({
      leads: [lead],
      opportunities: [opp],
      stages: seed.crmPipelineStages!,
      channels: seed.crmAcquisitionChannels!,
      contactLogs: [],
      tasks: [],
      campaigns: [],
      campaignInvestments: [],
      patients: seed.patients,
      professionals: seed.professionals,
      appointments: [],
      budgets: [budget],
      receivableTitles: [receivable],
      receiptRecords: [],
      todayIso: today,
    });

    // Valor contratado = exatamente R$ 4.000,00 (400.000 centavos), nunca R$ 8.000,00!
    assert.equal(metrics.contractedValueCents, 400_000);
    // Valor reconhecido = exatamente R$ 4.000,00 (1 título contado 1 vez)
    assert.equal(metrics.attributedRecognizedRevenueCents, 400_000);
  });

  // --------------------------------------------------------------------------
  // TESTE 12 — ANTI-DUPLICAÇÃO DE RECEITA EM MÚLTIPLAS OPORTUNIDADES / CONTATOS
  // --------------------------------------------------------------------------
  it('Teste 12: Receita vinculada a múltiplos contatos/oportunidades NÃO é contada mais de uma vez', () => {
    const seed = createDemoSeedData();
    const orgId = seed.selectedOrganizationId;
    const clinicId = seed.selectedClinicId;
    const today = '2026-06-15';
    const googleChannel = seed.crmAcquisitionChannels!.find((c) => c.code === 'G-ADS')!;
    const instaChannel = seed.crmAcquisitionChannels!.find((c) => c.code === 'IG-ADS')!;
    const convertedStage = seed.crmPipelineStages!.find(
      (s) => s.semanticCategory === 'convertido'
    )!;
    const patient = seed.patients[2];
    const prof = seed.professionals[0];

    const sharedBudgetId = 'bdg-t12-shared';
    const sharedRecId = 'rec-t12-shared';
    const sharedInstId = 'inst-t12-shared';

    const sharedBudget: Budget = {
      id: sharedBudgetId,
      organizationId: orgId,
      clinicId,
      code: 'ORC-912',
      patientId: patient.id,
      professionalId: prof.id,
      title: 'Cirurgia compartilhada T12',
      status: 'aceito',
      issueDate: today,
      items: [
        {
          id: 'bi-t12',
          nameSnapshot: 'Cirurgia bucomaxilofacial',
          quantity: 1,
          unitPriceCents: 600_000,
          discountCents: 0,
          totalCents: 600_000,
        },
      ],
      subtotalCents: 600_000,
      itemDiscountsTotalCents: 0,
      globalDiscountCents: 0,
      netTotalCents: 600_000,
      acceptedAt: `${today}T10:00:00Z`,
      convertedReceivableTitleId: sharedRecId,
      createdAt: `${today}T09:00:00Z`,
      updatedAt: `${today}T10:00:00Z`,
    };

    const receivable: ReceivableTitle = {
      id: sharedRecId,
      organizationId: orgId,
      clinicId,
      patientId: patient.id,
      professionalId: prof.id,
      budgetId: sharedBudgetId,
      origin: 'orcamento',
      description: 'Cirurgia compartilhada T12',
      categoryId: seed.financialCategories![0].id,
      grossAmountCents: 600_000,
      discountCents: 0,
      additionCents: 0,
      netAmountCents: 600_000,
      issueDate: today,
      competenceDate: today,
      dueDate: today,
      installments: [
        {
          id: sharedInstId,
          installmentNumber: 1,
          totalInstallments: 1,
          dueDate: today,
          amountCents: 600_000,
          paidAmountCents: 600_000,
          status: 'recebida',
          paidAt: today,
        },
      ],
      status: 'recebida',
      createdAt: `${today}T10:00:00Z`,
      updatedAt: `${today}T10:00:00Z`,
    };

    const lead: CrmLead = {
      id: 'lead-t12',
      internalCode: 'LD-9012',
      organizationId: orgId,
      clinicId,
      name: 'Lead T12',
      phone: '82999990012',
      normalizedPhone: '82999990012',
      acquisitionChannelId: googleChannel.id,
      initialContactChannel: 'whatsapp',
      firstContactDate: today,
      commercialOwnerName: DEMO_ACTOR.name,
      contactPreference: 'whatsapp',
      status: 'convertido',
      linkedPatientId: patient.id,
      promotionalContactPermission: 'autorizado',
      optedOutPromotional: false,
      attribution: {
        firstOriginChannelId: googleChannel.id,
        latestOriginChannelId: instaChannel.id,
      },
      attributionHistory: [],
      createdAt: `${today}T08:00:00Z`,
      updatedAt: `${today}T10:00:00Z`,
    };

    // Duas oportunidades referenciando o MESMO orçamento / título financeiro
    const opp1: CrmOpportunity = {
      id: 'opp-t12-a',
      code: 'OP-9012A',
      organizationId: orgId,
      clinicId,
      leadId: lead.id,
      patientId: patient.id,
      acquisitionChannelId: googleChannel.id,
      serviceInterest: 'Cirurgia A',
      professionalId: prof.id,
      commercialOwnerName: DEMO_ACTOR.name,
      stageId: convertedStage.id,
      status: 'convertida',
      linkedBudgetId: sharedBudgetId,
      convertedAt: today,
      stageHistory: [],
      reopenHistory: [],
      lastMovedAt: `${today}T10:00:00Z`,
      createdAt: `${today}T08:00:00Z`,
      updatedAt: `${today}T10:00:00Z`,
    };

    const opp2: CrmOpportunity = {
      ...opp1,
      id: 'opp-t12-b',
      code: 'OP-9012B',
      acquisitionChannelId: instaChannel.id,
      linkedBudgetId: sharedBudgetId,
    };

    const metrics = computeCrmCommercialMetrics({
      leads: [lead],
      opportunities: [opp1, opp2],
      stages: seed.crmPipelineStages!,
      channels: seed.crmAcquisitionChannels!,
      contactLogs: [],
      tasks: [],
      campaigns: [],
      campaignInvestments: [],
      patients: seed.patients,
      professionals: seed.professionals,
      appointments: [],
      budgets: [sharedBudget],
      receivableTitles: [receivable],
      receiptRecords: [
        {
          id: 'rcpt-t12',
          organizationId: orgId,
          clinicId,
          receivableTitleId: sharedRecId,
          installmentId: sharedInstId,
          financialAccountId: seed.financialAccounts![0].id,
          paymentMethodId: seed.paymentMethods![0].id,
          receivedAt: today,
          grossAmountCents: 600_000,
          feeCents: 0,
          netAmountCents: 600_000,
          isCardPendingSettlement: false,
          reversedAmountCents: 0,
          createdAt: `${today}T11:00:00Z`,
          updatedAt: `${today}T11:00:00Z`,
        },
      ],
      todayIso: today,
    });

    // Contratado, reconhecido e recebido contados 1 única vez (600.000 centavos, nunca 1.200.000!)
    assert.equal(metrics.contractedValueCents, 600_000);
    assert.equal(metrics.attributedRecognizedRevenueCents, 600_000);
    assert.equal(metrics.attributedReceiptsCents, 600_000);
  });

  // --------------------------------------------------------------------------
  // TESTE 13 — BLOQUEIO DE OPT-OUT PROMOCIONAL
  // --------------------------------------------------------------------------
  it('Teste 13: Paciente com opt-out promocional é bloqueado de listas/fluxos de contato promocional', async () => {
    const init = await clinicStoreRepository.initializeIfEmpty();
    assert.equal(init.ok, true);
    const patient = init.data!.patients[0];

    const prefRes = await crmService.savePatientContactPreference(
      {
        patientId: patient.id,
        preferredChannel: 'whatsapp',
        promotionalPermission: 'nao_autorizado',
        optOutPromotional: true,
        source: 'Solicitação expressa na recepção (Demo)',
      },
      DEMO_ACTOR
    );
    assert.equal(prefRes.ok, true, prefRes.error);

    // Regra pura de elegibilidade bloqueia contato promocional
    const eligibility = checkPromotionalContactEligibility({
      patientPreference: prefRes.data,
    });
    assert.equal(eligibility.allowed, false);
    assert.match(eligibility.reason ?? '', /interrupção|opt-out|não autorizou/i);

    // Serviço bloqueia criação de tarefa de reativação/promocional para esse paciente
    const promoTaskRes = await crmService.createPromotionalFollowUpTask(
      {
        patientId: patient.id,
        dueDate: '2026-06-20',
        description: 'Tentativa de contato promocional',
      },
      DEMO_ACTOR
    );
    assert.equal(promoTaskRes.ok, false);
    assert.match(promoTaskRes.error ?? '', /interrupção|opt-out|não autorizou/i);
  });

  // --------------------------------------------------------------------------
  // TESTE 14 — MOVIMENTAÇÃO KANBAN NÃO CONCLUI CONSULTA NA AGENDA NEM GERA FINANCEIRO
  // --------------------------------------------------------------------------
  it('Teste 14: Mover oportunidade para "Avaliação realizada" sem consulta concluída NÃO marca consulta como concluída na Agenda nem gera receita', async () => {
    const init = await clinicStoreRepository.initializeIfEmpty();
    assert.equal(init.ok, true);
    const store = init.data!;

    // Encontra um agendamento ainda 'agendado' ou 'confirmado' (não concluído)
    const openAppt = store.appointments.find(
      (a) => a.status === 'agendado' || a.status === 'confirmado'
    )!;
    assert.ok(openAppt);
    const originalApptStatus = openAppt.status;
    const originalReceivablesCount = (store.receivableTitles ?? []).length;

    const stageLead = store.crmPipelineStages!.find((s) => s.semanticCategory === 'novo_contato')!;
    const stageEvalDone = store.crmPipelineStages!.find(
      (s) => s.semanticCategory === 'avaliacao_realizada'
    )!;

    const createOppRes = await crmService.saveOpportunity(
      {
        patientId: openAppt.patientId,
        serviceInterest: 'Avaliação teste T14',
        professionalId: openAppt.professionalId,
        commercialOwnerName: DEMO_ACTOR.name,
        stageId: stageLead.id,
        linkedAppointmentId: openAppt.id,
      },
      DEMO_ACTOR
    );
    assert.equal(createOppRes.ok, true, createOppRes.error);

    const moveRes = await crmService.moveOpportunityStage(
      {
        opportunityId: createOppRes.data!.id,
        targetStageId: stageEvalDone.id,
        method: 'drag_and_drop',
      },
      DEMO_ACTOR
    );
    assert.equal(moveRes.ok, true, moveRes.error);
    // Deve emitir aviso explícito de que a consulta vinculada ainda não está concluída
    assert.ok(moveRes.warning, 'Esperava aviso de verificação de etapa sem consulta concluída');

    // Recarrega store e confirma que Agenda e Financeiro permanecem intocados
    const reloaded = await clinicStoreRepository.getStore();
    const afterAppt = reloaded.data!.appointments.find((a) => a.id === openAppt.id)!;
    assert.equal(afterAppt.status, originalApptStatus);
    assert.notEqual(afterAppt.status, 'concluido');
    assert.equal((reloaded.data!.receivableTitles ?? []).length, originalReceivablesCount);
  });

  // --------------------------------------------------------------------------
  // TESTES ADICIONAIS: MIGRAÇÃO 2.10.0 -> 2.11.0, DUPLICIDADE, ATRIBUIÇÃO, INTEGRIDADE E CSV
  // --------------------------------------------------------------------------
  it('Migração 2.10.0 -> 2.11.0 preserva todos os módulos anteriores, cria backup obrigatório e aborta se backup falhar', async () => {
    const seed = createDemoSeedData();
    const v210Store: StorageSchemaV1 = {
      ...seed,
      schemaVersion: '2.10.0',
      appVersion: '0.6.7',
      crmAcquisitionChannels: undefined,
      crmLeads: undefined,
      crmPipelineStages: undefined,
      crmOpportunities: undefined,
      crmContactLogs: undefined,
      crmTasks: undefined,
      crmMessageTemplates: undefined,
      crmCampaigns: undefined,
      crmCampaignInvestments: undefined,
      crmPatientContactPreferences: undefined,
      crmSettings: undefined,
    };

    const rawV210 = JSON.stringify(v210Store);
    mockStorage.setItem(APP_STORAGE_KEY, rawV210);

    // 1. Falha de backup prévio aborta migração preservando v2.10.0 intocado
    mockStorage.failOnKeys.add(MIGRATION_BACKUP_STORAGE_KEY);
    const failRes = await clinicStoreRepository.initializeIfEmpty();
    assert.equal(failRes.ok, false);
    assert.equal(mockStorage.getItem(APP_STORAGE_KEY), rawV210);

    // 2. Com backup disponível, migra limpo para v2.11.0 / V0.6.14 preservando todos os dados
    mockStorage.failOnKeys.clear();
    const okRes = await clinicStoreRepository.initializeIfEmpty();
    assert.equal(okRes.ok, true, okRes.error);
    assert.equal(okRes.data!.schemaVersion, '2.16.0');
    assert.equal(okRes.data!.appVersion, APP_VERSION);
    assert.equal(okRes.data!.patients.length, v210Store.patients.length);
    assert.equal(okRes.data!.inventoryProducts!.length, v210Store.inventoryProducts!.length);
    assert.ok((okRes.data!.crmAcquisitionChannels ?? []).length >= 13);
    assert.ok((okRes.data!.crmPipelineStages ?? []).length >= 10);
    assert.ok((okRes.data!.crmLeads ?? []).length >= 5);
    assert.ok(mockStorage.getItem(MIGRATION_BACKUP_STORAGE_KEY));
  });

  it('Detecção de duplicidade alerta sem mesclar automaticamente e correção de atribuição preserva primeira origem e histórico auditável', async () => {
    const init = await clinicStoreRepository.initializeIfEmpty();
    assert.equal(init.ok, true);
    const store = init.data!;
    const existingLead = store.crmLeads![0];

    const candidates = findCrmDuplicateCandidates({
      name: existingLead.name,
      phone: existingLead.phone,
      email: existingLead.email,
      existingLeads: store.crmLeads!,
      existingPatients: store.patients,
    });
    assert.ok(candidates.length >= 1);

    const newChannel = store.crmAcquisitionChannels!.find(
      (c) => c.id !== existingLead.acquisitionChannelId
    )!;
    const originalFirstOrigin = existingLead.attribution.firstOriginChannelId;

    const attrRes = await crmService.updateLeadAttribution(
      {
        leadId: existingLead.id,
        latestOriginChannelId: newChannel.id,
        reason: 'Paciente informou novo anúncio durante retorno',
      },
      DEMO_ACTOR
    );
    assert.equal(attrRes.ok, true, attrRes.error);
    assert.equal(attrRes.data!.attribution.firstOriginChannelId, originalFirstOrigin);
    assert.equal(attrRes.data!.attribution.latestOriginChannelId, newChannel.id);
    assert.ok(attrRes.data!.attributionHistory.length >= 1);
  });

  it('Valida integridade referencial do CRM (rejeita oportunidade órfã) e neutraliza fórmulas em CSV', () => {
    const seed = createDemoSeedData();
    const clean = validateStoreReferentialIntegrity(seed);
    assert.equal(clean.valid, true, clean.errors.join(' | '));

    const broken: StorageSchemaV1 = {
      ...seed,
      crmOpportunities: [
        ...(seed.crmOpportunities ?? []),
        {
          ...(seed.crmOpportunities![0]),
          id: 'opp-orphan-test',
          code: 'OP-ORPHAN',
          stageId: 'stage-inexistente',
        },
      ],
    };
    const brokenCheck = validateStoreReferentialIntegrity(broken);
    assert.equal(brokenCheck.valid, false);

    // Neutralização de fórmulas CSV (CWE-1236) — células escapadas e prefixadas com apóstrofo
    assert.equal(sanitizeCsvCell('=SUM(A1:A10)'), `"'=SUM(A1:A10)"`);
    assert.equal(sanitizeCsvCell('+cmd|"/c calc"!A0'), `"'+cmd|""/c calc""!A0"`);
    assert.equal(sanitizeCsvCell('-100+200'), `"'-100+200"`);
    assert.equal(sanitizeCsvCell('@HYPERLINK("http://x")'), `"'@HYPERLINK(""http://x"")"`);
  });
});
