import path from 'node:path';
import { Pool } from 'pg';
import { loadLocalEnvFile } from '../../server/src/config/loadEnvFile';
import { deterministicUuidV5 } from '../../shared/deterministicUuid';

// ============================================================================
// HEALTHTECH — SEEDS DEMONSTRATIVOS IDEMPOTENTES (2 ORGANIZAÇÕES DISTINTAS)
// Dados exclusivamente sintéticos para testes locais de multi-tenancy e RLS.
// Execuções repetidas são 100% idempotentes (ON CONFLICT DO NOTHING).
// ============================================================================

export const DEMO_POSTGRES_SEED_IDS = {
  orgA: {
    organizationId: deterministicUuidV5('healthtech:seed:org-alpha'),
    clinicId: deterministicUuidV5('healthtech:seed:clinic-alpha-01'),
    userId: deterministicUuidV5('healthtech:seed:user-alpha-01'),
    professionalDentistId: deterministicUuidV5('healthtech:seed:prof-alpha-dentist'),
    professionalPediatricianId: deterministicUuidV5('healthtech:seed:prof-alpha-pediatrician'),
    patient1Id: deterministicUuidV5('healthtech:seed:patient-alpha-001'),
    patient2Id: deterministicUuidV5('healthtech:seed:patient-alpha-002'),
    accountCashId: deterministicUuidV5('healthtech:seed:account-alpha-cash'),
    accountBankId: deterministicUuidV5('healthtech:seed:account-alpha-bank'),
    locationMainId: deterministicUuidV5('healthtech:seed:location-alpha-main'),
    productImplantId: deterministicUuidV5('healthtech:seed:product-alpha-implant'),
    stockBalanceId: deterministicUuidV5('healthtech:seed:stock-alpha-implant'),
    budgetId: deterministicUuidV5('healthtech:seed:budget-alpha-001'),
    clinicalNoteId: deterministicUuidV5('healthtech:seed:note-alpha-001'),
    crmChannelId: deterministicUuidV5('healthtech:seed:crm-channel-alpha-01'),
  },
  orgB: {
    organizationId: deterministicUuidV5('healthtech:seed:org-beta'),
    clinicId: deterministicUuidV5('healthtech:seed:clinic-beta-01'),
    userId: deterministicUuidV5('healthtech:seed:user-beta-01'),
    professionalId: deterministicUuidV5('healthtech:seed:prof-beta-01'),
    patient1Id: deterministicUuidV5('healthtech:seed:patient-beta-001'),
  },
};

