import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { ROLE_CATALOG, resolveEffectivePermissions } from '../shared/rbacCatalog';
import {
  CLINICAL_DOCUMENT_STARTER_TEMPLATES,
  DEFAULT_DOCUMENT_CENTER_FILTERS,
  computeDocumentCenterSummary,
  filterAndSortClinicalDocuments,
} from '../src/domain/documentCenterRules';
import { validateStoreReferentialIntegrity } from '../src/domain/storeIntegrityRules';
import { clinicStoreRepository } from '../src/repositories/persistenceAdapter';
import { clinicService } from '../src/services/clinicService';
import { documentCenterService } from '../src/services/documentCenterService';
import type { Patient, Professional } from '../src/types/models';

class MockStorage implements Storage {
  private map = new Map<string, string>();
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
    this.map.set(key, value);
  }
}

let storage: MockStorage;

beforeEach(async () => {
  storage = new MockStorage();
  Object.defineProperty(globalThis, 'window', {
    value: { localStorage: storage },
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'localStorage', {
    value: storage,
    configurable: true,
    writable: true,
  });
  const res = await clinicService.loadSnapshot();
  assert.equal(res.ok, true, res.error);
});

describe('Pacote 019-A — Central de Documentos Demonstrativos (V0.12.0)', () => {
  it('1. lista documentos existentes do seed preservando dados prévios e calcula KPIs dinamicamente', async () => {
    const listRes = await documentCenterService.listDocuments();
    assert.equal(listRes.ok, true, listRes.error);
    const docs = listRes.data!;
    assert.ok(docs.length >= 4, 'Deve conter documentos sintéticos iniciais (rascunhos e finalizados)');

    const summary = computeDocumentCenterSummary(docs);
    assert.equal(summary.totalCount, docs.length);
    assert.equal(summary.draftCount + summary.finalizedCount, docs.length);
    assert.ok(summary.draftCount >= 2);
    assert.ok(summary.finalizedCount >= 2);
    assert.ok(summary.uniquePatientCount >= 4);
  });

  it('2. filtra e pesquisa documentos por título, conteúdo, paciente, código interno, tipo, situação e profissional', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const patientMap = new Map<string, Patient>(snap.patients.map((p) => [p.id, p]));
    const profMap = new Map<string, Professional>(snap.professionals.map((p) => [p.id, p]));

    const draftsOnly = filterAndSortClinicalDocuments(
      snap.clinicalDocuments,
      { ...DEFAULT_DOCUMENT_CENTER_FILTERS, status: 'draft' },
      patientMap,
      profMap
    );
    assert.ok(draftsOnly.length >= 2);
    assert.ok(draftsOnly.every((d) => d.status === 'draft'));

    const finalizedOnly = filterAndSortClinicalDocuments(
      snap.clinicalDocuments,
      { ...DEFAULT_DOCUMENT_CENTER_FILTERS, status: 'finalized' },
      patientMap,
      profMap
    );
    assert.ok(finalizedOnly.length >= 2);
    assert.ok(finalizedOnly.every((d) => d.status === 'finalized'));

    const byType = filterAndSortClinicalDocuments(
      snap.clinicalDocuments,
      { ...DEFAULT_DOCUMENT_CENTER_FILTERS, documentType: 'termo_demo' },
      patientMap,
      profMap
    );
    assert.ok(byType.length >= 1);
    assert.ok(byType.every((d) => d.documentType === 'termo_demo'));

    // Pesquisa tolerante a acentos e caixa (ex.: "declaracao" encontra "Declaração")
    const byQueryAccentInsensitive = filterAndSortClinicalDocuments(
      snap.clinicalDocuments,
      { ...DEFAULT_DOCUMENT_CENTER_FILTERS, query: 'declaracao' },
      patientMap,
      profMap
    );
    assert.ok(byQueryAccentInsensitive.length >= 1);

    // Pesquisa pelo código interno do paciente 0
    const p0 = snap.patients[0]!;
    const byInternalCode = filterAndSortClinicalDocuments(
      snap.clinicalDocuments,
      { ...DEFAULT_DOCUMENT_CENTER_FILTERS, query: p0.internalCode },
      patientMap,
      profMap
    );
    assert.ok(byInternalCode.length >= 1);
    assert.ok(byInternalCode.every((d) => d.patientId === p0.id));

    // Ordenação por título A-Z
    const sortedByTitle = filterAndSortClinicalDocuments(
      snap.clinicalDocuments,
      { ...DEFAULT_DOCUMENT_CENTER_FILTERS, sortBy: 'title_asc' },
      patientMap,
      profMap
    );
    for (let i = 1; i < sortedByTitle.length; i += 1) {
      assert.ok(
        sortedByTitle[i - 1]!.title.localeCompare(sortedByTitle[i]!.title, 'pt-BR') <= 0
      );
    }
  });

  it('3. cria rascunho vinculado a paciente/profissional válidos e rejeita vínculos inválidos ou cruzados', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const p0 = snap.patients[0]!;
    const p1 = snap.patients[1]!;
    const prof = snap.professionals[0]!;
    const p0Appt = snap.appointments.find((a) => a.patientId === p0.id);
    assert.ok(p0Appt, 'Deve existir agendamento para paciente 0 no seed');

    // Campos vazios rejeitados
    const emptyRes = await documentCenterService.createDocument({
      patientId: p0.id,
      professionalId: prof.id,
      title: '   ',
      documentType: 'declaracao_demo',
      content: 'Texto',
      finalize: false,
    });
    assert.equal(emptyRes.ok, false);

    // Atendimento de outro paciente rejeitado
    const crossPatientRes = await documentCenterService.createDocument({
      patientId: p1.id,
      professionalId: prof.id,
      appointmentId: p0Appt.id,
      title: 'Documento com vínculo cruzado',
      documentType: 'relatorio_demo',
      content: 'Não deve permitir vincular consulta do paciente 0 ao paciente 1.',
      finalize: false,
    });
    assert.equal(crossPatientRes.ok, false);

    // Criação válida de rascunho
    const createdRes = await documentCenterService.createDocument({
      patientId: p0.id,
      professionalId: prof.id,
      appointmentId: p0Appt.id,
      title: 'Relatório Demonstrativo Novo',
      documentType: 'relatorio_demo',
      content: 'Conteúdo inicial do rascunho demonstrativo.',
      finalize: false,
    });
    assert.equal(createdRes.ok, true, createdRes.error);
    assert.equal(createdRes.data!.status, 'draft');
    assert.equal(createdRes.data!.patientId, p0.id);
    assert.equal(createdRes.data!.appointmentId, p0Appt.id);
  });

  it('4. permite editar rascunho existente e persiste alterações sem afetar outros registros', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const draft = snap.clinicalDocuments.find((d) => d.status === 'draft');
    assert.ok(draft, 'Deve existir ao menos um rascunho no seed');

    const altProf = snap.professionals.find((p) => p.id !== draft.professionalId) ?? snap.professionals[0]!;
    const updatedRes = await documentCenterService.updateDraftDocument(draft.id, {
      professionalId: altProf.id,
      documentType: 'relatorio_demo',
      title: 'Rascunho Revisado na Central',
      content: 'Conteúdo atualizado após revisão demonstrativa.',
    });
    assert.equal(updatedRes.ok, true, updatedRes.error);
    assert.equal(updatedRes.data!.status, 'draft');
    assert.equal(updatedRes.data!.title, 'Rascunho Revisado na Central');
    assert.equal(updatedRes.data!.documentType, 'relatorio_demo');
    assert.equal(updatedRes.data!.professionalId, altProf.id);

    // Verifica persistência real no store
    const reloaded = (await documentCenterService.listDocuments()).data!;
    const found = reloaded.find((d) => d.id === draft.id);
    assert.equal(found?.title, 'Rascunho Revisado na Central');
    assert.equal(found?.content, 'Conteúdo atualizado após revisão demonstrativa.');
  });

  it('5. finaliza rascunho e bloqueia edição, refinalização ou exclusão de documento finalizado', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const draft = snap.clinicalDocuments.find((d) => d.status === 'draft')!;

    const finalizedRes = await documentCenterService.finalizeDraftDocument(draft.id);
    assert.equal(finalizedRes.ok, true, finalizedRes.error);
    assert.equal(finalizedRes.data!.status, 'finalized');

    // Bloqueia edição pós-finalização
    const editAttempt = await documentCenterService.updateDraftDocument(draft.id, {
      professionalId: draft.professionalId,
      documentType: draft.documentType,
      title: 'Tentativa de adulteração',
      content: 'Não permitido',
    });
    assert.equal(editAttempt.ok, false);

    // Bloqueia refinalização
    const refinalizeAttempt = await documentCenterService.finalizeDraftDocument(draft.id);
    assert.equal(refinalizeAttempt.ok, false);

    // Bloqueia exclusão de finalizado
    const deleteAttempt = await documentCenterService.deleteDraftDocument(draft.id);
    assert.equal(deleteAttempt.ok, false);
  });

  it('6. descarta rascunho sem referências e bloqueia exclusão de rascunho referenciado por caso cirúrgico', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const p0 = snap.patients[0]!;
    const prof = snap.professionals[0]!;

    const tempDraftRes = await documentCenterService.createDocument({
      patientId: p0.id,
      professionalId: prof.id,
      title: 'Rascunho Temporário Descartável',
      documentType: 'outro',
      content: 'Será descartado.',
      finalize: false,
    });
    assert.equal(tempDraftRes.ok, true);
    const tempId = tempDraftRes.data!.id;

    const delOk = await documentCenterService.deleteDraftDocument(tempId);
    assert.equal(delOk.ok, true, delOk.error);
    const afterDel = (await documentCenterService.listDocuments()).data!;
    assert.equal(afterDel.some((d) => d.id === tempId), false);

    // Cria rascunho e vincula a um caso cirúrgico existente para testar guarda referencial
    const linkedDraftRes = await documentCenterService.createDocument({
      patientId: p0.id,
      professionalId: prof.id,
      title: 'Rascunho Vinculado a Caso Cirúrgico',
      documentType: 'termo_demo',
      content: 'Referenciado em cirurgia.',
      finalize: false,
    });
    assert.equal(linkedDraftRes.ok, true);
    const linkedId = linkedDraftRes.data!.id;

    const store = (await clinicStoreRepository.getStore()).data!;
    if ((store.surgicalCases ?? []).length > 0) {
      const updatedCases = store.surgicalCases!.map((sc, idx) =>
        idx === 0
          ? { ...sc, linkedDocumentIds: [...(sc.linkedDocumentIds ?? []), linkedId] }
          : sc
      );
      await clinicStoreRepository.saveStore({ ...store, surgicalCases: updatedCases });

      const blockedDel = await documentCenterService.deleteDraftDocument(linkedId);
      assert.equal(blockedDel.ok, false);
      assert.match(blockedDel.error ?? '', /caso cirúrgico/i);
    }
  });

  it('7. duplica documento finalizado como novo rascunho sem alterar o registro original', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const finalized = snap.clinicalDocuments.find((d) => d.status === 'finalized')!;

    const dupRes = await documentCenterService.duplicateAsDraft(finalized.id);
    assert.equal(dupRes.ok, true, dupRes.error);
    const copy = dupRes.data!;

    assert.notEqual(copy.id, finalized.id);
    assert.equal(copy.status, 'draft');
    assert.equal(copy.patientId, finalized.patientId);
    assert.equal(copy.content, finalized.content);
    assert.ok(copy.title.includes('(Cópia)'));

    const allDocs = (await documentCenterService.listDocuments()).data!;
    const originalAfter = allDocs.find((d) => d.id === finalized.id)!;
    assert.equal(originalAfter.status, 'finalized');
    assert.equal(originalAfter.title, finalized.title);
  });

  it('8. gera textos-base demonstrativos para todos os tipos sem introduzir HTML ou alegação de validade legal', () => {
    for (const template of Object.values(CLINICAL_DOCUMENT_STARTER_TEMPLATES)) {
      const content = template.buildStarterContent({
        patientName: 'Paciente Demo 001',
        professionalName: 'Dra. Demo',
        clinicName: 'Clínica HealthTech Demo',
        dateLabel: '03/12/2026',
      });
      assert.ok(content.includes('Paciente Demo 001'));
      assert.ok(content.includes('Clínica HealthTech Demo'));
      assert.equal(/<script|<iframe|javascript:/i.test(content), false);
    }
  });

  it('9. preserva integridade referencial global do store após ciclo completo da Central de Documentos', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const created = await documentCenterService.createDocument({
      patientId: snap.patients[0]!.id,
      professionalId: snap.professionals[0]!.id,
      title: 'Termo de Integridade Demo',
      documentType: 'termo_demo',
      content: 'Conteúdo íntegro para validação do store.',
      finalize: false,
    });
    assert.equal(created.ok, true);
    const finalized = await documentCenterService.finalizeDraftDocument(created.data!.id);
    assert.equal(finalized.ok, true);

    const store = (await clinicStoreRepository.getStore()).data!;
    const integrity = validateStoreReferentialIntegrity(store);
    assert.equal(integrity.valid, true, integrity.errors.join('; '));
    assert.deepEqual(integrity.errors, []);
  });

  it('10. respeita matriz RBAC existente (documents.view/documents.generate em escopo clínico e bloqueado para platform_tech_admin e financial)', () => {
    assert.ok(ROLE_CATALOG.health_professional.basePermissions.includes('documents.view'));
    assert.ok(ROLE_CATALOG.health_professional.basePermissions.includes('documents.generate'));
    assert.equal(ROLE_CATALOG.financial.basePermissions.includes('documents.view'), false);
    assert.equal(ROLE_CATALOG.platform_tech_admin.basePermissions.includes('documents.view'), false);

    const orgAdminWithCare = resolveEffectivePermissions({
      roleCode: 'org_admin',
      hasClinicalCareLink: true,
    });
    assert.ok(orgAdminWithCare.includes('documents.view'));
    assert.ok(orgAdminWithCare.includes('documents.generate'));

    const orgAdminNoCare = resolveEffectivePermissions({
      roleCode: 'org_admin',
      hasClinicalCareLink: false,
    });
    assert.equal(orgAdminNoCare.includes('documents.view'), false);
  });
});

