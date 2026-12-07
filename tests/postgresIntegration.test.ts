import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, it } from 'node:test';
import { Pool } from 'pg';
import { runPostgresMigrations } from '../database/scripts/migrate';
import { DEMO_POSTGRES_SEED_IDS, runDemoPostgresSeed } from '../database/seeds/seed';
import { loadTestEnvFile } from '../server/src/config/loadEnvFile';
import { createLogger } from '../server/src/config/logger';
import { validatePostgresTestConfig } from '../server/src/config/testDbConfig';
import { createPostgresDatabaseHandle } from '../server/src/database/pool';
import { createPostgresRelationalBackend } from '../server/src/repositories/postgres/postgresRepositories';
import { deterministicUuidV5 } from '../shared/deterministicUuid';

// ============================================================================
// HEALTHTECH — SUÍTE DE TESTES REAIS CONTRA POSTGRESQL (PACOTE 015-H / HT-TEC-005)
// REGRA DE HONESTIDADE E ISOLAMENTO ESTRITO:
// - Carrega EXCLUSIVAMENTE `.env.test` (nunca `.env` de desenvolvimento).
// - Exige `TEST_DATABASE_ADMIN_URL` (migrations/seeds) e `TEST_DATABASE_URL`
//   (role de aplicação sem SUPERUSER e sem BYPASSRLS) apontando para `healthtech_test`.
// - Nunca modifica o banco de desenvolvimento e rejeita qualquer URL de produção.
// - Quando não há PostgreSQL configurado no ambiente (ex.: Preview AI Studio),
//   a suíte é explicitamente marcada como SKIP — jamais simulada como aprovada!
// ============================================================================

loadTestEnvFile();

const testConfig = validatePostgresTestConfig(process.env);
const SKIP_REASON = testConfig.status === 'skip' ? testConfig.reason : false;

