import assert from 'node:assert/strict';
import http from 'node:http';
import { describe, it } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHealthTechApp } from '../server/src/app';
import { loadServerConfig } from '../server/src/config/env';
import { loadEnvFileIfPresent } from '../server/src/config/loadEnvFile';
import { createLogger, sanitizeLogMeta } from '../server/src/config/logger';
import { validatePostgresTestConfig } from '../server/src/config/testDbConfig';
import { createPostgresDatabaseHandle } from '../server/src/database/pool';
import { InMemoryRelationalBackend } from '../server/src/repositories/memory/inMemoryBackend';
import { runDemoBackupImportPipeline } from '../server/src/services/backupImportService';
import { deterministicUuidV5, isValidUuid, mapLegacyIdToUuid } from '../shared/deterministicUuid';
import { createDemoSeedData } from '../src/data/seedData';
import { createEmptyAvailabilityDays } from '../src/domain/availabilityRules';
import { apiRequest } from '../src/lib/apiClient';
import {
  assertLocalStorageAllowed,
  setPersistenceModeOverrideForTests,
} from '../src/lib/persistenceMode';
import { APP_STORAGE_KEY, safeWriteLocalStorage } from '../src/lib/storage';
import { createBackendVerticalSliceClient } from '../src/services/backendVerticalSliceClient';
import { clinicService } from '../src/services/clinicService';
import { setVerticalSliceClientOverrideForTests } from '../src/services/verticalSliceAdapter';

// ============================================================================
// HEALTHTECH — SUÍTE DE TESTES DA API HTTP E CONTRATOS DO BACKEND (PACOTE 015)
// CATEGORIA: Testes de API HTTP em loopback + adaptador granular em memória.
// AVISO EXPLÍCITO: Estes testes NÃO substituem testes reais contra PostgreSQL
// (ver tests/postgresIntegration.test.ts).
// ============================================================================

const IDS = {
  orgA: deterministicUuidV5('test:org-a'),
  clinicA: deterministicUuidV5('test:clinic-a'),
  profA: deterministicUuidV5('test:prof-a'),
  patA: deterministicUuidV5('test:pat-a'),
  accA1: deterministicUuidV5('test:acc-a1'),
  accA2: deterministicUuidV5('test:acc-a2'),
  budgetA: deterministicUuidV5('test:budget-a'),
  noteFinalA: deterministicUuidV5('test:note-final-a'),
  prodA: deterministicUuidV5('test:prod-a'),
  locA: deterministicUuidV5('test:loc-a'),
  matA: deterministicUuidV5('test:mat-a'),
  snapA: deterministicUuidV5('test:snap-a'),
  orgB: deterministicUuidV5('test:org-b'),
  clinicB: deterministicUuidV5('test:clinic-b'),
  profB: deterministicUuidV5('test:prof-b'),
  patB: deterministicUuidV5('test:pat-b'),
};