// ============================================================================
// PACOTE 019 — PARTE 1/2 (v0.12.1–v0.12.4) — 17 TESTES PERMANENTES
// ============================================================================
import {
  extractPlainTextFromHtml,
  hasUnsafeDocumentMarkup,
  parseSanitizedHtmlToNodes,
  sanitizeDocumentHtml,
} from '../src/domain/documentSanitizer';
import {
  buildManualPrescriptionHtml,
  resolveDocumentDynamicFields,
  validateConsentAndAuthorizationSeparation,
} from '../src/domain/documentTemplateRules';
import {
  APP_STORAGE_KEY,
  CURRENT_SCHEMA_VERSION,
  MIGRATION_BACKUP_STORAGE_KEY,
} from '../src/lib/storage';
import { backupService } from '../src/services/backupService';
import type { Budget, ConsentDocumentSnapshot, PrescriptionItem, StorageSchemaV1 } from '../src/types/models';

describe('Pacote 019 — Parte 1/2: Editor, Modelos, Clínicos, Contratos e Consentimentos (V0.12.1–V0.12.4)', () => {
  it('11. sanitiza HTML removendo scripts/iframes/eventos/URLs externas e gera AST seguro sem dangerouslySetInnerHTML', () => {
    const dirty = `
      <h1 align="center" onclick="alert(1)">Título Seguro</h1>
      <script>window.pwned = true;</script>
      <iframe src="https://evil.example.com"></iframe>
      <svg onload="alert(2)"><circle /></svg>
      <p style="text-align: justify; background: url(https://evil.example.com/x.png)">
        <strong>Negrito</strong>, <em>itálico</em> e <u>sublinhado</u>.
        <a href="javascript:alert(3)">link malicioso</a>
        <img src="https://evil.example.com/pixel.gif" onerror="alert(4)" />
      </p>
      <table><thead><tr><th>Item</th><th>Qtd</th></tr></thead><tbody><tr><td>Implante</td><td>1</td></tr></tbody></table>
      <div data-page-break="true"></div>
    `;

    assert.equal(hasUnsafeDocumentMarkup(dirty), true);
    const clean = sanitizeDocumentHtml(dirty);

    assert.equal(/<script|<iframe|<svg|<img|onclick|onload|onerror|javascript:|https?:\/\//i.test(clean), false);
    assert.ok(clean.includes('<h1 data-align="center">Título Seguro</h1>'));
    assert.ok(clean.includes('<strong>Negrito</strong>'));
    assert.ok(clean.includes('<em>itálico</em>'));
    assert.ok(clean.includes('<u>sublinhado</u>'));
    assert.ok(clean.includes('<table>'));
    assert.ok(clean.includes('data-page-break="true"'));

    const ast = parseSanitizedHtmlToNodes(dirty);
    assert.ok(ast.length >= 4);
    const h1 = ast.find((n) => n.kind === 'element' && n.tag === 'h1');
    assert.ok(h1 && h1.kind === 'element' && h1.align === 'center');
    const pageBreak = ast.find((n) => n.kind === 'element' && n.pageBreak === true);
    assert.ok(pageBreak);

    const plain = extractPlainTextFromHtml(clean);
    assert.ok(plain.includes('Título Seguro'));
    assert.ok(plain.includes('Quebra de página'));
  });

  it('12. suporta ciclo completo de modelos: criação, edição, duplicação, versionamento (v1 -> v2) e desativação', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const prof = snap.professionals[0]!;

    // Seed já contém modelos ilustrativos multi-especialidade
    const initialList = (await documentCenterService.listTemplates()).data!;
    assert.ok(initialList.length >= 20, 'Seed deve incluir modelos ilustrativos de documentos, contratos e consentimentos');

    // Criar modelo customizado
    const created = await documentCenterService.createTemplate({
      name: 'Modelo de Relatório Personalizado Demo',
      category: 'clinical_document',
      subtype: 'relatorio_clinico',
      professionalId: prof.id,
      specialty: 'Implantodontia',
      headerHtml: '<p><strong>{{clinica.nome}}</strong></p>',
      bodyHtml: '<h2>Relatório</h2><p>Paciente: {{paciente.nome}}</p>',
      footerHtml: '<p>{{profissional.nome}}</p>',
      showOrganizationLogo: true,
      requiredFields: ['paciente.nome', 'profissional.nome'],
    });
    assert.equal(created.ok, true, created.error);
    const v1 = created.data!;
    assert.equal(v1.versionNumber, 1);
    assert.equal(v1.active, true);

    // Editar v1
    const edited = await documentCenterService.updateTemplate(v1.id, {
      name: 'Modelo de Relatório Personalizado Demo (Editado)',
      specialty: 'Implantodontia',
      professionalId: prof.id,
      headerHtml: v1.headerHtml,
      bodyHtml: '<h2>Relatório Revisado</h2><p>Paciente: {{paciente.nome}}</p>',
      footerHtml: v1.footerHtml,
      requiredFields: ['paciente.nome', 'profissional.nome'],
    });
    assert.equal(edited.ok, true, edited.error);
    assert.equal(edited.data!.name, 'Modelo de Relatório Personalizado Demo (Editado)');

    // Nova versão (v2 desativa v1 da mesma família)
    const v2Res = await documentCenterService.createNewTemplateVersion(v1.id, {
      name: 'Modelo de Relatório Personalizado Demo v2',
      specialty: 'Implantodontia',
      professionalId: prof.id,
      headerHtml: v1.headerHtml,
      bodyHtml: '<h2>Relatório V2</h2><p>Paciente: {{paciente.nome}} — {{data.hoje}}</p>',
      footerHtml: v1.footerHtml,
      requiredFields: ['paciente.nome', 'data.hoje'],
    });
    assert.equal(v2Res.ok, true, v2Res.error);
    const v2 = v2Res.data!;
    assert.equal(v2.versionNumber, 2);
    assert.equal(v2.templateFamilyId, v1.templateFamilyId);
    assert.equal(v2.active, true);

    const allAfterVersion = (await documentCenterService.listTemplates({ includeInactive: true })).data!;
    const v1After = allAfterVersion.find((t) => t.id === v1.id)!;
    assert.equal(v1After.active, false);

    // Duplicar v2 em nova família independente
    const dupRes = await documentCenterService.duplicateTemplate(v2.id);
    assert.equal(dupRes.ok, true, dupRes.error);
    assert.notEqual(dupRes.data!.templateFamilyId, v2.templateFamilyId);
    assert.equal(dupRes.data!.versionNumber, 1);

    // Desativar v2
    const deactivated = await documentCenterService.toggleTemplateActive(v2.id, false);
    assert.equal(deactivated.ok, true, deactivated.error);
    assert.equal(deactivated.data!.active, false);
  });

  it('13. resolve campos dinâmicos de paciente, responsáveis, profissional, local/prestador, orçamento e destaca campos obrigatórios ausentes', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const patient = snap.patients[0]!;
    const prof = snap.professionals[0]!;
    const org = snap.organization;
    const clinic = snap.clinic;

    const result = resolveDocumentDynamicFields({
      headerHtml: '<p>{{organizacao.nome}} — {{clinica.nome}}</p>',
      bodyHtml:
        '<p>Paciente: {{paciente.nome}} ({{paciente.codigo}}) — Responsável legal: {{responsavel_legal.nome}} — Responsável financeiro: {{responsavel_financeiro.nome}} — Local: {{local_atendimento.nome}} ({{local_atendimento.proprietario}})</p>',
      footerHtml: '<p>{{profissional.nome}} ({{profissional.conselho}} {{profissional.registro}}) — {{data.hoje}}</p>',
      requiredFields: ['paciente.nome', 'responsavel_financeiro.nome', 'orcamento.codigo'],
      context: {
        organization: org,
        clinic,
        patient,
        professional: prof,
        financialGuardianOverride: {
          name: 'Responsável Financeiro Demo',
          contact: '(82) 99999-0001',
        },
        serviceAgreement: {
          attendanceLocationName: 'Consultório Externo Demo',
          attendanceLocationOwnerName: 'Espaço Saúde Terceiro Ltda (Demo)',
        },
        referenceDateIso: '2026-12-03',
      },
    });

    assert.ok(result.resolvedBodyHtml.includes(patient.fullName));
    assert.ok(result.resolvedBodyHtml.includes('Responsável Financeiro Demo'));
    assert.ok(result.resolvedBodyHtml.includes('Espaço Saúde Terceiro Ltda (Demo)'));
    assert.ok(result.resolvedFooterHtml.includes(prof.name));
    assert.ok(result.resolvedFooterHtml.includes('03/12/2026'));

    // Campo obrigatório sem valor ('orcamento.codigo') é destacado em missingRequiredFields
    assert.ok(result.missingRequiredFields.includes('orcamento.codigo'));
    assert.equal(result.missingRequiredFields.includes('paciente.nome'), false);
    assert.equal(result.missingRequiredFields.includes('responsavel_financeiro.nome'), false);
  });

  it('14. congela snapshot histórico imutável ao finalizar: alterar modelo ou dados do paciente nunca altera documento finalizado', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const patient = snap.patients[0]!;
    const prof = snap.professionals[0]!;

    const tplRes = await documentCenterService.createTemplate({
      name: 'Modelo Histórico Imutável Demo',
      category: 'clinical_document',
      subtype: 'relatorio_clinico',
      headerHtml: '<p>{{clinica.nome}}</p>',
      bodyHtml: '<p>Relatório de {{paciente.nome}} — versão original do modelo.</p>',
      footerHtml: '<p>{{profissional.nome}}</p>',
      requiredFields: ['paciente.nome'],
    });
    assert.equal(tplRes.ok, true);
    const tpl = tplRes.data!;

    const docRes = await documentCenterService.createDocument({
      patientId: patient.id,
      professionalId: prof.id,
      templateId: tpl.id,
      category: 'clinical_document',
      subtype: 'relatorio_clinico',
      title: 'Relatório com Snapshot Congelado',
      content: 'Relatório congelado',
      headerHtml: tpl.headerHtml,
      bodyHtml: tpl.bodyHtml,
      footerHtml: tpl.footerHtml,
      finalize: true,
    });
    assert.equal(docRes.ok, true, docRes.error);
    const finalizedDoc = docRes.data!;
    assert.equal(finalizedDoc.status, 'finalized');
    const originalSnapshotHtml = finalizedDoc.renderedHtmlSnapshot ?? '';
    const originalSnapshotText = finalizedDoc.renderedPlainTextSnapshot ?? '';
    assert.ok(originalSnapshotHtml.includes(patient.fullName));
    assert.ok(originalSnapshotHtml.includes('versão original do modelo'));

    // Altera modelo e altera nome do paciente posteriormente
    await documentCenterService.updateTemplate(tpl.id, {
      name: 'Modelo Histórico Alterado Depois',
      headerHtml: tpl.headerHtml,
      bodyHtml: '<p>TEXTO COMPLETAMENTE MODIFICADO NO MODELO</p>',
      footerHtml: tpl.footerHtml,
    });
    const updatePatientRes = await clinicService.updatePatient(patient.id, {
      fullName: 'Paciente Renomeado Após Finalização',
      birthDate: patient.birthDate,
      sex: patient.sex,
      phone: patient.phone,
      email: patient.email,
      cpf: patient.cpf,
      address: patient.address,
      guardianName: patient.guardianName,
      guardianContact: patient.guardianContact,
      administrativeNotes: patient.administrativeNotes,
      status: patient.status,
    });
    assert.equal(updatePatientRes.ok, true, updatePatientRes.error);

    // Recarrega documento finalizado: snapshot histórico deve permanecer 100% idêntico
    const reloaded = (await documentCenterService.listDocuments()).data!.find(
      (d) => d.id === finalizedDoc.id
    )!;
    assert.equal(reloaded.renderedHtmlSnapshot, originalSnapshotHtml);
    assert.equal(reloaded.renderedPlainTextSnapshot, originalSnapshotText);
    assert.equal(reloaded.renderedHtmlSnapshot?.includes('TEXTO COMPLETAMENTE MODIFICADO'), false);
    assert.equal(reloaded.renderedHtmlSnapshot?.includes('Paciente Renomeado Após Finalização'), false);
  });

  it('15. protege documentos finalizados contra mutação/exclusão e cria aditivo/nova versão vinculada preservando o original', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const p0 = snap.patients[0]!;
    const prof = snap.professionals[0]!;

    const origRes = await documentCenterService.createDocument({
      patientId: p0.id,
      professionalId: prof.id,
      category: 'clinical_document',
      subtype: 'relatorio_clinico',
      title: 'Relatório Final Original',
      content: 'Texto original finalizado.',
      bodyHtml: '<p>Texto original finalizado.</p>',
      finalize: true,
    });
    assert.equal(origRes.ok, true, origRes.error);
    const orig = origRes.data!;

    // Rejeita aditivo sem justificativa
    const badAmend = await documentCenterService.createAmendmentDocument(orig.id, {
      amendmentReason: '   ',
      bodyHtml: '<p>Correção</p>',
      finalize: true,
    });
    assert.equal(badAmend.ok, false);

    // Emite aditivo/nova versão vinculada válida
    const amendRes = await documentCenterService.createAmendmentDocument(orig.id, {
      amendmentReason: 'Complementação de observação clínica após revisão manual',
      bodyHtml: '<p>Texto complementar vinculado ao relatório original.</p>',
      finalize: true,
    });
    assert.equal(amendRes.ok, true, amendRes.error);
    const amendment = amendRes.data!;
    assert.equal(amendment.amendedDocumentId, orig.id);
    assert.equal(amendment.versionNumber, 2);
    assert.equal(amendment.status, 'finalized');

    // Original permanece intacto
    const allDocs = (await documentCenterService.listDocuments()).data!;
    const origAfter = allDocs.find((d) => d.id === orig.id)!;
    assert.equal(origAfter.bodyHtml, orig.bodyHtml);
    assert.equal(origAfter.renderedHtmlSnapshot, orig.renderedHtmlSnapshot);
    assert.equal(origAfter.versionNumber, 1);
  });

  it('16. distingue declaração administrativa de comparecimento de atestado clínico e nunca copia prontuário/diagnósticos automaticamente', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const p0 = snap.patients[0]!;
    const prof = snap.professionals[0]!;

    const declRes = await documentCenterService.createDocument({
      patientId: p0.id,
      professionalId: prof.id,
      category: 'clinical_document',
      subtype: 'declaracao_comparecimento',
      title: 'Declaração Administrativa de Comparecimento',
      content: 'Declaramos comparecimento administrativo para atendimento na data informada.',
      bodyHtml:
        '<p>Declaramos, para fins administrativos, que {{paciente.nome}} compareceu à unidade {{clinica.nome}} em {{data.hoje}}.</p>',
      finalize: true,
    });
    assert.equal(declRes.ok, true, declRes.error);
    const decl = declRes.data!;
    assert.equal(decl.subtype, 'declaracao_comparecimento');
    assert.equal(decl.documentType, 'declaracao_demo');
    assert.ok((decl.disclaimerLabel ?? '').toLowerCase().includes('demonstrativo'));

    const certRes = await documentCenterService.createDocument({
      patientId: p0.id,
      professionalId: prof.id,
      category: 'clinical_document',
      subtype: 'atestado_odontologico',
      title: 'Atestado Odontológico Demonstrativo',
      content: 'Atestado preenchido manualmente pelo profissional.',
      bodyHtml: '<p>Atesto, sob critério clínico manual, o atendimento de {{paciente.nome}}.</p>',
      finalize: true,
    });
    assert.equal(certRes.ok, true, certRes.error);
    assert.equal(certRes.data!.subtype, 'atestado_odontologico');
    assert.equal(certRes.data!.documentType, 'atestado_demo');

    // Garante que nenhuma nota clínica/anamnese foi copiada automaticamente nos campos resolvidos
    const resolvedKeys = Object.keys(decl.resolvedFieldsSnapshot ?? {});
    assert.equal(
      resolvedKeys.some((k) => /anamnese|diagnostico|cid|evolucao/i.test(k)),
      false
    );
  });

  it('17. suporta prescrição 100% manual com 9 campos estruturados, valida campos obrigatórios e não recomenda medicamentos automaticamente', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const p0 = snap.patients[0]!;
    const prof = snap.professionals[0]!;

    const items: PrescriptionItem[] = [
      {
        id: 'rx-item-1',
        medication: 'Medicamento Fictício Demo A',
        formulation: 'Comprimido',
        concentration: '500 mg',
        dose: '1 comprimido',
        route: 'Oral',
        frequency: 'A cada 8 horas',
        duration: '5 dias',
        quantity: '15 comprimidos',
        instructions: 'Preenchimento manual ilustrativo após avaliação profissional.',
      },
    ];

    const html = buildManualPrescriptionHtml(items);
    assert.ok(html.includes('Medicamento Fictício Demo A'));
    assert.ok(html.includes('500 mg'));
    assert.ok(html.includes('15 comprimidos'));

    // Rejeita prescrição vazia quando subtype === 'prescricao'
    const emptyRx = await documentCenterService.createDocument({
      patientId: p0.id,
      professionalId: prof.id,
      category: 'clinical_document',
      subtype: 'prescricao',
      title: 'Prescrição sem itens',
      content: 'Vazio',
      prescriptionItems: [],
      finalize: false,
    });
    assert.equal(emptyRx.ok, false);

    // Persiste prescrição manual válida
    const validRx = await documentCenterService.createDocument({
      patientId: p0.id,
      professionalId: prof.id,
      category: 'clinical_document',
      subtype: 'prescricao',
      title: 'Prescrição Manual Demonstrativa',
      content: 'Prescrição manual preenchida pelo profissional.',
      bodyHtml: html,
      prescriptionItems: items,
      finalize: true,
    });
    assert.equal(validRx.ok, true, validRx.error);
    assert.equal(validRx.data!.prescriptionItems?.length, 1);
    assert.equal(validRx.data!.prescriptionItems?.[0]?.medication, 'Medicamento Fictício Demo A');
  });

  it('18. cria contrato de prestação de serviços a partir de orçamento aceito, rejeita orçamento não aceito e congela snapshot financeiro', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const prof = snap.professionals[0]!;
    const store = (await clinicStoreRepository.getStore()).data!;
    const acceptedBudget = (store.budgets ?? []).find((b) => b.status === 'aceito');
    assert.ok(acceptedBudget, 'Deve existir ao menos um orçamento aceito no seed');

    // Cria um orçamento rascunho para validar rejeição
    const draftBudget: Budget = {
      ...acceptedBudget,
      id: 'budget-draft-test-019',
      code: 'ORC-TEST-DRAFT',
      status: 'rascunho',
    };
    await clinicStoreRepository.saveStore({
      ...store,
      budgets: [...(store.budgets ?? []), draftBudget],
    });

    const rejectedRes = await documentCenterService.createServiceAgreementFromBudget({
      patientId: draftBudget.patientId,
      professionalId: prof.id,
      title: 'Contrato de orçamento rascunho',
      providerKind: 'clinic_organization',
      budgetId: draftBudget.id,
      finalize: false,
    });
    assert.equal(rejectedRes.ok, false);

    const okRes = await documentCenterService.createServiceAgreementFromBudget({
      patientId: acceptedBudget.patientId,
      professionalId: prof.id,
      title: 'Contrato de Prestação de Serviços — Orçamento Aceito',
      providerKind: 'clinic_organization',
      budgetId: acceptedBudget.id,
      initialPaymentCents: 0,
      installmentCount: 3,
      firstDueDate: '2027-01-10',
      finalize: true,
    });
    assert.equal(okRes.ok, true, okRes.error);
    const agreement = okRes.data!;
    assert.equal(agreement.category, 'service_agreement');
    assert.equal(agreement.budgetId, acceptedBudget.id);
    assert.equal(agreement.serviceAgreement?.sourceBudgetCodeSnapshot, acceptedBudget.code);
    assert.equal(agreement.serviceAgreement?.contractedTotalCents, acceptedBudget.netTotalCents);
    assert.equal(agreement.serviceAgreement?.installmentPlan.length, 3);
  });

  it('19. suporta aceitação parcial de procedimentos de um orçamento aceito no contrato de serviços', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const prof = snap.professionals[0]!;
    const multiItemBudget = snap.budgets.find((b) => b.status === 'aceito' && b.items.length >= 2);
    assert.ok(multiItemBudget, 'Seed deve conter orçamento aceito com pelo menos 2 itens');

    const firstItem = multiItemBudget.items[0]!;
    const partialRes = await documentCenterService.createServiceAgreementFromBudget({
      patientId: multiItemBudget.patientId,
      professionalId: prof.id,
      title: 'Contrato com Aceitação Parcial de Procedimentos',
      providerKind: 'clinic_organization',
      budgetId: multiItemBudget.id,
      selectedBudgetItemIds: [firstItem.id],
      installmentCount: 2,
      firstDueDate: '2027-01-15',
      finalize: true,
    });
    assert.equal(partialRes.ok, true, partialRes.error);
    const sa = partialRes.data!.serviceAgreement!;
    assert.equal(sa.isPartialAcceptance, true);
    assert.equal(sa.acceptedProcedureSnapshots.length, 1);
    assert.equal(sa.acceptedProcedureSnapshots[0]!.itemId, firstItem.id);
    assert.equal(sa.contractedTotalCents, firstItem.totalCents);
    assert.equal(
      sa.installmentPlan.reduce((sum, p) => sum + p.amountCents, 0),
      sa.contractedTotalCents
    );
  });

  it('20. distingue prestador autônomo do proprietário do local de atendimento e separa responsável legal de responsável financeiro', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const p0 = snap.patients[0]!;
    const prof = snap.professionals[0]!;

    const res = await documentCenterService.createServiceAgreementFromBudget({
      patientId: p0.id,
      professionalId: prof.id,
      title: 'Contrato de Profissional Autônomo em Local de Terceiro',
      providerKind: 'independent_professional',
      attendanceLocationNameOverride: 'Centro Cirúrgico Parceiro Demo',
      attendanceLocationOwnerOverride: 'Hospital Parceiro Exemplo S.A.',
      legalGuardianName: 'Mãe Responsável Legal Demo',
      legalGuardianContact: '(82) 98888-1111',
      financialGuardianName: 'Patrocinador Responsável Financeiro Demo',
      financialGuardianContact: '(82) 98888-2222',
      financialGuardianRelation: 'Cônjuge / Pagador',
      manualProcedures: [
        {
          itemId: 'manual-1',
          name: 'Avaliação e planejamento cirúrgico (demo)',
          quantity: 1,
          unitPriceCents: 60000,
          discountCents: 0,
          totalCents: 60000,
        },
      ],
      installmentCount: 1,
      finalize: true,
    });
    assert.equal(res.ok, true, res.error);
    const sa = res.data!.serviceAgreement!;
    assert.equal(sa.providerKind, 'independent_professional');
    assert.equal(sa.serviceProviderName, prof.name);
    assert.equal(sa.attendanceLocationOwnerName, 'Hospital Parceiro Exemplo S.A.');
    assert.equal(sa.locationDiffersFromProvider, true);
    assert.equal(sa.legalGuardianName, 'Mãe Responsável Legal Demo');
    assert.equal(sa.financialGuardianName, 'Patrocinador Responsável Financeiro Demo');
    assert.notEqual(sa.legalGuardianName, sa.financialGuardianName);
  });

  it('21. garante invariante financeira: criar e finalizar contrato NUNCA gera contas a receber ou movimentações financeiras automaticamente', async () => {
    const storeBefore = (await clinicStoreRepository.getStore()).data!;
    const receivablesBefore = (storeBefore.receivableTitles ?? []).length;
    const installmentsBefore = (storeBefore.receivableInstallments ?? []).length;
    const movementsBefore = (storeBefore.financialMovements ?? []).length;

    const acceptedBudget = (storeBefore.budgets ?? []).find((b) => b.status === 'aceito')!;
    const prof = storeBefore.professionals[0]!;

    const contractRes = await documentCenterService.createServiceAgreementFromBudget({
      patientId: acceptedBudget.patientId,
      professionalId: prof.id,
      title: 'Contrato Teste Sem Efeito Financeiro Automático',
      providerKind: 'clinic_organization',
      budgetId: acceptedBudget.id,
      installmentCount: 4,
      finalize: true,
    });
    assert.equal(contractRes.ok, true, contractRes.error);
    assert.equal(contractRes.data!.serviceAgreement?.doesNotGenerateReceivableAutomatically, true);

    const storeAfter = (await clinicStoreRepository.getStore()).data!;
    assert.equal((storeAfter.receivableTitles ?? []).length, receivablesBefore);
    assert.equal((storeAfter.receivableInstallments ?? []).length, installmentsBefore);
    assert.equal((storeAfter.financialMovements ?? []).length, movementsBefore);
  });

  it('22. exige revisão profissional manual para finalizar consentimento informado e vincula ao caso cirúrgico preservando aviso de não aptidão', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const surgicalCase = (snap.surgicalCases ?? [])[0];
    assert.ok(surgicalCase, 'Seed deve conter ao menos um caso cirúrgico');
    const prof = snap.professionals[0]!;

    const unreviewedConsent: ConsentDocumentSnapshot = {
      authorizationScope: 'clinical_informed_consent',
      proposedProcedure: 'Procedimento cirúrgico demonstrativo',
      objectives: 'Esclarecimento demonstrativo',
      expectedBenefits: 'Benefícios discutidos manualmente',
      disclosedRisks: 'Riscos revisados manualmente pelo profissional',
      alternatives: 'Alternativas discutidas',
      limitations: 'Limitações informadas',
      instructions: 'Orientações pré e pós-operatórias',
      signaturePlaceholders: 'Espaço ilustrativo para assinatura presencial',
      professionalReviewed: false,
      documentAvailabilityDoesNotImplyFitness: true,
    };

    // Bloqueia finalização sem revisão manual confirmada
    const blocked = await documentCenterService.createDocument({
      patientId: surgicalCase.patientId,
      professionalId: prof.id,
      surgicalCaseId: surgicalCase.id,
      category: 'informed_consent',
      subtype: 'consentimento_bucomaxilofacial',
      title: 'TCLE Cirurgia Oral sem revisão',
      content: 'Conteúdo não revisado',
      consentSections: unreviewedConsent,
      finalize: true,
    });
    assert.equal(blocked.ok, false);

    // Permite finalizar após revisão manual explícita e vincula ao caso cirúrgico
    const reviewedConsent: ConsentDocumentSnapshot = {
      ...unreviewedConsent,
      professionalReviewed: true,
      reviewedByName: prof.name,
    };
    const okRes = await documentCenterService.createDocument({
      patientId: surgicalCase.patientId,
      professionalId: prof.id,
      surgicalCaseId: surgicalCase.id,
      category: 'informed_consent',
      subtype: 'consentimento_bucomaxilofacial',
      title: 'TCLE Cirurgia Oral Revisado',
      content: 'Conteúdo revisado manualmente pelo profissional',
      consentSections: reviewedConsent,
      finalize: true,
    });
    assert.equal(okRes.ok, true, okRes.error);
    assert.equal(okRes.data!.consentSections?.documentAvailabilityDoesNotImplyFitness, true);

    const updatedSnap = (await clinicService.loadSnapshot()).data!;
    const updatedCase = (updatedSnap.surgicalCases ?? []).find((c) => c.id === surgicalCase.id)!;
    assert.ok(updatedCase.linkedDocumentIds.includes(okRes.data!.id));
  });

  it('23. impõe separação estrita entre consentimento clínico, uso de imagem, autorização administrativa, comunicação e dados', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const p0 = snap.patients[0]!;
    const prof = snap.professionals[0]!;

    // Rejeita misturar detalhes de uso de imagem dentro de consentimento clínico
    const mixedCheck = validateConsentAndAuthorizationSeparation({
      category: 'informed_consent',
      consentSections: {
        authorizationScope: 'clinical_informed_consent',
        proposedProcedure: 'Cirurgia',
        objectives: 'Obj',
        expectedBenefits: 'Ben',
        disclosedRisks: 'Riscos',
        alternatives: 'Alt',
        limitations: 'Lim',
        instructions: 'Inst',
        signaturePlaceholders: 'Assinatura',
        professionalReviewed: true,
        imageUseDetails: {
          internalClinicalRecord: true,
          scientificEducation: true,
          institutionalCommunication: false,
          anonymizedOnly: true,
        },
        documentAvailabilityDoesNotImplyFitness: true,
      },
    });
    assert.equal(mixedCheck.ok, false, 'Deve rejeitar imageUseDetails dentro de informed_consent');

    // Rejeita escopo trocado em createDocument
    const mismatchedRes = await documentCenterService.createDocument({
      patientId: p0.id,
      professionalId: prof.id,
      category: 'informed_consent',
      subtype: 'consentimento_odontologico',
      title: 'Consentimento com escopo misturado',
      content: 'Inválido',
      consentSections: {
        authorizationScope: 'image_use_authorization',
        proposedProcedure: 'Teste',
        objectives: 'Teste',
        expectedBenefits: 'Teste',
        disclosedRisks: 'Teste',
        alternatives: 'Teste',
        limitations: 'Teste',
        instructions: 'Teste',
        signaturePlaceholders: 'Teste',
        professionalReviewed: true,
        documentAvailabilityDoesNotImplyFitness: true,
      },
      finalize: true,
    });
    assert.equal(mismatchedRes.ok, false);

    // Cria autorizações independentes separadas com sucesso
    const imageAuth = await documentCenterService.createDocument({
      patientId: p0.id,
      professionalId: prof.id,
      category: 'image_use_authorization',
      subtype: 'autorizacao_uso_imagem',
      title: 'Autorização Independente de Uso de Imagem',
      content: 'Autorização exclusiva de uso de imagem.',
      consentSections: {
        authorizationScope: 'image_use_authorization',
        proposedProcedure: 'Registro fotográfico clínico',
        objectives: 'Documentação clínica interna',
        expectedBenefits: 'Acompanhamento evolutivo',
        disclosedRisks: 'Riscos de exposição discutidos',
        alternatives: 'Recusa sem prejuízo ao atendimento',
        limitations: 'Uso estritamente limitado às finalidades assinaladas',
        instructions: 'Revogável a qualquer momento',
        signaturePlaceholders: 'Espaço ilustrativo',
        professionalReviewed: true,
        imageUseDetails: {
          internalClinicalRecord: true,
          scientificEducation: false,
          institutionalCommunication: false,
          anonymizedOnly: true,
        },
        documentAvailabilityDoesNotImplyFitness: true,
      },
      finalize: true,
    });
    assert.equal(imageAuth.ok, true, imageAuth.error);

    const commAuth = await documentCenterService.createDocument({
      patientId: p0.id,
      professionalId: prof.id,
      category: 'communication_preference',
      subtype: 'preferencia_comunicacao',
      title: 'Preferências Independentes de Comunicação',
      content: 'Preferências de contato registradas separadamente.',
      consentSections: {
        authorizationScope: 'communication_preference',
        proposedProcedure: 'Comunicação de lembretes',
        objectives: 'Definir canal preferencial',
        expectedBenefits: 'Confirmação de agenda',
        disclosedRisks: 'Não aplicável',
        alternatives: 'Contato telefônico apenas',
        limitations: 'Sem envio de dados clínicos sensíveis',
        instructions: 'Atualizável a qualquer momento',
        signaturePlaceholders: 'Espaço ilustrativo',
        professionalReviewed: true,
        documentAvailabilityDoesNotImplyFitness: true,
      },
      finalize: true,
    });
    assert.equal(commAuth.ok, true, commAuth.error);
  });

  it('24. registra revogação separada append-only preservando original finalizado, bloqueia revogação duplicada e mantém outras autorizações ativas', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const p0 = snap.patients[0]!;
    const prof = snap.professionals[0]!;

    const baseConsent: ConsentDocumentSnapshot = {
      authorizationScope: 'image_use_authorization',
      proposedProcedure: 'Registro de imagem',
      objectives: 'Prontuário interno',
      expectedBenefits: 'Acompanhamento',
      disclosedRisks: 'Privacidade',
      alternatives: 'Não fotografar',
      limitations: 'Sem divulgação comercial',
      instructions: 'Revogável',
      signaturePlaceholders: 'Assinatura presencial',
      professionalReviewed: true,
      imageUseDetails: {
        internalClinicalRecord: true,
        scientificEducation: false,
        institutionalCommunication: false,
        anonymizedOnly: true,
      },
      documentAvailabilityDoesNotImplyFitness: true,
    };

    const imgDoc = (
      await documentCenterService.createDocument({
        patientId: p0.id,
        professionalId: prof.id,
        category: 'image_use_authorization',
        subtype: 'autorizacao_uso_imagem',
        title: 'Uso de Imagem para Revogar',
        content: 'Texto original da autorização de imagem.',
        bodyHtml: '<p>Texto original da autorização de imagem.</p>',
        consentSections: baseConsent,
        finalize: true,
      })
    ).data!;

    const dataDoc = (
      await documentCenterService.createDocument({
        patientId: p0.id,
        professionalId: prof.id,
        category: 'data_processing_authorization',
        subtype: 'autorizacao_tratamento_dados',
        title: 'Autorização de Dados Independente',
        content: 'Autorização de tratamento de dados.',
        consentSections: {
          ...baseConsent,
          authorizationScope: 'data_processing_authorization',
          imageUseDetails: undefined,
        },
        finalize: true,
      })
    ).data!;

    // Revoga apenas a autorização de uso de imagem
    const revRes = await documentCenterService.revokeDocumentAuthorization(imgDoc.id, {
      reason: 'Solicitação expressa do paciente para cessar uso de imagem',
      revokedByName: prof.name,
    });
    assert.equal(revRes.ok, true, revRes.error);
    assert.equal(revRes.data!.revocation.documentId, imgDoc.id);
    assert.equal(revRes.data!.revocation.authorizationScope, 'image_use_authorization');

    // Bloqueia revogação duplicada do mesmo documento
    const dupRev = await documentCenterService.revokeDocumentAuthorization(imgDoc.id, {
      reason: 'Tentativa duplicada',
      revokedByName: prof.name,
    });
    assert.equal(dupRev.ok, false);

    // Documento original preservado intacto e outra autorização permanece ativa
    const allDocs = (await documentCenterService.listDocuments()).data!;
    const imgAfter = allDocs.find((d) => d.id === imgDoc.id)!;
    const dataAfter = allDocs.find((d) => d.id === dataDoc.id)!;
    assert.equal(imgAfter.renderedHtmlSnapshot, imgDoc.renderedHtmlSnapshot);
    assert.ok(imgAfter.revokedAt);
    assert.equal(dataAfter.revokedAt, undefined);

    // Bloqueia revogação de contrato de prestação de serviços (usa aditivo, não revogação de autorização)
    const contractDoc = (
      await documentCenterService.createServiceAgreementFromBudget({
        patientId: p0.id,
        professionalId: prof.id,
        title: 'Contrato Não Revogável por Este Fluxo',
        providerKind: 'clinic_organization',
        manualProcedures: [
          {
            itemId: 'm1',
            name: 'Consulta',
            quantity: 1,
            unitPriceCents: 30000,
            discountCents: 0,
            totalCents: 30000,
          },
        ],
        finalize: true,
      })
    ).data!;
    const revContract = await documentCenterService.revokeDocumentAuthorization(contractDoc.id, {
      reason: 'Não aplicável a contratos',
      revokedByName: prof.name,
    });
    assert.equal(revContract.ok, false);
  });

  it('25. impõe isolamento multi-tenant e anti-cruzamento de pacientes em vínculos de modelos, planos, orçamentos e cirurgias', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const p0 = store.patients[0]!;
    const p1 = store.patients[1]!;
    const prof = store.professionals[0]!;

    // Paciente de outra organização no store
    const foreignPatient = {
      ...p0,
      id: 'patient-foreign-org-019',
      organizationId: 'org-other-tenant',
      clinicId: 'clinic-other-tenant',
    };
    await clinicStoreRepository.saveStore({
      ...store,
      patients: [...store.patients, foreignPatient],
    });

    const crossOrgRes = await documentCenterService.createDocument({
      patientId: foreignPatient.id,
      professionalId: prof.id,
      title: 'Tentativa Cross-Tenant',
      content: 'Deve ser bloqueada',
      finalize: false,
    });
    assert.equal(crossOrgRes.ok, false);

    // Orçamento de p0 vinculado a p1 deve ser bloqueado
    const budgetOfOther = (store.budgets ?? []).find((b) => b.patientId === p0.id);
    if (budgetOfOther) {
      const crossBudgetRes = await documentCenterService.createServiceAgreementFromBudget({
        patientId: p1.id,
        professionalId: prof.id,
        title: 'Contrato com orçamento de outro paciente',
        providerKind: 'clinic_organization',
        budgetId: budgetOfOther.id,
        finalize: false,
      });
      assert.equal(crossBudgetRes.ok, false);
    }
  });

  it('26. valida novas permissões RBAC do Pacote 019: platform_tech_admin bloqueado, financeiro restrito a contratos, vínculo clínico exigido', () => {
    // Administrador técnico da plataforma: ZERO permissões de documentos
    const techPerms = resolveEffectivePermissions({
      roleCode: 'platform_tech_admin',
      hasClinicalCareLink: true,
    });
    assert.equal(techPerms.some((p) => p.startsWith('documents.')), false);

    // Financeiro: apenas contratos (zero documentos clínicos/consentimentos)
    const finPerms = resolveEffectivePermissions({
      roleCode: 'financial',
      hasClinicalCareLink: false,
    });
    assert.ok(finPerms.includes('documents.contracts.manage'));
    assert.equal(finPerms.includes('documents.view'), false);
    assert.equal(finPerms.includes('documents.finalize'), false);
    assert.equal(finPerms.includes('documents.consents.manage'), false);

    // Profissional de saúde: todas as permissões de documentos
    const hpPerms = resolveEffectivePermissions({
      roleCode: 'health_professional',
    });
    assert.ok(hpPerms.includes('documents.templates.manage'));
    assert.ok(hpPerms.includes('documents.finalize'));
    assert.ok(hpPerms.includes('documents.contracts.manage'));
    assert.ok(hpPerms.includes('documents.consents.manage'));
    assert.ok(hpPerms.includes('documents.authorizations.revoke'));

    // org_admin sem vínculo assistencial não recebe documents.finalize nem documents.consents.manage
    const adminNoCare = resolveEffectivePermissions({
      roleCode: 'org_admin',
      hasClinicalCareLink: false,
    });
    assert.ok(adminNoCare.includes('documents.contracts.manage'));
    assert.ok(adminNoCare.includes('documents.templates.manage'));
    assert.equal(adminNoCare.includes('documents.finalize'), false);
    assert.equal(adminNoCare.includes('documents.consents.manage'), false);

    const adminWithCare = resolveEffectivePermissions({
      roleCode: 'org_admin',
      hasClinicalCareLink: true,
    });
    assert.ok(adminWithCare.includes('documents.finalize'));
    assert.ok(adminWithCare.includes('documents.consents.manage'));
  });

  it('27. executa migração segura e não destrutiva 2.14.0 -> 2.16.0 com backup pré-migração, integridade referencial e roundtrip de backup JSON', async () => {
    const currentStore = (await clinicStoreRepository.getStore()).data!;
    assert.equal(currentStore.schemaVersion, CURRENT_SCHEMA_VERSION);
    assert.equal(CURRENT_SCHEMA_VERSION, '2.16.0');

    // Simula store legado na versão 2.14.0 sem documentTemplates e documentRevocations
    const legacy214: StorageSchemaV1 = {
      ...currentStore,
      schemaVersion: '2.14.0',
      appVersion: '0.12.0',
    };
    delete legacy214.documentTemplates;
    delete legacy214.documentRevocations;

    storage.clear();
    storage.setItem(APP_STORAGE_KEY, JSON.stringify(legacy214));

    const migratedRes = await clinicStoreRepository.getStore();
    assert.equal(migratedRes.ok, true, migratedRes.error);
    const migrated = migratedRes.data!;
    assert.equal(migrated.schemaVersion, '2.16.0');
    assert.equal(migrated.patients.length, currentStore.patients.length);
    assert.equal(migrated.clinicalDocuments.length, currentStore.clinicalDocuments.length);
    assert.ok((migrated.documentTemplates ?? []).length >= 20);
    assert.ok(Array.isArray(migrated.documentRevocations));

    // Verifica que backup pré-migração foi gravado
    const preBackupRaw = storage.getItem(MIGRATION_BACKUP_STORAGE_KEY);
    assert.ok(preBackupRaw, 'Backup pré-migração obrigatório deve existir após migração 2.14.0 -> 2.16.0');

    // Valida integridade referencial global
    const integrity = validateStoreReferentialIntegrity(migrated);
    assert.equal(integrity.valid, true, integrity.errors.join('; '));

    // Exporta e reimporta backup JSON completo preservando templates e revogações
    const exported = await backupService.exportDemoBackup();
    assert.equal(exported.ok, true, exported.error);
    const validated = backupService.validateDemoBackupPayload(exported.data!.jsonString);
    assert.equal(validated.ok, true, validated.error);
    assert.equal(validated.data!.store.schemaVersion, '2.16.0');
    assert.equal(
      (validated.data!.store.documentTemplates ?? []).length,
      (migrated.documentTemplates ?? []).length
    );
  });
});