export async function runDemoPostgresSeed(connectionString: string): Promise<void> {
  const pool = new Pool({ connectionString });
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // Organização A (Clínica Demo Alpha)
    const a = DEMO_POSTGRES_SEED_IDS.orgA;
    await client.query(`SELECT set_config('app.current_organization_id', $1, true)`, [
      a.organizationId,
    ]);

    await client.query(
      `INSERT INTO organizations (id, name, slug) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING`,
      [a.organizationId, 'Organização Demo Alpha', 'org-demo-alpha']
    );
    await client.query(
      `INSERT INTO users (id, name, email) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING`,
      [a.userId, 'Profissional Demo Alpha', 'alpha.demo@example.com']
    );
    await client.query(
      `INSERT INTO user_organization_memberships (id, organization_id, user_id, role)
       VALUES ($1, $2, $3, 'demo_admin') ON CONFLICT (organization_id, user_id) DO NOTHING`,
      [deterministicUuidV5('healthtech:seed:membership-alpha'), a.organizationId, a.userId]
    );
    await client.query(
      `INSERT INTO clinics (id, organization_id, name, trade_name, phone, email, address, business_hours, timezone)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'America/Maceio') ON CONFLICT (id) DO NOTHING`,
      [
        a.clinicId,
        a.organizationId,
        'Clínica Demo Alpha Ltda',
        'Clínica Demo Alpha',
        '(82) 99999-0001',
        'contato.alpha@example.com',
        'Av. Demonstrativa, 100 — Maceió/AL',
        'Seg–Sex 08:00–18:00',
      ]
    );
    await client.query(
      `INSERT INTO professionals (id, organization_id, clinic_id, user_id, name, category, specialty, council, registration_number, phone, email)
       VALUES
         ($1, $2, $3, $4, 'Dr. Demo Cirurgião-Dentista', 'Odontologia', 'Implantodontia', 'CRO-AL', 'DEMO-0001', '(82) 99999-1001', 'dentista.alpha@example.com'),
         ($5, $2, $3, NULL, 'Dra. Demo Pediatra', 'Medicina', 'Pediatria', 'CRM-AL', 'DEMO-0002', '(82) 99999-1002', 'pediatra.alpha@example.com')
       ON CONFLICT (id) DO NOTHING`,
      [a.professionalDentistId, a.organizationId, a.clinicId, a.userId, a.professionalPediatricianId]
    );
    await client.query(
      `INSERT INTO patients (id, organization_id, clinic_id, internal_code, full_name, birth_date, sex, phone, email, status)
       VALUES
         ($1, $2, $3, 'PAC-0001', 'Paciente Demo Alpha 001', '1988-05-12', 'feminino', '(82) 98888-0001', 'pac.alpha001@example.com', 'active'),
         ($4, $2, $3, 'PAC-0002', 'Paciente Demo Alpha 002', '2018-09-20', 'masculino', '(82) 98888-0002', 'pac.alpha002@example.com', 'active')
       ON CONFLICT (id) DO NOTHING`,
      [a.patient1Id, a.organizationId, a.clinicId, a.patient2Id]
    );
    await client.query(
      `INSERT INTO financial_accounts (id, organization_id, clinic_id, name, account_type, initial_balance_cents, initial_balance_date, current_balance_cents)
       VALUES
         ($1, $2, $3, 'Caixa Recepção Demo', 'cash', 100000, '2026-01-01', 100000),
         ($4, $2, $3, 'Conta Bancária Demo', 'bank', 500000, '2026-01-01', 500000)
       ON CONFLICT (id) DO NOTHING`,
      [a.accountCashId, a.organizationId, a.clinicId, a.accountBankId]
    );
    await client.query(
      `INSERT INTO budgets (id, organization_id, clinic_id, patient_id, title, status, subtotal_cents, discount_cents, total_cents)
       VALUES ($1, $2, $3, $4, 'Orçamento Demo Implante', 'aceito', 250000, 0, 250000)
       ON CONFLICT (id) DO NOTHING`,
      [a.budgetId, a.organizationId, a.clinicId, a.patient1Id]
    );
    await client.query(
      `INSERT INTO inventory_locations (id, organization_id, clinic_id, name)
       VALUES ($1, $2, $3, 'Almoxarifado Demo Alpha') ON CONFLICT (id) DO NOTHING`,
      [a.locationMainId, a.organizationId, a.clinicId]
    );
    await client.query(
      `INSERT INTO inventory_products (id, organization_id, sku, name, category, base_unit, average_unit_cost_cents)
       VALUES ($1, $2, 'IMP-DEMO-01', 'Implante Titânio Demo', 'Implantodontia', 'un', 45000)
       ON CONFLICT (id) DO NOTHING`,
      [a.productImplantId, a.organizationId]
    );
    await client.query(
      `INSERT INTO inventory_stock_balances (id, organization_id, product_id, location_id, ownership_type, quantity_scaled)
       VALUES ($1, $2, $3, $4, 'clinica', 10000)
       ON CONFLICT (organization_id, product_id, location_id, lot_id, ownership_type) DO NOTHING`,
      [a.stockBalanceId, a.organizationId, a.productImplantId, a.locationMainId]
    );
    await client.query(
      `INSERT INTO crm_acquisition_channels (id, organization_id, name, category)
       VALUES ($1, $2, 'Indicação Demo', 'organico') ON CONFLICT (id) DO NOTHING`,
      [a.crmChannelId, a.organizationId]
    );

    // Organização B (Clínica Demo Beta — para testes negativos de isolamento entre organizações)
    const b = DEMO_POSTGRES_SEED_IDS.orgB;
    await client.query(`SELECT set_config('app.current_organization_id', $1, true)`, [
      b.organizationId,
    ]);

    await client.query(
      `INSERT INTO organizations (id, name, slug) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING`,
      [b.organizationId, 'Organização Demo Beta', 'org-demo-beta']
    );
    await client.query(
      `INSERT INTO users (id, name, email) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING`,
      [b.userId, 'Profissional Demo Beta', 'beta.demo@example.com']
    );
    await client.query(
      `INSERT INTO user_organization_memberships (id, organization_id, user_id, role)
       VALUES ($1, $2, $3, 'demo_admin') ON CONFLICT (organization_id, user_id) DO NOTHING`,
      [deterministicUuidV5('healthtech:seed:membership-beta'), b.organizationId, b.userId]
    );
    await client.query(
      `INSERT INTO clinics (id, organization_id, name, trade_name, phone, email, address, business_hours, timezone)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'America/Maceio') ON CONFLICT (id) DO NOTHING`,
      [
        b.clinicId,
        b.organizationId,
        'Clínica Demo Beta Ltda',
        'Clínica Demo Beta',
        '(82) 99999-0002',
        'contato.beta@example.com',
        'Rua Fictícia Beta, 200 — Maceió/AL',
        'Seg–Sex 08:00–18:00',
      ]
    );
    await client.query(
      `INSERT INTO professionals (id, organization_id, clinic_id, user_id, name, category, specialty, council, registration_number, phone, email)
       VALUES ($1, $2, $3, $4, 'Dr. Demo Beta Clínico', 'Odontologia', 'Clínica Geral', 'CRO-AL', 'DEMO-9001', '(82) 99999-2001', 'clinico.beta@example.com')
       ON CONFLICT (id) DO NOTHING`,
      [b.professionalId, b.organizationId, b.clinicId, b.userId]
    );
    await client.query(
      `INSERT INTO patients (id, organization_id, clinic_id, internal_code, full_name, birth_date, sex, phone, email, status)
       VALUES ($1, $2, $3, 'PAC-0001', 'Paciente Demo Beta 001', '1992-03-15', 'feminino', '(82) 98888-9001', 'pac.beta001@example.com', 'active')
       ON CONFLICT (id) DO NOTHING`,
      [b.patient1Id, b.organizationId, b.clinicId]
    );

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

const isMain =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve('database/seeds/seed.ts');

if (isMain) {
  loadLocalEnvFile();
  const url = process.env.DATABASE_ADMIN_URL || process.env.DATABASE_URL;
  if (!url) {
    console.error('Erro: defina DATABASE_ADMIN_URL ou DATABASE_URL para executar seeds.');
    process.exit(1);
  }
  runDemoPostgresSeed(url)
    .then(() => {
      console.log(
        JSON.stringify(
          {
            ok: true,
            seededOrganizations: [
              DEMO_POSTGRES_SEED_IDS.orgA.organizationId,
              DEMO_POSTGRES_SEED_IDS.orgB.organizationId,
            ],
          },
          null,
          2
        )
      );
    })
    .catch((err) => {
      console.error('Falha ao executar seed:', err instanceof Error ? err.message : err);
      process.exit(1);
    });
}