function createTestBackend(): InMemoryRelationalBackend {
  const now = '2026-06-01T10:00:00.000Z';
  return new InMemoryRelationalBackend({
    organizations: [
      { id: IDS.orgA, name: 'Org Demo A', slug: 'org-a', status: 'active', rowVersion: 1, createdAt: now, updatedAt: now },
      { id: IDS.orgB, name: 'Org Demo B', slug: 'org-b', status: 'active', rowVersion: 1, createdAt: now, updatedAt: now },
    ],
    clinics: [
      {
        id: IDS.clinicA,
        organizationId: IDS.orgA,
        name: 'Clínica A',
        tradeName: 'Clínica A',
        phone: '(82) 99999-0001',
        email: 'a@example.com',
        address: 'Rua Demo A, 1',
        businessHours: '08:00-18:00',
        timezone: 'America/Maceio',
        locale: 'pt-BR',
        currency: 'BRL',
        active: true,
        rowVersion: 1,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: IDS.clinicB,
        organizationId: IDS.orgB,
        name: 'Clínica B',
        tradeName: 'Clínica B',
        phone: '(82) 99999-0002',
        email: 'b@example.com',
        address: 'Rua Demo B, 2',
        businessHours: '08:00-18:00',
        timezone: 'America/Maceio',
        locale: 'pt-BR',
        currency: 'BRL',
        active: true,
        rowVersion: 1,
        createdAt: now,
        updatedAt: now,
      },
    ],
    professionals: [
      {
        id: IDS.profA,
        organizationId: IDS.orgA,
        clinicId: IDS.clinicA,
        name: 'Dr. Demo A',
        category: 'Odontologia',
        specialty: 'Implantodontia',
        council: 'CRO-AL',
        registrationNumber: 'DEMO-A1',
        phone: '(82) 99999-1111',
        email: 'dra@example.com',
        active: true,
        rowVersion: 1,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: IDS.profB,
        organizationId: IDS.orgB,
        clinicId: IDS.clinicB,
        name: 'Dr. Demo B',
        category: 'Odontologia',
        specialty: 'Clínica Geral',
        council: 'CRO-AL',
        registrationNumber: 'DEMO-B1',
        phone: '(82) 99999-2222',
        email: 'drb@example.com',
        active: true,
        rowVersion: 1,
        createdAt: now,
        updatedAt: now,
      },
    ],
    patients: [
      {
        id: IDS.patA,
        organizationId: IDS.orgA,
        clinicId: IDS.clinicA,
        internalCode: 'PAC-0001',
        fullName: 'Paciente Demo A1',
        birthDate: '1990-01-15',
        sex: 'feminino',
        phone: '(82) 98888-1111',
        email: 'pata@example.com',
        status: 'active',
        rowVersion: 1,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: IDS.patB,
        organizationId: IDS.orgB,
        clinicId: IDS.clinicB,
        internalCode: 'PAC-0001',
        fullName: 'Paciente Demo B1',
        birthDate: '1985-04-20',
        sex: 'masculino',
        phone: '(82) 98888-2222',
        email: 'patb@example.com',
        status: 'active',
        rowVersion: 1,
        createdAt: now,
        updatedAt: now,
      },
    ],
    financialAccounts: [
      {
        id: IDS.accA1,
        organizationId: IDS.orgA,
        clinicId: IDS.clinicA,
        name: 'Caixa Demo A',
        initialBalanceCents: 100_000,
        initialBalanceDate: '2026-01-01',
        currentBalanceCents: 100_000,
        rowVersion: 1,
      },
      {
        id: IDS.accA2,
        organizationId: IDS.orgA,
        clinicId: IDS.clinicA,
        name: 'Banco Demo A',
        initialBalanceCents: 50_000,
        initialBalanceDate: '2026-01-01',
        currentBalanceCents: 50_000,
        rowVersion: 1,
      },
    ],
    budgets: [
      {
        id: IDS.budgetA,
        organizationId: IDS.orgA,
        clinicId: IDS.clinicA,
        patientId: IDS.patA,
        title: 'Orçamento Implante Demo',
        status: 'aceito',
        totalCents: 200_000,
        rowVersion: 1,
        createdAt: now,
        updatedAt: now,
      },
    ],
    clinicalNotes: [
      {
        id: IDS.noteFinalA,
        organizationId: IDS.orgA,
        clinicId: IDS.clinicA,
        patientId: IDS.patA,
        professionalId: IDS.profA,
        recordedAt: now,
        reason: 'Avaliação',
        description: 'Registro clínico finalizado original.',
        conduct: 'Conduta original.',
        guidance: 'Orientações originais.',
        status: 'finalizado',
        finalizedAt: now,
        amendments: [],
        rowVersion: 1,
        createdAt: now,
        updatedAt: now,
      },
    ],
    inventoryBalances: [
      {
        id: deterministicUuidV5('test:bal-a'),
        organizationId: IDS.orgA,
        productId: IDS.prodA,
        locationId: IDS.locA,
        ownershipType: 'clinica',
        quantityScaled: 10_000, // Exatamente 1,0000 unidade
        unitCostCents: 45_000,
        rowVersion: 1,
      },
    ],
    pricingMaterials: [
      {
        id: IDS.matA,
        organizationId: IDS.orgA,
        name: 'Implante Demo',
        unit: 'un',
        unitCostCents: 40_000,
        rowVersion: 1,
        updatedAt: now,
      },
    ],
    pricingSnapshots: [
      {
        id: IDS.snapA,
        organizationId: IDS.orgA,
        materialId: IDS.matA,
        capturedUnitCostCents: 40_000,
        suggestedPriceCents: 180_000,
        createdAt: now,
      },
    ],
  });
}