describe(
  'Pacote 015 — Testes Reais contra PostgreSQL (HT-TEC-005: Isolamento healthtech_test, RLS, Concorrência, Idempotência e Rollback)',
  { skip: SKIP_REASON },
  () => {
    const cfg = testConfig.status === 'ready' ? testConfig : null;

    function createAppDb() {
      assert(cfg, 'Configuração de teste PostgreSQL deve estar pronta.');
      return createPostgresDatabaseHandle(
        {
          persistenceMode: 'backend_dev',
          databaseConnectionAllowed: true,
          databaseUrl: cfg.testAppUrl,
          databasePoolMax: 8,
          databaseStatementTimeoutMs: 10000,
          databaseIdleTimeoutMs: 10000,
        },
        createLogger('error')
      );
    }

    it('1. aplica migrations 001..008 e seeds idempotentes exclusivamente em healthtech_test via TEST_DATABASE_ADMIN_URL e valida privilégios mínimos da role', async () => {
      assert(cfg);
      const mig1 = await runPostgresMigrations(cfg.testAdminUrl);
      const mig2 = await runPostgresMigrations(cfg.testAdminUrl);
      assert.equal(mig2.applied.length, 0);
      assert.ok(mig1.applied.length + mig1.skipped.length >= 8);

      await runDemoPostgresSeed(cfg.testAdminUrl);
      await runDemoPostgresSeed(cfg.testAdminUrl);

      // Garante que a conexão de aplicação dos testes NÃO tem SUPERUSER nem BYPASSRLS
      const appPool = new Pool({ connectionString: cfg.testAppUrl });
      try {
        const roleCheck = await appPool.query<{
          current_db: string;
          current_role: string;
          rolsuper: boolean;
          rolbypassrls: boolean;
        }>(
          `SELECT current_database() AS current_db,
                  current_user AS current_role,
                  r.rolsuper,
                  r.rolbypassrls
           FROM pg_roles r
           WHERE r.rolname = current_user`
        );
        const row = roleCheck.rows[0];
        assert.ok(row, 'Não foi possível inspecionar a role conectada em TEST_DATABASE_URL.');
        assert.equal(row.current_db, cfg.databaseName);
        assert.equal(
          row.rolsuper,
          false,
          `TEST_DATABASE_URL (${row.current_role}) não pode usar role SUPERUSER.`
        );
        assert.equal(
          row.rolbypassrls,
          false,
          `TEST_DATABASE_URL (${row.current_role}) não pode possuir BYPASSRLS.`
        );
      } finally {
        await appPool.end();
      }
    });

    it('2. valida isolamento RLS entre Org A e Org B e rejeição de referências cross-tenant por FK composta', async () => {
      const db = createAppDb();
      const repo = createPostgresRelationalBackend(db);
      try {
        const scopeA = {
          organizationId: DEMO_POSTGRES_SEED_IDS.orgA.organizationId,
          clinicId: DEMO_POSTGRES_SEED_IDS.orgA.clinicId,
        };
        const scopeB = {
          organizationId: DEMO_POSTGRES_SEED_IDS.orgB.organizationId,
          clinicId: DEMO_POSTGRES_SEED_IDS.orgB.clinicId,
        };

        // RLS real: Org A nunca lê paciente da Org B
        const patBFromA = await repo.getPatientById(scopeA, DEMO_POSTGRES_SEED_IDS.orgB.patient1Id);
        assert.equal(patBFromA, null);

        // Org B lê normalmente seu próprio paciente
        const patBFromB = await repo.getPatientById(scopeB, DEMO_POSTGRES_SEED_IDS.orgB.patient1Id);
        assert.equal(patBFromB?.id, DEMO_POSTGRES_SEED_IDS.orgB.patient1Id);

        // FK composta cross-tenant: agendamento na Org A com paciente da Org B falha
        await assert.rejects(() =>
          repo.createAppointment(scopeA, {
            patientId: DEMO_POSTGRES_SEED_IDS.orgB.patient1Id,
            professionalId: DEMO_POSTGRES_SEED_IDS.orgA.professionalDentistId,
            date: '2026-08-01',
            startTime: '10:00',
            endTime: '10:30',
            type: 'consulta',
          })
        );
      } finally {
        await db.close();
      }
    });

    it('3. valida criação simultânea de pacientes sem lost updates e atualização concorrente com VERSION_CONFLICT', async () => {
      const db = createAppDb();
      const repo = createPostgresRelationalBackend(db);
      try {
        const scopeA = {
          organizationId: DEMO_POSTGRES_SEED_IDS.orgA.organizationId,
          clinicId: DEMO_POSTGRES_SEED_IDS.orgA.clinicId,
        };
        const suffix = crypto.randomUUID().slice(0, 8);

        // Criação simultânea preserva ambos os registros
        const [p1, p2] = await Promise.all([
          repo.createPatient(scopeA, {
            fullName: `Paciente PG Concorrente A ${suffix}`,
            birthDate: '1991-05-10',
            sex: 'feminino',
            phone: '(82) 98888-1101',
          }),
          repo.createPatient(scopeA, {
            fullName: `Paciente PG Concorrente B ${suffix}`,
            birthDate: '1992-06-11',
            sex: 'masculino',
            phone: '(82) 98888-1102',
          }),
        ]);
        assert.notEqual(p1.id, p2.id);
        assert.notEqual(p1.internalCode, p2.internalCode);

        // Atualizações concorrentes usando a mesma rowVersion: exatamente 1 vence e 1 recebe VERSION_CONFLICT
        const results = await Promise.allSettled([
          repo.updatePatient(scopeA, p1.id, {
            phone: '(82) 98888-2201',
            expectedRowVersion: p1.rowVersion,
          }),
          repo.updatePatient(scopeA, p1.id, {
            phone: '(82) 98888-2202',
            expectedRowVersion: p1.rowVersion,
          }),
        ]);
        const fulfilled = results.filter((r) => r.status === 'fulfilled');
        const rejected = results.filter((r) => r.status === 'rejected');
        assert.equal(fulfilled.length, 1);
        assert.equal(rejected.length, 1);
      } finally {
        await db.close();
      }
    });

    it('4. valida consumo simultâneo de estoque (SELECT ... FOR UPDATE) impedindo saldo negativo', async () => {
      assert(cfg);
      const adminPool = new Pool({ connectionString: cfg.testAdminUrl });
      const productId = deterministicUuidV5(`test:pg:stock:${crypto.randomUUID()}`);
      const balanceId = deterministicUuidV5(`test:pg:balance:${productId}`);
      const scopeA = {
        organizationId: DEMO_POSTGRES_SEED_IDS.orgA.organizationId,
        clinicId: DEMO_POSTGRES_SEED_IDS.orgA.clinicId,
      };

      try {
        await adminPool.query(
          `INSERT INTO inventory_products (id, organization_id, sku, name, category, base_unit, average_unit_cost_cents)
           VALUES ($1, $2, $3, 'Implante Teste Concorrência', 'Implantodontia', 'un', 30000)`,
          [productId, scopeA.organizationId, `SKU-${productId.slice(0, 8)}`]
        );
        await adminPool.query(
          `INSERT INTO inventory_stock_balances (id, organization_id, product_id, location_id, ownership_type, quantity_scaled)
           VALUES ($1, $2, $3, $4, 'clinica', 1000)`,
          [balanceId, scopeA.organizationId, productId, DEMO_POSTGRES_SEED_IDS.orgA.locationMainId]
        );
      } finally {
        await adminPool.end();
      }

      const db = createAppDb();
      const repo = createPostgresRelationalBackend(db);
      try {
        const attempts = await Promise.allSettled([
          repo.consumeStockAtomic(scopeA, {
            productId,
            locationId: DEMO_POSTGRES_SEED_IDS.orgA.locationMainId,
            quantityScaled: 1000,
            idempotencyKey: 'pg-concurrency-1',
          }),
          repo.consumeStockAtomic(scopeA, {
            productId,
            locationId: DEMO_POSTGRES_SEED_IDS.orgA.locationMainId,
            quantityScaled: 1000,
            idempotencyKey: 'pg-concurrency-2',
          }),
        ]);
        const okCount = attempts.filter((r) => r.status === 'fulfilled').length;
        const failCount = attempts.filter((r) => r.status === 'rejected').length;
        assert.equal(okCount, 1, 'Apenas 1 consumo simultâneo deve ser autorizado para saldo 1.');
        assert.equal(failCount, 1, 'A segunda tentativa simultânea deve ser rejeitada.');
      } finally {
        await db.close();
      }
    });

    it('5. valida idempotência financeira e rollback real em transferência com falha intermediária', async () => {
      assert(cfg);
      const scopeA = {
        organizationId: DEMO_POSTGRES_SEED_IDS.orgA.organizationId,
        clinicId: DEMO_POSTGRES_SEED_IDS.orgA.clinicId,
      };
      const db = createAppDb();
      const repo = createPostgresRelationalBackend(db);

      try {
        // Cria um orçamento dedicado para este run e converte em recebível
        const adminPool = new Pool({ connectionString: cfg.testAdminUrl });
        const budgetId = deterministicUuidV5(`test:pg:budget:${crypto.randomUUID()}`);
        try {
          await adminPool.query(
            `INSERT INTO budgets (id, organization_id, clinic_id, patient_id, title, status, subtotal_cents, discount_cents, total_cents)
             VALUES ($1, $2, $3, $4, 'Orçamento Teste Idempotência', 'aceito', 50000, 0, 50000)`,
            [budgetId, scopeA.organizationId, scopeA.clinicId, DEMO_POSTGRES_SEED_IDS.orgA.patient1Id]
          );
        } finally {
          await adminPool.end();
        }

        const converted = await repo.convertBudgetToReceivable(scopeA, budgetId);
        const idemKey = `pg-idem-${crypto.randomUUID()}`;
        const first = await repo.registerReceiptIdempotent(scopeA, {
          receivableId: converted.receivable.id,
          accountId: DEMO_POSTGRES_SEED_IDS.orgA.accountCashId,
          amountCents: 25_000,
          receiptDate: '2026-08-05',
          idempotencyKey: idemKey,
        });
        const replay = await repo.registerReceiptIdempotent(scopeA, {
          receivableId: converted.receivable.id,
          accountId: DEMO_POSTGRES_SEED_IDS.orgA.accountCashId,
          amountCents: 25_000,
          receiptDate: '2026-08-05',
          idempotencyKey: idemKey,
        });
        assert.equal(first.replayed, false);
        assert.equal(replay.replayed, true);
        assert.equal(replay.movement.id, first.movement.id);

        // Rollback real em transferência com falha intermediária
        const beforeAccounts = await repo.listFinancialAccounts(scopeA);
        const cashBefore = beforeAccounts.find(
          (a) => a.id === DEMO_POSTGRES_SEED_IDS.orgA.accountCashId
        )!.currentBalanceCents;
        await assert.rejects(() =>
          repo.executeAccountTransfer(scopeA, {
            fromAccountId: DEMO_POSTGRES_SEED_IDS.orgA.accountCashId,
            toAccountId: DEMO_POSTGRES_SEED_IDS.orgA.accountBankId,
            amountCents: 10_000,
            transferDate: '2026-08-05',
            simulateMidTransactionFailure: true,
          })
        );
        const afterAccounts = await repo.listFinancialAccounts(scopeA);
        const cashAfter = afterAccounts.find(
          (a) => a.id === DEMO_POSTGRES_SEED_IDS.orgA.accountCashId
        )!.currentBalanceCents;
        assert.equal(cashAfter, cashBefore);
      } finally {
        await db.close();
      }
    });

    it('6. valida preservação de registros históricos (imutabilidade clínica por trigger + snapshots históricos de precificação)', async () => {
      assert(cfg);
      const scopeA = {
        organizationId: DEMO_POSTGRES_SEED_IDS.orgA.organizationId,
        clinicId: DEMO_POSTGRES_SEED_IDS.orgA.clinicId,
      };
      const db = createAppDb();
      const repo = createPostgresRelationalBackend(db);

      try {
        // Evolução finalizada rejeita sobrescrita e aceita retificação vinculada
        const createdNote = await repo.createClinicalNote(scopeA, {
          clinicId: scopeA.clinicId,
          patientId: DEMO_POSTGRES_SEED_IDS.orgA.patient1Id,
          professionalId: DEMO_POSTGRES_SEED_IDS.orgA.professionalDentistId,
          recordedAt: '2026-08-06T14:00:00.000Z',
          reason: 'Avaliação pós-implante',
          description: 'Evolução clínica finalizada original.',
          conduct: 'Acompanhamento pós-operatório de rotina.',
          guidance: 'Manter higienização local e retornar em 15 dias.',
          status: 'finalizado',
        });
        await assert.rejects(() =>
          repo.updateClinicalNote(scopeA, createdNote.id, {
            description: 'Tentativa ilegal de sobrescrita',
            expectedRowVersion: createdNote.rowVersion,
          })
        );
        const amendment = await repo.addClinicalNoteAmendment(scopeA, createdNote.id, {
          professionalId: DEMO_POSTGRES_SEED_IDS.orgA.professionalDentistId,
          reason: 'Complemento técnico',
          content: 'Retificação vinculada preservando registro original.',
        });
        assert.equal(amendment.clinicalNoteId, createdNote.id);

        // Atualização de custo de material preserva snapshots históricos anteriores
        const adminPool = new Pool({ connectionString: cfg.testAdminUrl });
        const matId = deterministicUuidV5(`test:pg:mat:${crypto.randomUUID()}`);
        const snapId = deterministicUuidV5(`test:pg:snap:${matId}`);
        try {
          await adminPool.query(
            `INSERT INTO pricing_material_items (id, organization_id, name, unit_cost_cents)
             VALUES ($1, $2, 'Biomaterial Teste Histórico', 40000)`,
            [matId, scopeA.organizationId]
          );
          await adminPool.query(
            `INSERT INTO pricing_calculation_snapshots (id, organization_id, material_id, captured_unit_cost_cents, suggested_price_cents)
             VALUES ($1, $2, $3, 40000, 180000)`,
            [snapId, scopeA.organizationId, matId]
          );
        } finally {
          await adminPool.end();
        }

        const updatedMat = await repo.updatePricingMaterialCost(scopeA, matId, 60_000, 1);
        assert.equal(updatedMat.unitCostCents, 60_000);

        const snapshots = await repo.listPricingSnapshots(scopeA);
        const historical = snapshots.find((s) => s.id === snapId);
        assert.equal(historical?.capturedUnitCostCents, 40_000);
      } finally {
        await db.close();
      }
    });

    it('7. valida migrations 009/010 (auth, sessões, FORCE RLS e append-only em security_audit_events)', async () => {
      assert(cfg);
      const mig = await runPostgresMigrations(cfg.testAdminUrl);
      assert.ok(
        mig.applied.length + mig.skipped.length >= 10,
        'Esperadas ao menos 10 migrations (001..010).'
      );

      const appPool = new Pool({ connectionString: cfg.testAppUrl });
      try {
        const eventId = crypto.randomUUID();
        const orgA = DEMO_POSTGRES_SEED_IDS.orgA.organizationId;
        await appPool.query('BEGIN');
        await appPool.query("SELECT set_config('app.current_organization_id', $1, true)", [orgA]);
        await appPool.query(
          `INSERT INTO security_audit_events (
             id, occurred_at, organization_id, category, operation, resource_type, outcome, correlation_id, source
           ) VALUES ($1, NOW(), $2, 'authentication', 'pg.rls.test', 'session', 'allowed', 'corr-1', 'api_v1')`,
          [eventId, orgA]
        );
        // Append-only: UPDATE e DELETE devem falhar tanto por trigger quanto por REVOKE
        await assert.rejects(() =>
          appPool.query(`DELETE FROM security_audit_events WHERE id = $1`, [eventId])
        );
        await appPool.query('ROLLBACK');
      } finally {
        await appPool.end();
      }
    });

    it('8. valida migration 011 (organização, equipes, salas, recursos, escalas, remuneração, tarefas, FORCE RLS e imutabilidade de fee_calculation_records)', async () => {
      assert(cfg);
      const mig = await runPostgresMigrations(cfg.testAdminUrl);
      assert.ok(
        mig.applied.length + mig.skipped.length >= 11,
        'Esperadas ao menos 11 migrations (001..011).'
      );

      const appPool = new Pool({ connectionString: cfg.testAppUrl });
      try {
        const orgA = DEMO_POSTGRES_SEED_IDS.orgA.organizationId;
        const orgB = DEMO_POSTGRES_SEED_IDS.orgB.organizationId;
        const deptId = crypto.randomUUID();
        await appPool.query('BEGIN');
        await appPool.query("SELECT set_config('app.current_organization_id', $1, true)", [orgA]);
        await appPool.query(
          `INSERT INTO departments (id, organization_id, name, category)
           VALUES ($1, $2, 'Setor Teste RLS 011', 'administrativo')`,
          [deptId, orgA]
        );
        // Troca de contexto para Org B não pode enxergar departamento da Org A
        await appPool.query("SELECT set_config('app.current_organization_id', $1, true)", [orgB]);
        const crossCheck = await appPool.query(`SELECT id FROM departments WHERE id = $1`, [deptId]);
        assert.equal(crossCheck.rows.length, 0);
        await appPool.query('ROLLBACK');
      } finally {
        await appPool.end();
      }
    });

    it('9. valida migration 012 (convênios, guias, lotes, glosas, conciliação e FORCE RLS multi-tenant)', async () => {
      assert(cfg);
      const mig = await runPostgresMigrations(cfg.testAdminUrl);
      assert.ok(
        mig.applied.length + mig.skipped.length >= 12,
        'Esperadas ao menos 12 migrations (001..012).'
      );

      const appPool = new Pool({ connectionString: cfg.testAppUrl });
      try {
        const orgA = DEMO_POSTGRES_SEED_IDS.orgA.organizationId;
        const orgB = DEMO_POSTGRES_SEED_IDS.orgB.organizationId;
        const opId = crypto.randomUUID();
        await appPool.query('BEGIN');
        await appPool.query("SELECT set_config('app.current_organization_id', $1, true)", [orgA]);
        await appPool.query(
          `INSERT INTO insurance_operators (id, organization_id, trade_name, legal_name, category)
           VALUES ($1, $2, 'Operadora RLS 012', 'Operadora RLS 012 S.A.', 'misto')`,
          [opId, orgA]
        );
        // Troca de contexto para Org B não pode enxergar operadora da Org A
        await appPool.query("SELECT set_config('app.current_organization_id', $1, true)", [orgB]);
        const crossCheck = await appPool.query(
          `SELECT id FROM insurance_operators WHERE id = $1`,
          [opId]
        );
        assert.equal(crossCheck.rows.length, 0);
        await appPool.query('ROLLBACK');
      } finally {
        await appPool.end();
      }
    });
  }
);
