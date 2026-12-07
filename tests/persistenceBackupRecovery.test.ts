import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createDemoSeedData } from '../src/data/seedData';
import { validateStoreReferentialIntegrity } from '../src/domain/storeIntegrityRules';
import { setPersistenceModeOverrideForTests } from '../src/lib/persistenceMode';
import { APP_STORAGE_KEY } from '../src/lib/storage';
import { clinicService } from '../src/services/clinicService';
import { inventoryService } from '../src/services/inventoryService';
import { runDemoBackupImportPipeline } from '../server/src/services/backupImportService';
import type { StorageSchemaV1 } from '../src/types/models';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  public failNextSetItemForKey: string | null = null;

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
    if (this.failNextSetItemForKey === key) {
      this.failNextSetItemForKey = null;
      throw new Error('QuotaExceededError: limite de armazenamento atingido (simulação).');
    }
    this.map.set(key, String(value));
  }
}

function resetTestLocalStorage(): MemoryStorage {
  const storage = new MemoryStorage();
  Object.defineProperty(globalThis, 'localStorage', {
    value: storage,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'window', {
    value: { localStorage: storage },
    configurable: true,
    writable: true,
  });
  setPersistenceModeOverrideForTests(null);
  return storage;
}

test('I016-1: Seed inicial passa 100% na validação referencial e cross-tenant expandida', () => {
  const seed = createDemoSeedData();
  const integrity = validateStoreReferentialIntegrity(seed);
  assert.equal(integrity.valid, true, `Erros inesperados no seed: ${integrity.errors.join(' | ')}`);
  assert.equal(integrity.errors.length, 0);
});

test('I016-2: Exportação e restauração preservam 100% das entidades (incluindo I009 procedureExecutions e externalMaterialWithdrawals) com SHA-256 e IDs estáveis', async () => {
  resetTestLocalStorage();
  const snapRes = await clinicService.loadSnapshot();
  assert.equal(snapRes.ok, true);
  const snap = snapRes.data!;

  // Cria uma execução clínica (I009) e uma retirada externa (maleta) para validar preservação integral
  const product = (snap.inventoryProducts ?? [])[0]!;
  const invLocations = snap.inventoryLocations ?? [];
  const invLoc = invLocations[0]!;
  const externalLoc = invLocations[1] ?? invLoc;
  const serviceLoc = (snap.serviceLocations ?? [])[0];
  const patient = snap.patients[0]!;
  const prof = snap.professionals[0]!;
  const proc = snap.procedures[0]!;
  const today = new Date().toISOString().slice(0, 10);
  const actor = { userId: prof.id, name: prof.name, professionalId: prof.id };

  // Garante saldo disponível no local de origem e segundo local externo caso necessário
  let targetExternalLocId = externalLoc.id;
  if (targetExternalLocId === invLoc.id) {
    const extRes = await inventoryService.createOrUpdateLocation({
      name: 'Maleta Externa I016',
      type: 'maleta_cirurgica',
      active: true,
    });
    assert.equal(extRes.ok, true, extRes.error);
    targetExternalLocId = extRes.data!.id;
  }

  const stockRes = await inventoryService.recordStockEntry(
    {
      productId: product.id,
      locationId: invLoc.id,
      ownership: 'clinica',
      movementType: 'entrada_inicial',
      inputQty: 10,
      inputUnit: product.consumptionUnit,
      unitConsumptionCostCents: 1200,
      movementDate: today,
      newLot: {
        lotNumber: 'LOTE-I016-01',
        expirationDate: '2029-12-31',
      },
      justification: 'Saldo inicial teste I016',
    },
    actor
  );
  assert.equal(stockRes.ok, true, stockRes.error);
  const createdLotId = stockRes.data?.lot?.id;

  const wdRes = await inventoryService.createExternalMaterialWithdrawal(
    {
      sourceLocationId: invLoc.id,
      externalLocationId: targetExternalLocId,
      serviceLocationNameSnapshot: serviceLoc?.name,
      professionalId: prof.id,
      withdrawalDate: today,
      justification: 'Maleta cirúrgica I016 teste',
      items: [
        {
          productId: product.id,
          lotId: createdLotId,
          ownership: 'clinica',
          quantity: 2,
        },
      ],
    },
    actor
  );
  assert.equal(wdRes.ok, true, wdRes.error);

  const execRes = await inventoryService.confirmProcedureMaterialConsumption(
    {
      patientId: patient.id,
      professionalId: prof.id,
      procedureId: proc.id,
      serviceLocationId: serviceLoc?.id,
      executedAt: today,
      explicitConfirmation: true,
      notes: 'Execução clínica para teste de backup I016',
      items: [
        {
          productId: product.id,
          lotId: createdLotId,
          locationId: invLoc.id,
          ownership: 'clinica',
          actualQty: 1,
        },
      ],
    },
    actor
  );
  assert.equal(execRes.ok, true, execRes.error);
  const createdExecId = execRes.data!.execution.id;

  const exported = await clinicService.exportDemoBackup({
    includeAttachmentBinaries: false,
    effectivePermissions: ['data.export'],
  });
  assert.equal(exported.ok, true, exported.error);
  assert.equal(exported.data!.summary.checksumStatus, 'verified_sha256');
  assert.ok(exported.data!.summary.payloadSha256 && exported.data!.summary.payloadSha256.length === 64);
  assert.ok(exported.data!.summary.procedureExecutionsCount >= 1);
  assert.ok(exported.data!.summary.externalWithdrawalsCount >= 1);

  // Reinicia store local (apagando os registros recém-criados) e restaura o backup exportado
  await clinicService.resetDemoData();
  const afterReset = await clinicService.loadSnapshot();
  assert.equal(
    (afterReset.data!.procedureExecutions ?? []).some((e) => e.id === createdExecId),
    false
  );

  const imported = await clinicService.importDemoBackup(exported.data!.jsonString, {
    effectivePermissions: ['organization.manage'],
  });
  assert.equal(imported.ok, true, imported.error);
  assert.equal(imported.data!.safetyBackupRecorded, true);
  assert.equal(
    (imported.data!.snapshot.procedureExecutions ?? []).some((e) => e.id === createdExecId),
    true,
    'procedureExecutions deve ser preservado com o mesmo UUID após restauração'
  );
  assert.equal(
    (imported.data!.snapshot.externalMaterialWithdrawals ?? []).some((w) => w.id === wdRes.data!.id),
    true,
    'externalMaterialWithdrawals deve ser preservado com o mesmo UUID após restauração'
  );
});

test('I016-3: Backup adulterado (SHA-256 inválido), esquema incompatível e formato corrompido são rejeitados; backup legado sem hash continua compatível', async () => {
  resetTestLocalStorage();
  await clinicService.loadSnapshot();

  const exported = await clinicService.exportDemoBackup({ includeAttachmentBinaries: false });
  assert.equal(exported.ok, true);

  // Adulteração de 1 caractere dentro de um nome de paciente mantendo payloadSha256 antigo
  const parsed = JSON.parse(exported.data!.jsonString) as {
    payloadSha256?: string;
    store: StorageSchemaV1;
  };
  parsed.store.patients[0].fullName = 'Paciente Adulterado Indevidamente';
  const tamperedRes = clinicService.validateDemoBackupPayload(JSON.stringify(parsed));
  assert.equal(tamperedRes.ok, false);
  assert.match(tamperedRes.error ?? '', /SHA-256|adulterado|corrompido/i);

  // Backward compatibility: backup legado sem payloadSha256 deve ser aceito como legacy_unhashed
  delete parsed.payloadSha256;
  const legacyRes = clinicService.validateDemoBackupPayload(JSON.stringify(parsed));
  assert.equal(legacyRes.ok, true, legacyRes.error);
  assert.equal(legacyRes.data!.summary.checksumStatus, 'legacy_unhashed');
  assert.equal(legacyRes.data!.summary.isLegacyFormat, true);

  // Versão de esquema futura/incompatível deve ser rejeitada
  const futureStore = { ...parsed.store, schemaVersion: '99.0.0' };
  const futureRes = clinicService.validateDemoBackupPayload(JSON.stringify({ store: futureStore }));
  assert.equal(futureRes.ok, false);
  assert.match(futureRes.error ?? '', /incompatível/i);

  // JSON malformado deve ser rejeitado
  const malformedRes = clinicService.validateDemoBackupPayload('{invalid-json');
  assert.equal(malformedRes.ok, false);
});

test('I016-4: Validação rejeita registros órfãos, IDs duplicados e violações cross-tenant', () => {
  const baseStore = createDemoSeedData();

  // 1) Cross-tenant: agendamento na org-A apontando para paciente com organizationId diferente
  const crossTenantStore: StorageSchemaV1 = structuredClone(baseStore);
  crossTenantStore.organizations.push({
    ...crossTenantStore.organizations[0],
    id: '00000000-0000-4000-8000-000000000999',
    name: 'Outra Organização',
    slug: 'outra-org',
  });
  crossTenantStore.clinics.push({
    ...crossTenantStore.clinics[0],
    id: '00000000-0000-4000-8000-000000000998',
    organizationId: '00000000-0000-4000-8000-000000000999',
    name: 'Clínica Outra Org',
  });
  crossTenantStore.patients[0] = {
    ...crossTenantStore.patients[0],
    organizationId: '00000000-0000-4000-8000-000000000999',
    clinicId: '00000000-0000-4000-8000-000000000998',
  };
  const crossRes = validateStoreReferentialIntegrity(crossTenantStore);
  assert.equal(crossRes.valid, false);
  assert.ok(
    crossRes.errors.some((e) => /cross-tenant|outra organização/i.test(e)),
    `Esperava erro cross-tenant, obteve: ${crossRes.errors.join(' | ')}`
  );

  // 2) IDs duplicados
  const dupStore: StorageSchemaV1 = structuredClone(baseStore);
  dupStore.patients.push({ ...dupStore.patients[0] });
  const dupRes = validateStoreReferentialIntegrity(dupStore);
  assert.equal(dupRes.valid, false);
  assert.ok(dupRes.errors.some((e) => /duplicado/i.test(e)));

  // 3) Registro órfão em clinicalNotes
  const orphanStore: StorageSchemaV1 = structuredClone(baseStore);
  orphanStore.clinicalNotes.push({
    ...orphanStore.clinicalNotes[0],
    id: '00000000-0000-4000-8000-000000000777',
    patientId: '00000000-0000-4000-8000-000000000778',
  });
  const orphanRes = validateStoreReferentialIntegrity(orphanStore);
  assert.equal(orphanRes.valid, false);
  assert.ok(orphanRes.errors.some((e) => /paciente inexistente/i.test(e)));
});

test('I016-5: Controle de acesso (RBAC) e separação estrita demo_local vs backend_dev bloqueiam operações indevidas', async () => {
  resetTestLocalStorage();
  await clinicService.loadSnapshot();

  // Sem permissão adequada -> rejeita exportação, importação e rollback
  const deniedExport = await clinicService.exportDemoBackup({
    effectivePermissions: ['patients.view', 'agenda.view'],
  });
  assert.equal(deniedExport.ok, false);
  assert.match(deniedExport.error ?? '', /Acesso negado/i);

  const allowedExport = await clinicService.exportDemoBackup({
    effectivePermissions: ['data.export'],
  });
  assert.equal(allowedExport.ok, true);

  const deniedImport = await clinicService.importDemoBackup(allowedExport.data!.jsonString, {
    effectivePermissions: ['patients.view'],
  });
  assert.equal(deniedImport.ok, false);
  assert.match(deniedImport.error ?? '', /Acesso negado/i);

  // Modo backend_dev -> bloqueia operações locais explicitamente
  setPersistenceModeOverrideForTests('backend_dev');
  try {
    const backendExport = await clinicService.exportDemoBackup({
      effectivePermissions: ['organization.manage'],
    });
    assert.equal(backendExport.ok, false);
    assert.match(backendExport.error ?? '', /indisponível no modo backend/i);

    const backendImport = await clinicService.importDemoBackup(allowedExport.data!.jsonString, {
      effectivePermissions: ['organization.manage'],
    });
    assert.equal(backendImport.ok, false);
    assert.match(backendImport.error ?? '', /indisponível no modo backend/i);

    const backendReset = await clinicService.resetDemoData();
    assert.equal(backendReset.ok, false);
  } finally {
    setPersistenceModeOverrideForTests(null);
  }
});

test('I016-6: Falha de gravação (quota), proteção contra escrita concorrente (stale fingerprint) e rollback recuperável', async () => {
  const storage = resetTestLocalStorage();
  await clinicService.loadSnapshot();

  // Cria um paciente "Antes do Backup" no estado atual
  const originalPatientRes = await clinicService.createQuickPatient({
    fullName: 'Paciente Estado Original I016',
    phone: '(82) 99100-1122',
  });
  assert.equal(originalPatientRes.ok, true);
  const originalPatientId = originalPatientRes.data!.id;

  // Exporta um backup com esse paciente
  const backupBefore = await clinicService.exportDemoBackup({ includeAttachmentBinaries: false });
  assert.equal(backupBefore.ok, true);

  // Cria um segundo paciente apenas no estado atual (que não existe no backupBefore)
  const newerPatientRes = await clinicService.createQuickPatient({
    fullName: 'Paciente Recente Pós-Backup I016',
    phone: '(82) 99100-3344',
  });
  assert.equal(newerPatientRes.ok, true);
  const newerPatientId = newerPatientRes.data!.id;

  // 1) Stale fingerprint: captura fingerprint, altera store, e tenta importar com fingerprint antigo
  const staleFpRes = await clinicService.computeCurrentStoreFingerprint();
  assert.equal(staleFpRes.ok, true);

  await clinicService.createQuickPatient({
    fullName: 'Paciente Concorrente Aba 2',
    phone: '(82) 99100-5566',
  });

  const staleImport = await clinicService.importDemoBackup(backupBefore.data!.jsonString, {
    expectedStoreFingerprint: staleFpRes.data,
    effectivePermissions: ['organization.manage'],
  });
  assert.equal(staleImport.ok, false);
  assert.match(staleImport.error ?? '', /alterados por outra ação|Revalide/i);

  // 2) Simula falha de escrita (QuotaExceededError) no saveStore -> nenhum falso sucesso e estado anterior preservado
  const freshFpRes = await clinicService.computeCurrentStoreFingerprint();
  storage.failNextSetItemForKey = APP_STORAGE_KEY;
  const failedImport = await clinicService.importDemoBackup(backupBefore.data!.jsonString, {
    expectedStoreFingerprint: freshFpRes.data,
    effectivePermissions: ['organization.manage'],
  });
  assert.equal(failedImport.ok, false);
  const afterFailureSnap = await clinicService.loadSnapshot();
  assert.equal(
    afterFailureSnap.data!.patients.some((p) => p.id === newerPatientId),
    true,
    'Estado anterior deve permanecer intacto após falha de escrita'
  );

  // 3) Importação bem-sucedida -> substitui estado e grava cópia de segurança; rollback recupera estado anterior
  const okImport = await clinicService.importDemoBackup(backupBefore.data!.jsonString, {
    effectivePermissions: ['organization.manage'],
  });
  assert.equal(okImport.ok, true, okImport.error);
  assert.equal(
    okImport.data!.snapshot.patients.some((p) => p.id === newerPatientId),
    false
  );
  assert.equal(
    okImport.data!.snapshot.patients.some((p) => p.id === originalPatientId),
    true
  );

  const safetySummaryRes = await clinicService.getSafetyBackupSummary();
  assert.equal(safetySummaryRes.ok, true);
  assert.ok(safetySummaryRes.data, 'Cópia de segurança prévia deve estar disponível');

  const rollbackRes = await clinicService.rollbackToSafetyBackup({
    effectivePermissions: ['organization.manage'],
  });
  assert.equal(rollbackRes.ok, true, rollbackRes.error);
  assert.equal(
    rollbackRes.data!.snapshot.patients.some((p) => p.id === newerPatientId),
    true,
    'Rollback deve recuperar integralmente os pacientes anteriores à restauração'
  );

  // Após rollback, cópia de segurança é limpa
  const afterRollbackSafety = await clinicService.getSafetyBackupSummary();
  assert.equal(afterRollbackSafety.data, null);
});

test('I016-7: Pipeline servidor de importação (10 etapas) aceita formato wrapper.store, valida SHA-256 e rejeita adulteração', async () => {
  resetTestLocalStorage();
  await clinicService.loadSnapshot();

  const exported = await clinicService.exportDemoBackup({ includeAttachmentBinaries: false });
  assert.equal(exported.ok, true);

  const dryRun = await runDemoBackupImportPipeline({
    rawPayload: exported.data!.jsonString,
    confirmImport: false,
  });
  assert.equal(dryRun.ok, true, dryRun.inconsistencies.join(' | '));
  assert.equal(dryRun.dryRun, true);
  assert.equal(dryRun.committed, false);
  assert.equal(dryRun.payloadChecksumVerified, true);
  assert.equal(typeof dryRun.beforeCounts.procedureExecutions, 'number');
  assert.equal(typeof dryRun.beforeCounts.externalMaterialWithdrawals, 'number');

  // Adultera payload e garante rejeição na etapa 2
  const tampered = JSON.parse(exported.data!.jsonString) as { store: StorageSchemaV1 };
  tampered.store.patients[0].fullName = 'Adulterado Server Test';
  const tamperedRun = await runDemoBackupImportPipeline({
    rawPayload: JSON.stringify(tampered),
    confirmImport: false,
  });
  assert.equal(tamperedRun.ok, false);
  assert.equal(tamperedRun.payloadChecksumVerified, false);
});

test('I016-8: Migração SQL local 021 existe com DDL idempotente, RLS forçado, auditoria append-only e proteção não destrutiva de CPF', () => {
  const migrationPath = path.resolve(
    process.cwd(),
    'database/migrations/021_persistence_backup_and_cpf_uniqueness.sql'
  );
  assert.equal(fs.existsSync(migrationPath), true, 'Migração 021 deve existir');
  const sql = fs.readFileSync(migrationPath, 'utf-8');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS backup_import_audit_logs/i);
  assert.match(sql, /FORCE ROW LEVEL SECURITY/i);
  assert.match(sql, /REVOKE UPDATE, DELETE ON TABLE backup_import_audit_logs/i);
  assert.match(sql, /idx_patients_org_cpf_digits_unique/i);
  assert.match(sql, /RAISE NOTICE/i);
});