async function withLoopbackServer<T>(
  options: {
    dataApiEnabled?: boolean;
    activeOrgId?: string;
    activeClinicId?: string;
    backend?: InMemoryRelationalBackend;
  },
  fn: (ctx: { baseUrl: string; backend: InMemoryRelationalBackend }) => Promise<T>
): Promise<T> {
  const backend = options.backend ?? createTestBackend();
  const baseConfig = loadServerConfig({
    NODE_ENV: 'test',
    APP_PERSISTENCE_MODE: 'backend_dev',
    API_HOST: '127.0.0.1',
    LOG_LEVEL: 'error',
  });
  const config = {
    ...baseConfig,
    dataApiEnabled: options.dataApiEnabled ?? true,
  };

  const { app } = createHealthTechApp({
    config,
    backend,
    testContextResolver: () => ({
      organizationId: options.activeOrgId ?? IDS.orgA,
      clinicId: options.activeClinicId ?? IDS.clinicA,
      source: 'server_test_harness',
    }),
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}/api/v1`;

  try {
    return await fn({ baseUrl, backend });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('Pacote 015 — API HTTP, Segurança Pré-Auth e 12 Cenários Obrigatórios (Adaptador em Memória)', () => {
  it('Segurança pré-auth: endpoints de dados ficam desabilitados por padrão (503) enquanto /health responde 200', async () => {
    await withLoopbackServer({ dataApiEnabled: false }, async ({ baseUrl }) => {
      const client = createBackendVerticalSliceClient({ baseUrl });
      const health = await client.getHealth();
      assert.equal(health.ok, true);
      assert.equal(health.data?.dataApiEnabled, false);

      const patients = await client.listPatients();
      assert.equal(patients.ok, false);
      assert.equal(patients.status, 503);
      assert.equal(patients.error?.code, 'DATA_API_DISABLED_WITHOUT_AUTH');
    });
  });

  it('Cenário 1 — Isolamento: contexto Org A nunca lê nem lista registros da Org B e bloqueia spoofing de organizationId', async () => {
    await withLoopbackServer({ activeOrgId: IDS.orgA }, async ({ baseUrl }) => {
      const client = createBackendVerticalSliceClient({ baseUrl });

      const listRes = await client.listPatients();
      assert.equal(listRes.ok, true);
      assert.equal(listRes.data?.items.length, 1);
      assert.equal(listRes.data?.items[0].id, IDS.patA);

      // Tentar acessar paciente da Org B por UUID direto retorna 404 (sem vazar existência)
      const crossGet = await client.getPatientById(IDS.patB);
      assert.equal(crossGet.ok, false);
      assert.equal(crossGet.status, 404);

      // Tentar forçar organizationId da Org B na query é rejeitado com 403
      const spoofed = await apiRequest('/patients', {
        baseUrl,
        query: { organizationId: IDS.orgB },
      });
      assert.equal(spoofed.ok, false);
      assert.equal(spoofed.status, 403);
      assert.equal(spoofed.error?.code, 'FORBIDDEN');
    });
  });

  it('Cenário 2 — Referência incompatível: agendamento na Org A com paciente da Org B é rejeitado (422)', async () => {
    await withLoopbackServer({ activeOrgId: IDS.orgA }, async ({ baseUrl }) => {
      const client = createBackendVerticalSliceClient({ baseUrl });
      const res = await client.createAppointment({
        patientId: IDS.patB,
        professionalId: IDS.profA,
        date: '2026-07-10',
        startTime: '09:00',
        endTime: '09:30',
        type: 'consulta',
      });
      assert.equal(res.ok, false);
      assert.equal(res.status, 422);
      assert.equal(res.error?.code, 'INTEGRITY_ERROR');
    });
  });

  it('Cenário 3 e 7 — Conversão única de orçamento + recebimento idempotente sem duplicar movimentações', async () => {
    await withLoopbackServer({ activeOrgId: IDS.orgA }, async ({ baseUrl }) => {
      // Cenário 7: primeira conversão cria título; segunda tentativa é bloqueada (409)
      const conv1 = await apiRequest<{ receivable: { id: string } }>(
        `/finance/budgets/${IDS.budgetA}/convert`,
        { baseUrl, method: 'POST', body: { competenceDate: '2026-07-01' } }
      );
      assert.equal(conv1.ok, true);
      assert.equal(conv1.status, 201);
      const receivableId = conv1.data!.receivable.id;

      const conv2 = await apiRequest(`/finance/budgets/${IDS.budgetA}/convert`, {
        baseUrl,
        method: 'POST',
        body: { competenceDate: '2026-07-01' },
      });
      assert.equal(conv2.ok, false);
      assert.equal(conv2.status, 409);

      // Cenário 3: enviar duas vezes o mesmo recebimento com a mesma Idempotency-Key gera apenas 1 movimentação
      const receiptPayload = {
        receivableId,
        accountId: IDS.accA1,
        amountCents: 100_000,
        receiptDate: '2026-07-02',
      };
      const r1 = await apiRequest<{ movement: { id: string }; replayed: boolean }>(
        '/finance/receipts',
        { baseUrl, method: 'POST', body: receiptPayload, idempotencyKey: 'idem-receipt-001' }
      );
      const r2 = await apiRequest<{ movement: { id: string }; replayed: boolean }>(
        '/finance/receipts',
        { baseUrl, method: 'POST', body: receiptPayload, idempotencyKey: 'idem-receipt-001' }
      );
      assert.equal(r1.ok, true);
      assert.equal(r1.data?.replayed, false);
      assert.equal(r2.ok, true);
      assert.equal(r2.data?.replayed, true);
      assert.equal(r2.data?.movement.id, r1.data?.movement.id);

      const movements = await apiRequest<{ totalItems: number }>('/finance/movements', { baseUrl });
      assert.equal(movements.data?.totalItems, 1);
    });
  });

  it('Cenário 4 — Transferência financeira com falha intermediária executa rollback integral', async () => {
    const backend = createTestBackend();
    const scope = { organizationId: IDS.orgA, clinicId: IDS.clinicA };

    await assert.rejects(
      () =>
        backend.executeAccountTransfer(scope, {
          fromAccountId: IDS.accA1,
          toAccountId: IDS.accA2,
          amountCents: 25_000,
          transferDate: '2026-07-05',
          simulateMidTransactionFailure: true,
        }),
      /rollback/i
    );

    const accounts = await backend.listFinancialAccounts(scope);
    const acc1 = accounts.find((a) => a.id === IDS.accA1)!;
    const acc2 = accounts.find((a) => a.id === IDS.accA2)!;
    assert.equal(acc1.currentBalanceCents, 100_000);
    assert.equal(acc2.currentBalanceCents, 50_000);

    const movs = await backend.listFinancialMovements(scope, { page: 1, pageSize: 20 });
    assert.equal(movs.totalItems, 0);
  });

  it('Cenário 5 — Consumo simultâneo de 1 unidade de estoque: apenas uma solicitação é autorizada', async () => {
    await withLoopbackServer({ activeOrgId: IDS.orgA }, async ({ baseUrl, backend }) => {
      const [res1, res2] = await Promise.all([
        apiRequest('/inventory/consume', {
          baseUrl,
          method: 'POST',
          body: { productId: IDS.prodA, locationId: IDS.locA, quantityScaled: 10_000 },
        }),
        apiRequest('/inventory/consume', {
          baseUrl,
          method: 'POST',
          body: { productId: IDS.prodA, locationId: IDS.locA, quantityScaled: 10_000 },
        }),
      ]);

      const successes = [res1, res2].filter((r) => r.ok);
      const conflicts = [res1, res2].filter((r) => !r.ok && r.status === 409);
      assert.equal(successes.length, 1);
      assert.equal(conflicts.length, 1);

      const finalBalance = await backend.getStockBalance(
        { organizationId: IDS.orgA },
        IDS.prodA,
        IDS.locA
      );
      assert.equal(finalBalance?.quantityScaled, 0);
    });
  });

  it('Cenário 6 — Registro clínico finalizado rejeita sobrescrita e permite retificação preservando original', async () => {
    await withLoopbackServer({ activeOrgId: IDS.orgA }, async ({ baseUrl }) => {
      const overwrite = await apiRequest(`/clinical-records/notes/${IDS.noteFinalA}`, {
        baseUrl,
        method: 'PATCH',
        body: { description: 'Tentativa de sobrescrita', expectedRowVersion: 1 },
      });
      assert.equal(overwrite.ok, false);
      assert.equal(overwrite.status, 409);

      const amend = await apiRequest(`/clinical-records/notes/${IDS.noteFinalA}/amendments`, {
        baseUrl,
        method: 'POST',
        body: {
          professionalId: IDS.profA,
          reason: 'Complemento clínico',
          content: 'Retificação vinculada demonstrativa.',
        },
      });
      assert.equal(amend.ok, true);
      assert.equal(amend.status, 201);

      const note = await apiRequest<{ description: string; amendments: unknown[] }>(
        `/clinical-records/notes/${IDS.noteFinalA}`,
        { baseUrl }
      );
      assert.equal(note.data?.description, 'Registro clínico finalizado original.');
      assert.equal(note.data?.amendments.length, 1);
    });
  });

  it('Cenário 8 — Agendamentos simultâneos incompatíveis, bloqueio restritivo e encaixe autorizado', async () => {
    await withLoopbackServer({ activeOrgId: IDS.orgA }, async ({ baseUrl, backend }) => {
      const client = createBackendVerticalSliceClient({ baseUrl });

      // Bloqueio restritivo das 14:00 às 15:00
      await backend.createScheduleBlock(
        { organizationId: IDS.orgA, clinicId: IDS.clinicA },
        {
          clinicId: IDS.clinicA,
          professionalId: IDS.profA,
          title: 'Reunião clínica',
          blockType: 'restritivo',
          startDate: '2026-07-15',
          endDate: '2026-07-15',
          startTime: '14:00',
          endTime: '15:00',
          active: true,
        }
      );

      const blocked = await client.createAppointment({
        patientId: IDS.patA,
        professionalId: IDS.profA,
        date: '2026-07-15',
        startTime: '14:15',
        endTime: '14:45',
        type: 'consulta',
      });
      assert.equal(blocked.ok, false);
      assert.equal(blocked.status, 409);

      // Dois agendamentos simultâneos no mesmo horário (09:00-09:30)
      const [a1, a2] = await Promise.all([
        client.createAppointment({
          patientId: IDS.patA,
          professionalId: IDS.profA,
          date: '2026-07-15',
          startTime: '09:00',
          endTime: '09:30',
          type: 'consulta',
        }),
        client.createAppointment({
          patientId: IDS.patA,
          professionalId: IDS.profA,
          date: '2026-07-15',
          startTime: '09:00',
          endTime: '09:30',
          type: 'retorno',
        }),
      ]);
      assert.equal([a1, a2].filter((r) => r.ok).length, 1);
      assert.equal([a1, a2].filter((r) => !r.ok && r.status === 409).length, 1);

      // Encaixe explicitamente autorizado é aceito
      const overbook = await client.createAppointment({
        patientId: IDS.patA,
        professionalId: IDS.profA,
        date: '2026-07-15',
        startTime: '09:00',
        endTime: '09:30',
        type: 'avaliacao',
        allowOverbooking: true,
        overbookingReason: 'urgencia_emergencia',
      });
      assert.equal(overbook.ok, true);
      assert.equal(overbook.data?.isOverbooking, true);
    });
  });

  it('Cenário 9 e Adendo Seção 7 — Backup inválido é rejeitado; dry-run válido mapeia IDs legados deterministicamente para UUID v5', async () => {
    const validStore = createDemoSeedData();
    const dryRunOk = await runDemoBackupImportPipeline({
      rawPayload: validStore as unknown as Record<string, unknown>,
      confirmImport: false,
    });
    assert.equal(dryRunOk.ok, true);
    assert.equal(dryRunOk.dryRun, true);
    assert.equal(dryRunOk.committed, false);
    assert.equal(dryRunOk.reconciliationMatched, true);
    assert.ok(dryRunOk.legacyIdMappingsCount > 0);

    // Determinismo de mapeamento UUID v5
    const m1 = mapLegacyIdToUuid('organization', 'org-demo-01');
    const m2 = mapLegacyIdToUuid('organization', 'org-demo-01');
    assert.equal(isValidUuid(m1.mappedUuid), true);
    assert.equal(m1.mappedUuid, m2.mappedUuid);

    // Backup com referência órfã é rejeitado sem alteração
    const brokenStore = JSON.parse(JSON.stringify(validStore));
    brokenStore.appointments[0].patientId = 'paciente-inexistente-999';
    const dryRunInvalid = await runDemoBackupImportPipeline({
      rawPayload: brokenStore,
      confirmImport: false,
    });
    assert.equal(dryRunInvalid.ok, false);
    assert.equal(dryRunInvalid.committed, false);
    assert.ok(dryRunInvalid.inconsistencies.length > 0);
  });

  it('Cenário 10 e Seção 8 — Falha de conexão retorna erro estruturado (sem sucesso falso) e modo production proíbe LocalStorage', async () => {
    const client = createBackendVerticalSliceClient({
      baseUrl: 'http://127.0.0.1:1/api/v1',
      timeoutMs: 1500,
      fetchImpl: async () => {
        throw new TypeError('fetch failed');
      },
    });
    const res = await client.createPatient({
      fullName: 'Paciente Offline',
      birthDate: '1991-02-02',
      sex: 'nao_informar',
      phone: '(82) 99999-0099',
    });
    assert.equal(res.ok, false);
    assert.equal(res.error?.code, 'NETWORK_ERROR');

    try {
      setPersistenceModeOverrideForTests('production');
      assert.throws(() => assertLocalStorageAllowed(), /production/i);
    } finally {
      setPersistenceModeOverrideForTests(null);
    }
  });

  it('Cenário 11 e Adendo Seção 5 — Sem lost updates na criação simultânea + conflito de versão na edição concorrente', async () => {
    await withLoopbackServer({ activeOrgId: IDS.orgA }, async ({ baseUrl }) => {
      const client = createBackendVerticalSliceClient({ baseUrl });

      // Dois usuários criam pacientes diferentes simultaneamente -> ambos persistem
      const [p1, p2] = await Promise.all([
        client.createPatient({
          fullName: 'Paciente Concorrente Um',
          birthDate: '1993-03-10',
          sex: 'feminino',
          phone: '(82) 98888-7001',
        }),
        client.createPatient({
          fullName: 'Paciente Concorrente Dois',
          birthDate: '1994-04-11',
          sex: 'masculino',
          phone: '(82) 98888-7002',
        }),
      ]);
      assert.equal(p1.ok, true);
      assert.equal(p2.ok, true);
      assert.notEqual(p1.data?.id, p2.data?.id);
      assert.notEqual(p1.data?.internalCode, p2.data?.internalCode);

      const listed = await client.listPatients({ pageSize: 50 });
      assert.equal(listed.data?.totalItems, 3); // 1 inicial + 2 criados simultaneamente

      // Edição concorrente do mesmo paciente com a mesma rowVersion = 1 -> 1 sucesso, 1 VERSION_CONFLICT (409)
      const [u1, u2] = await Promise.all([
        client.updatePatient(IDS.patA, {
          fullName: 'Paciente Atualizado A',
          expectedRowVersion: 1,
        }),
        client.updatePatient(IDS.patA, {
          fullName: 'Paciente Atualizado B',
          expectedRowVersion: 1,
        }),
      ]);
      assert.equal([u1, u2].filter((r) => r.ok).length, 1);
      assert.equal(
        [u1, u2].filter((r) => !r.ok && r.status === 409 && r.error?.code === 'VERSION_CONFLICT').length,
        1
      );
    });
  });

  it('Cenário 12 + Validação estrita + Redação de logs — Preserva snapshots históricos, rejeita campos inesperados e redige PII', async () => {
    await withLoopbackServer({ activeOrgId: IDS.orgA }, async ({ baseUrl }) => {
      // Atualiza custo atual de R$ 400 para R$ 550
      const updated = await apiRequest<{ unitCostCents: number }>(
        `/pricing/materials/${IDS.matA}/cost`,
        {
          baseUrl,
          method: 'PATCH',
          body: { unitCostCents: 55_000, expectedRowVersion: 1 },
        }
      );
      assert.equal(updated.ok, true);
      assert.equal(updated.data?.unitCostCents, 55_000);

      // Snapshot histórico anterior preserva R$ 400 (40_000 centavos)
      const snaps = await apiRequest<Array<{ capturedUnitCostCents: number }>>(
        '/pricing/snapshots',
        { baseUrl }
      );
      assert.equal(snaps.ok, true);
      assert.equal(snaps.data?.[0].capturedUnitCostCents, 40_000);

      // Rejeição de campo inesperado em operação sensível
      const badField = await apiRequest('/patients', {
        baseUrl,
        method: 'POST',
        body: {
          fullName: 'Paciente Campo Extra',
          birthDate: '1990-01-01',
          sex: 'nao_informar',
          phone: '(82) 99999-8888',
          isAdminHack: true,
        },
      });
      assert.equal(badField.ok, false);
      assert.equal(badField.status, 400);
      assert.equal(badField.error?.code, 'UNEXPECTED_FIELDS');

      // Logger nunca vaza PII, clínicos ou segredos
      const sanitized = sanitizeLogMeta({
        requestId: 'req-1',
        cpf: '000.000.000-00',
        fullName: 'Paciente Sensível',
        databaseUrl: 'postgres://user:pass@localhost/db',
        password: 'secret',
      }) as Record<string, unknown>;
      assert.equal(sanitized.requestId, 'req-1');
      assert.equal(sanitized.cpf, '[REDACTED]');
      assert.equal(sanitized.fullName, '[REDACTED]');
      assert.equal(sanitized.databaseUrl, '[REDACTED]');
      assert.equal(sanitized.password, '[REDACTED]');
    });
  });

  it('AD02 — Configuração de ambiente: demo_local funciona sem variáveis nem pool PG; backend_dev/production exigem DATABASE_URL válida e bloqueiam fallback silencioso', async () => {
    // 1. Modo padrão demo_local com ambiente completamente vazio: funciona com padrões seguros e sem pool PG
    const demoConfig = loadServerConfig({});
    assert.equal(demoConfig.persistenceMode, 'demo_local');
    assert.equal(demoConfig.apiHost, '127.0.0.1');
    assert.equal(demoConfig.apiPort, 3001);
    assert.equal(demoConfig.dataApiEnabled, false);
    assert.equal(demoConfig.databaseConnectionAllowed, false);
    assert.equal(demoConfig.databaseUrl, undefined);

    // Mesmo que haja DATABASE_URL residual no shell, demo_local NUNCA abre pool PostgreSQL
    const demoWithResidualUrl = loadServerConfig({
      APP_PERSISTENCE_MODE: 'demo_local',
      DATABASE_URL: 'postgres://user:pass@127.0.0.1:5432/residual',
      ENABLE_LOCAL_DEV_DATA_API: 'true',
    });
    assert.equal(demoWithResidualUrl.databaseConnectionAllowed, false);
    assert.equal(demoWithResidualUrl.databaseUrl, undefined);
    assert.equal(demoWithResidualUrl.dataApiEnabled, false);

    const demoDb = createPostgresDatabaseHandle(demoWithResidualUrl, createLogger('error'));
    assert.equal(demoDb.configured, false);
    const demoReadiness = await demoDb.checkReadiness();
    assert.deepEqual(demoReadiness, { configured: false, connected: false });

    // 2. Modo backend_dev fora de teste exige DATABASE_URL válida e rejeita URL ausente ou malformada
    assert.throws(
      () =>
        loadServerConfig({
          NODE_ENV: 'development',
          APP_PERSISTENCE_MODE: 'backend_dev',
        }),
      /DATABASE_URL/i
    );
    assert.throws(
      () =>
        loadServerConfig({
          NODE_ENV: 'development',
          APP_PERSISTENCE_MODE: 'backend_dev',
          DATABASE_URL: 'http://nao-e-postgres.local/db',
        }),
      /malformada/i
    );

    // 3. Modo backend_dev com URL válida carrega sem habilitar endpoints de dados por padrão e filtra CORS '*'
    const backendDevConfig = loadServerConfig({
      NODE_ENV: 'development',
      APP_PERSISTENCE_MODE: 'backend_dev',
      DATABASE_URL: 'postgres://healthtech_app:local@127.0.0.1:5432/healthtech_dev',
      CORS_ALLOWED_ORIGINS: '*,http://localhost:3000',
    });
    assert.equal(backendDevConfig.databaseConnectionAllowed, true);
    assert.equal(backendDevConfig.dataApiEnabled, false);
    assert.deepEqual(backendDevConfig.corsAllowedOrigins, ['http://localhost:3000']);

    // 4. Modo production sempre exige DATABASE_URL válida
    assert.throws(
      () =>
        loadServerConfig({
          NODE_ENV: 'production',
          APP_PERSISTENCE_MODE: 'production',
        }),
      /DATABASE_URL/i
    );

    // 5. Modo backend_dev bloqueia fallback silencioso para LocalStorage nos módulos migrados
    try {
      setPersistenceModeOverrideForTests('backend_dev');
      assert.throws(() => assertLocalStorageAllowed('patients'), /Fallback silencioso/i);
    } finally {
      setPersistenceModeOverrideForTests(null);
    }
  });

  it('HT-TEC-004 — Integração efetiva frontend/backend via clinicService (fluxo vertical completo, paginação, rowVersion, erro de API sem fallback e bloqueio entre bases incompatíveis)', async () => {
    await withLoopbackServer({ activeOrgId: IDS.orgA, activeClinicId: IDS.clinicA }, async ({ baseUrl }) => {
      const httpClient = createBackendVerticalSliceClient({ baseUrl });
      setVerticalSliceClientOverrideForTests(httpClient);
      setPersistenceModeOverrideForTests('backend_dev');

      try {
        // 1. Snapshot vertical carrega Org, Clínica, Profissionais, Pacientes, Disponibilidade e Agenda da API
        const snapRes = await clinicService.loadSnapshot();
        assert.equal(snapRes.ok, true);
        assert.equal(snapRes.data?.organization.id, IDS.orgA);
        assert.equal(snapRes.data?.clinic.id, IDS.clinicA);
        assert.equal(snapRes.data?.professionals.length, 1);
        assert.equal(snapRes.data?.patients.length, 1);
        assert.equal(snapRes.data?.patients[0].rowVersion, 1);

        // 2. Criação, paginação, busca, edição com rowVersion e detecção de conflito via clinicService
        const created = await clinicService.createPatient({
          fullName: 'Paciente Integrado Vertical',
          birthDate: '1991-07-14',
          sex: 'feminino',
          phone: '(82) 98888-5555',
          email: 'vertical@example.com',
          status: 'active',
        });
        assert.equal(created.ok, true);
        assert.equal(created.data?.rowVersion, 1);

        const page1 = await clinicService.queryPatients({
          page: 1,
          pageSize: 1,
          search: 'Vertical',
          status: 'active',
          sortBy: 'full_name',
          sortOrder: 'asc',
        });
        assert.equal(page1.ok, true);
        assert.equal(page1.data?.source, 'backend_api_v1');
        assert.equal(page1.data?.total, 1);
        assert.equal(page1.data?.items[0].id, created.data?.id);

        // Atualização preservando rowVersion=1 -> sobe para 2
        const updated = await clinicService.updatePatient(
          created.data!.id,
          {
            fullName: 'Paciente Integrado Vertical Atualizado',
            birthDate: '1991-07-14',
            sex: 'feminino',
            phone: '(82) 98888-5556',
            email: 'vertical@example.com',
            status: 'active',
          },
          created.data!.rowVersion
        );
        assert.equal(updated.ok, true);
        assert.equal(updated.data?.rowVersion, 2);

        // Atualização com versão obsoleta (1) é rejeitada com erro claro de conflito
        const staleUpdate = await clinicService.updatePatient(
          created.data!.id,
          {
            fullName: 'Tentativa Versão Antiga',
            birthDate: '1991-07-14',
            sex: 'feminino',
            phone: '(82) 98888-5557',
            email: 'vertical@example.com',
            status: 'active',
          },
          1
        );
        assert.equal(staleUpdate.ok, false);
        assert.match(staleUpdate.error ?? '', /Conflito de versão/i);

        // 3. Disponibilidade profissional via clinicService -> API v1
        const days = createEmptyAvailabilityDays();
        days.mon = {
          day: 'mon',
          enabled: true,
          periods: [{ id: 'p-1', startTime: '08:00', endTime: '12:00' }],
        };
        const availRes = await clinicService.saveProfessionalAvailability(IDS.profA, days);
        assert.equal(availRes.ok, true);
        assert.equal(availRes.data?.days.mon.enabled, true);

        // 4. Agenda via clinicService -> API v1 (criação, consulta por filtro e edição com rowVersion)
        const apptRes = await clinicService.createAppointment({
          patientId: created.data!.id,
          professionalId: IDS.profA,
          date: '2026-09-10',
          startTime: '09:00',
          endTime: '09:30',
          type: 'consulta',
          status: 'agendado',
          notes: 'Agendamento vertical integrado',
        });
        assert.equal(apptRes.ok, true);
        assert.equal(apptRes.data?.rowVersion, 1);

        const queriedAppts = await clinicService.queryAppointments({
          dateFrom: '2026-09-10',
          dateTo: '2026-09-10',
          professionalId: IDS.profA,
        });
        assert.equal(queriedAppts.ok, true);
        assert.equal(queriedAppts.data?.source, 'backend_api_v1');
        assert.equal(queriedAppts.data?.items.some((a) => a.id === apptRes.data?.id), true);

        // 5. Bloqueio entre bases incompatíveis: módulo local (anamnese/evolução/settings/LocalStorage)
        // NÃO pode gravar registros locais vinculados a paciente remoto no modo backend_dev
        const blockedNote = await clinicService.saveClinicalNote({
          input: {
            patientId: created.data!.id,
            professionalId: IDS.profA,
            dateTime: '2026-09-10T09:15',
            reason: 'Teste bloqueio cross-base',
            evolutionDescription: 'Não deve gravar localmente.',
            conduct: '',
            guidance: '',
            complementaryNotes: '',
          },
          finalize: false,
        });
        assert.equal(blockedNote.ok, false);
        assert.match(blockedNote.error ?? '', /bases incompatíveis/i);

        const blockedClinicEdit = await clinicService.updateClinicSettings(IDS.clinicA, {
          name: 'Clínica A',
          tradeName: 'Clínica A',
          phone: '(82) 99999-0001',
          email: 'a@example.com',
          address: 'Rua A',
          businessHours: '08-18',
          timezone: 'America/Maceio',
        });
        assert.equal(blockedClinicEdit.ok, false);
        assert.match(blockedClinicEdit.error ?? '', /incompleto|LocalStorage/i);

        const blockedLocalWrite = safeWriteLocalStorage(APP_STORAGE_KEY, { fake: true });
        assert.equal(blockedLocalWrite.ok, false);
        assert.match(blockedLocalWrite.error ?? '', /bases incompatíveis|proibido/i);

        // 6. Indisponibilidade da API em backend_dev falha explicitamente sem fallback para LocalStorage
        setVerticalSliceClientOverrideForTests(
          createBackendVerticalSliceClient({
            baseUrl: 'http://127.0.0.1:1/api/v1',
            fetchImpl: async () => {
              throw new TypeError('connection refused');
            },
          })
        );
        const offlineSnap = await clinicService.loadSnapshot();
        assert.equal(offlineSnap.ok, false);
        assert.match(offlineSnap.error ?? '', /Falha de conexão/i);
      } finally {
        setVerticalSliceClientOverrideForTests(null);
        setPersistenceModeOverrideForTests(null);
      }
    });
  });

  it('HT-TEC-005 — Isolamento estrito do banco de testes PostgreSQL (rejeita dev, produção, host remoto, ausência de TEST_DATABASE_ADMIN_URL e bancos divergentes)', () => {
    // Sem variáveis de teste -> SKIP limpo
    const skipped = validatePostgresTestConfig({});
    assert.equal(skipped.status, 'skip');

    // Sem TEST_DATABASE_ADMIN_URL -> rejeita (nunca reutiliza DATABASE_ADMIN_URL)
    assert.throws(
      () =>
        validatePostgresTestConfig({
          TEST_DATABASE_URL: 'postgres://healthtech_app:x@127.0.0.1:5432/healthtech_test',
          DATABASE_ADMIN_URL: 'postgres://healthtech_owner:x@127.0.0.1:5432/healthtech_dev',
        }),
      /TEST_DATABASE_ADMIN_URL/i
    );

    // Apontando para banco de desenvolvimento -> rejeita
    assert.throws(
      () =>
        validatePostgresTestConfig({
          TEST_DATABASE_URL: 'postgres://healthtech_app:x@127.0.0.1:5432/healthtech_dev',
          TEST_DATABASE_ADMIN_URL: 'postgres://healthtech_owner:x@127.0.0.1:5432/healthtech_dev',
        }),
      /_test/i
    );

    // Coincidência explícita com DATABASE_URL -> rejeita
    assert.throws(
      () =>
        validatePostgresTestConfig({
          DATABASE_URL: 'postgres://healthtech_app:x@127.0.0.1:5432/healthtech_test',
          TEST_DATABASE_URL: 'postgres://healthtech_app:x@127.0.0.1:5432/healthtech_test',
          TEST_DATABASE_ADMIN_URL: 'postgres://healthtech_owner:x@127.0.0.1:5432/healthtech_test',
        }),
      /coincide com o banco de desenvolvimento/i
    );

    // Produção (NODE_ENV=production ou nome/host prod) -> rejeita
    assert.throws(
      () =>
        validatePostgresTestConfig({
          NODE_ENV: 'production',
          TEST_DATABASE_URL: 'postgres://healthtech_app:x@127.0.0.1:5432/healthtech_test',
          TEST_DATABASE_ADMIN_URL: 'postgres://healthtech_owner:x@127.0.0.1:5432/healthtech_test',
        }),
      /production/i
    );
    assert.throws(
      () =>
        validatePostgresTestConfig({
          TEST_DATABASE_URL: 'postgres://healthtech_app:x@prod-db.internal:5432/healthtech_prod_test',
          TEST_DATABASE_ADMIN_URL: 'postgres://healthtech_owner:x@prod-db.internal:5432/healthtech_prod_test',
        }),
      /produção/i
    );

    // Host remoto -> rejeita
    assert.throws(
      () =>
        validatePostgresTestConfig({
          TEST_DATABASE_URL: 'postgres://healthtech_app:x@10.20.30.40:5432/healthtech_test',
          TEST_DATABASE_ADMIN_URL: 'postgres://healthtech_owner:x@10.20.30.40:5432/healthtech_test',
        }),
      /PostgreSQL local/i
    );

    // Bancos divergentes entre TEST_DATABASE_URL e TEST_DATABASE_ADMIN_URL -> rejeita
    assert.throws(
      () =>
        validatePostgresTestConfig({
          TEST_DATABASE_URL: 'postgres://healthtech_app:x@127.0.0.1:5432/healthtech_test',
          TEST_DATABASE_ADMIN_URL: 'postgres://healthtech_owner:x@127.0.0.1:5432/outro_test',
        }),
      /mesmo banco de testes/i
    );

    // Configuração válida e isolada para healthtech_test local -> aceita
    const valid = validatePostgresTestConfig({
      DATABASE_URL: 'postgres://healthtech_app:x@127.0.0.1:5432/healthtech_dev',
      DATABASE_ADMIN_URL: 'postgres://healthtech_owner:x@127.0.0.1:5432/healthtech_dev',
      TEST_DATABASE_URL: 'postgres://healthtech_app:x@127.0.0.1:5432/healthtech_test',
      TEST_DATABASE_ADMIN_URL: 'postgres://healthtech_owner:x@127.0.0.1:5432/healthtech_test',
    });
    assert.equal(valid.status, 'ready');
    if (valid.status === 'ready') {
      assert.equal(valid.databaseName, 'healthtech_test');
      assert.equal(valid.host, '127.0.0.1');
    }
  });

  it('HT-TEC-006 — Carregamento nativo de arquivo .env/.env.test funciona sem sobrescrever shell e não falha quando arquivo não existe', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'healthtech-env-test-'));
    const envVarA = 'HT_TEST_ENV_LOADER_A';
    const envVarB = 'HT_TEST_ENV_LOADER_B';
    const prevA = process.env[envVarA];
    const prevB = process.env[envVarB];

    try {
      // Arquivo inexistente: retorna loaded=false sem erro (preserva demo_local sem .env)
      const missing = loadEnvFileIfPresent('.env.inexistente', tmpDir);
      assert.equal(missing.loaded, false);

      // Arquivo existente: carrega variável ausente e preserva variável já definida no shell
      fs.writeFileSync(
        path.join(tmpDir, '.env.test'),
        `${envVarA}=valor_do_arquivo\n${envVarB}=nao_deve_sobrescrever\n`,
        'utf8'
      );
      delete process.env[envVarA];
      process.env[envVarB] = 'valor_do_shell';

      const loaded = loadEnvFileIfPresent('.env.test', tmpDir);
      assert.equal(loaded.loaded, true);
      assert.equal(process.env[envVarA], 'valor_do_arquivo');
      assert.equal(process.env[envVarB], 'valor_do_shell');
    } finally {
      if (prevA === undefined) delete process.env[envVarA];
      else process.env[envVarA] = prevA;
      if (prevB === undefined) delete process.env[envVarB];
      else process.env[envVarB] = prevB;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
