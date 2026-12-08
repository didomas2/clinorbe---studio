import { isSafeMoneyCents } from '@/src/domain/financialMath';
import {
  ACTIVE_TELECONSULTATION_STATUSES,
  INCOMPATIBLE_TELECONSULTATION_APPOINTMENT_TYPES,
  hasTeleconsultationMetadata,
  validateTeleconsultationUrl,
} from '@/src/domain/teleconsultationRules';
import { isValidCivilDate } from '@/src/lib/date';
import { StorageSchemaV1 } from '@/src/types/models';

export interface StoreIntegrityResult {
  valid: boolean;
  errors: string[];
}

export interface InconsistentDateIssue {
  entity: string;
  recordId: string;
  field: string;
  value: string;
  summary: string;
}

/**
 * Identifies historical financial records with malformed/invalid civil dates
 * without automatically mutating them (HT-BUG-003).
 */
export function findInconsistentFinancialDates(store: Pick<
  StorageSchemaV1,
  | 'financialAccounts'
  | 'receivableTitles'
  | 'receiptRecords'
  | 'cardSettlements'
  | 'payableTitles'
  | 'paymentRecords'
  | 'recurringExpenseTemplates'
  | 'financialMovements'
  | 'accountTransfers'
  | 'financialReversals'
  | 'budgets'
  | 'commissionEntries'
  | 'professionalPayouts'
  | 'pricingCostItems'
>): InconsistentDateIssue[] {
  const issues: InconsistentDateIssue[] = [];
  const check = (entity: string, recordId: string, field: string, value: string | undefined, summary: string) => {
    if (value !== undefined && value !== '' && !isValidCivilDate(value)) {
      issues.push({ entity, recordId, field, value, summary });
    }
  };

  for (const acc of store.financialAccounts ?? []) {
    check('Conta financeira', acc.id, 'initialBalanceDate', acc.initialBalanceDate, acc.name);
  }
  for (const t of store.receivableTitles ?? []) {
    check('Conta a receber', t.id, 'issueDate', t.issueDate, t.description);
    check('Conta a receber', t.id, 'competenceDate', t.competenceDate, t.description);
    for (const inst of t.installments ?? []) {
      check('Parcela a receber', inst.id, 'dueDate', inst.dueDate, `${t.description} (${inst.installmentNumber}/${inst.totalInstallments})`);
    }
  }
  for (const r of store.receiptRecords ?? []) {
    check('Recebimento', r.id, 'receivedAt', r.receivedAt, `Recebimento ${r.id}`);
  }
  for (const cs of store.cardSettlements ?? []) {
    check('Liquidação de cartão', cs.id, 'transactionDate', cs.transactionDate, `Cartão ${cs.id}`);
    check('Liquidação de cartão', cs.id, 'expectedSettlementDate', cs.expectedSettlementDate, `Cartão ${cs.id}`);
    check('Liquidação de cartão', cs.id, 'actualSettlementDate', cs.actualSettlementDate, `Cartão ${cs.id}`);
  }
  for (const p of store.payableTitles ?? []) {
    check('Conta a pagar', p.id, 'issueDate', p.issueDate, p.description);
    check('Conta a pagar', p.id, 'competenceDate', p.competenceDate, p.description);
    check('Conta a pagar', p.id, 'dueDate', p.dueDate, p.description);
  }
  for (const pm of store.paymentRecords ?? []) {
    check('Pagamento', pm.id, 'paidAt', pm.paidAt, `Pagamento ${pm.id}`);
  }
  for (const tpl of store.recurringExpenseTemplates ?? []) {
    check('Recorrência', tpl.id, 'startDate', tpl.startDate, tpl.description);
    check('Recorrência', tpl.id, 'endDate', tpl.endDate, tpl.description);
  }
  for (const m of store.financialMovements ?? []) {
    check('Movimentação financeira', m.id, 'occurredAt', m.occurredAt, m.description);
    check('Movimentação financeira', m.id, 'competenceDate', m.competenceDate, m.description);
  }
  for (const tr of store.accountTransfers ?? []) {
    check('Transferência', tr.id, 'transferDate', tr.transferDate, tr.description);
  }
  for (const rev of store.financialReversals ?? []) {
    check('Estorno', rev.id, 'reversedAt', rev.reversedAt, rev.reason);
  }
  for (const b of store.budgets ?? []) {
    check('Orçamento', b.id, 'issueDate', b.issueDate, b.code);
    check('Orçamento', b.id, 'validUntil', b.validUntil, b.code);
  }
  for (const ce of store.commissionEntries ?? []) {
    check('Comissão', ce.id, 'referenceDate', ce.referenceDate, ce.procedureNameSnapshot);
  }
  for (const po of store.professionalPayouts ?? []) {
    check('Repasse', po.id, 'periodStart', po.periodStart, `Repasse ${po.id}`);
    check('Repasse', po.id, 'periodEnd', po.periodEnd, `Repasse ${po.id}`);
    check('Repasse', po.id, 'paidAt', po.paidAt, `Repasse ${po.id}`);
  }
  for (const pc of store.pricingCostItems ?? []) {
    check('Custo de precificação', pc.id, 'effectiveDate', pc.effectiveDate, pc.description);
    check('Custo de precificação', pc.id, 'importedPeriodStart', pc.importedPeriodStart, pc.description);
    check('Custo de precificação', pc.id, 'importedPeriodEnd', pc.importedPeriodEnd, pc.description);
  }

  return issues;
}

function collectIds(items: Array<{ id?: unknown }> | undefined, label: string, errors: string[]): Set<string> {
  const ids = new Set<string>();
  if (!Array.isArray(items)) return ids;
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !item.id.trim()) {
      errors.push(`${label}[${i}]: registro inválido ou sem identificador (id).`);
      continue;
    }
    if (ids.has(item.id)) {
      errors.push(`${label}: identificador duplicado (${item.id}).`);
    }
    ids.add(item.id);
  }
  return ids;
}

/**
 * Validates structural and referential integrity of an imported backup store (HT-BUG-005).
 * Rejects orphan clinical/financial records, incompatible cross-references, invalid civil dates,
 * and non-integer monetary values.
 */
export function validateStoreReferentialIntegrity(store: StorageSchemaV1): StoreIntegrityResult {
  const errors: string[] = [];

  const orgIds = collectIds(store.organizations, 'Organizações', errors);
  const clinicIds = collectIds(store.clinics, 'Clínicas', errors);
  const profIds = collectIds(store.professionals, 'Profissionais', errors);
  const patientIds = collectIds(store.patients, 'Pacientes', errors);
  const apptIds = collectIds(store.appointments, 'Agendamentos', errors);
  const procIds = collectIds(store.procedures, 'Procedimentos', errors);
  const planIds = collectIds(store.treatmentPlans, 'Planos de tratamento', errors);
  const templateIds = collectIds(store.clinicalTemplates, 'Modelos clínicos', errors);

  const accountIds = collectIds(store.financialAccounts, 'Contas financeiras', errors);
  const categoryIds = collectIds(store.financialCategories, 'Categorias financeiras', errors);
  const costCenterIds = collectIds(store.costCenters, 'Centros de custo', errors);
  const paymentMethodIds = collectIds(store.paymentMethods, 'Meios de pagamento', errors);
  const supplierIds = collectIds(store.suppliers, 'Fornecedores', errors);
  const receivableIds = collectIds(store.receivableTitles, 'Contas a receber', errors);
  const receiptIds = collectIds(store.receiptRecords, 'Recebimentos', errors);
  const cardSettlementIds = collectIds(store.cardSettlements, 'Liquidações de cartão', errors);
  const payableIds = collectIds(store.payableTitles, 'Contas a pagar', errors);
  const paymentIds = collectIds(store.paymentRecords, 'Pagamentos', errors);
  collectIds(store.recurringExpenseTemplates, 'Recorrências', errors);
  collectIds(store.financialMovements, 'Movimentações financeiras', errors);
  collectIds(store.accountTransfers, 'Transferências', errors);
  collectIds(store.financialReversals, 'Estornos', errors);
  const budgetIds = collectIds(store.budgets, 'Orçamentos', errors);
  const commRuleIds = collectIds(store.commissionRules, 'Regras de comissão', errors);
  const commEntryIds = collectIds(store.commissionEntries, 'Comissões', errors);
  const payoutIds = collectIds(store.professionalPayouts, 'Repasses', errors);

  if (!orgIds.has(store.selectedOrganizationId)) {
    errors.push('Organização selecionada não encontrada na lista de organizações.');
  }
  if (!clinicIds.has(store.selectedClinicId)) {
    errors.push('Clínica selecionada não encontrada na lista de clínicas.');
  }

  const clinicById = new Map(store.clinics.map((c) => [c.id, c]));
  const profById = new Map(store.professionals.map((p) => [p.id, p]));
  const patientById = new Map(store.patients.map((p) => [p.id, p]));

  for (const clinic of store.clinics) {
    if (!orgIds.has(clinic.organizationId)) {
      errors.push(`Clínica "${clinic.name}" referencia organização inexistente.`);
    }
  }
  for (const prof of store.professionals) {
    if (!orgIds.has(prof.organizationId)) {
      errors.push(`Profissional "${prof.name}" referencia organização inexistente.`);
    }
    const linkedClinic = clinicById.get(prof.clinicId);
    if (!linkedClinic) {
      errors.push(`Profissional "${prof.name}" referencia clínica inexistente.`);
    } else if (linkedClinic.organizationId !== prof.organizationId) {
      errors.push(
        `Profissional "${prof.name}" referencia clínica pertencente a outra organização (violação cross-tenant).`
      );
    }
  }
  const todayIso = new Date().toISOString().slice(0, 10);
  const acquisitionChannelById = new Map(
    (store.crmAcquisitionChannels ?? []).map((ch) => [ch.id, ch])
  );
  for (const patient of store.patients) {
    if (!orgIds.has(patient.organizationId)) {
      errors.push(`Paciente "${patient.fullName}" referencia organização inexistente.`);
    }
    const linkedClinic = clinicById.get(patient.clinicId);
    if (!linkedClinic) {
      errors.push(`Paciente "${patient.fullName}" referencia clínica inexistente.`);
    } else if (linkedClinic.organizationId !== patient.organizationId) {
      errors.push(
        `Paciente "${patient.fullName}" referencia clínica de outra organização (violação cross-tenant).`
      );
    }
    if (patient.birthDate !== undefined && patient.birthDate !== '') {
      if (!isValidCivilDate(patient.birthDate)) {
        errors.push(
          `Paciente "${patient.fullName}" possui data de nascimento civil inválida (${patient.birthDate}).`
        );
      } else if (patient.birthDate > todayIso) {
        errors.push(
          `Paciente "${patient.fullName}" possui data de nascimento futura (${patient.birthDate}).`
        );
      }
    }
    if (patient.acquisitionChannelId && acquisitionChannelById.size > 0) {
      const channel = acquisitionChannelById.get(patient.acquisitionChannelId);
      if (!channel || channel.organizationId !== patient.organizationId) {
        errors.push(
          `Paciente "${patient.fullName}" referencia canal de aquisição CRM inexistente ou de outra organização.`
        );
      }
    }
  }

  const apptById = new Map(store.appointments.map((a) => [a.id, a]));
  const receivableById = new Map((store.receivableTitles ?? []).map((r) => [r.id, r]));
  const budgetById = new Map((store.budgets ?? []).map((b) => [b.id, b]));

  // Appointments integrity (including cross-tenant verification)
  for (const appt of store.appointments) {
    if (!orgIds.has(appt.organizationId)) {
      errors.push(`Agendamento ${appt.id} referencia organização inexistente.`);
    }
    const linkedPatient = patientById.get(appt.patientId);
    if (!linkedPatient) {
      errors.push(`Agendamento ${appt.id} referencia paciente inexistente.`);
    } else if (linkedPatient.organizationId !== appt.organizationId) {
      errors.push(
        `Agendamento ${appt.id} vincula paciente de outra organização (violação cross-tenant).`
      );
    }
    const linkedProf = profById.get(appt.professionalId);
    if (!linkedProf) {
      errors.push(`Agendamento ${appt.id} referencia profissional inexistente.`);
    } else if (linkedProf.organizationId !== appt.organizationId) {
      errors.push(
        `Agendamento ${appt.id} vincula profissional de outra organização (violação cross-tenant).`
      );
    }
    if (appt.modality !== undefined && appt.modality !== 'presencial' && appt.modality !== 'teleconsulta') {
      errors.push(`Agendamento ${appt.id} possui modalidade inválida (${String(appt.modality)}).`);
    }
    const hasTeleMeta = hasTeleconsultationMetadata(appt.teleconsultation);
    if (appt.type === 'teleconsulta' && appt.modality === 'presencial') {
      errors.push(
        `Agendamento ${appt.id} apresenta contradição: tipo "teleconsulta" com modalidade "presencial".`
      );
    }
    if (
      INCOMPATIBLE_TELECONSULTATION_APPOINTMENT_TYPES.has(appt.type) &&
      (appt.modality === 'teleconsulta' || hasTeleMeta)
    ) {
      errors.push(
        `Agendamento ${appt.id} apresenta contradição: tipo "${appt.type}" não pode ser combinado com teleconsulta.`
      );
    }
    if (appt.modality === 'presencial' && hasTeleMeta) {
      errors.push(
        `Agendamento ${appt.id} apresenta contradição: modalidade "presencial" com metadados de teleconsulta.`
      );
    }

    const isTele = appt.modality === 'teleconsulta' || appt.type === 'teleconsulta';
    const isActiveTeleStatus = ACTIVE_TELECONSULTATION_STATUSES.has(appt.status);
    if (isTele && isActiveTeleStatus) {
      const urlCheck = validateTeleconsultationUrl(appt.teleconsultation?.meetingUrl);
      if (!urlCheck.valid) {
        errors.push(
          `Agendamento de teleconsulta ativo ${appt.id} possui link inválido ou ausente: ${urlCheck.error}`
        );
      }
      if (
        appt.teleconsultation?.guardianParticipation &&
        !appt.teleconsultation.guardianName?.trim()
      ) {
        errors.push(
          `Agendamento de teleconsulta ${appt.id} indica participação de responsável sem nome informado.`
        );
      }
    } else if (appt.teleconsultation?.meetingUrl?.trim()) {
      const urlCheck = validateTeleconsultationUrl(appt.teleconsultation.meetingUrl);
      if (!urlCheck.valid) {
        errors.push(
          `Agendamento ${appt.id} possui URL de teleconsulta insegura ou inválida: ${urlCheck.error}`
        );
      }
    }
  }

  // Clinical records integrity (prevent orphan & cross-tenant clinical records)
  for (const mh of store.medicalHistories) {
    const linkedPatient = patientById.get(mh.patientId);
    if (!linkedPatient) {
      errors.push(`Anamnese ${mh.id} referencia paciente inexistente.`);
    } else if (linkedPatient.organizationId !== mh.organizationId) {
      errors.push(`Anamnese ${mh.id} vincula paciente de outra organização (violação cross-tenant).`);
    }
  }
  for (const note of store.clinicalNotes) {
    const linkedPatient = patientById.get(note.patientId);
    if (!linkedPatient) {
      errors.push(`Evolução ${note.id} referencia paciente inexistente.`);
    } else if (linkedPatient.organizationId !== note.organizationId) {
      errors.push(`Evolução ${note.id} vincula paciente de outra organização (violação cross-tenant).`);
    }
    const linkedProf = profById.get(note.professionalId);
    if (!linkedProf) {
      errors.push(`Evolução ${note.id} referencia profissional inexistente.`);
    } else if (linkedProf.organizationId !== note.organizationId) {
      errors.push(`Evolução ${note.id} vincula profissional de outra organização (violação cross-tenant).`);
    }
    if (note.appointmentId) {
      const linked = apptById.get(note.appointmentId);
      if (!linked || linked.patientId !== note.patientId || linked.organizationId !== note.organizationId) {
        errors.push(`Evolução ${note.id} referencia atendimento inexistente ou de outro paciente/organização.`);
      }
    }
  }
  for (const form of store.clinicalFormRecords ?? []) {
    if (!patientIds.has(form.patientId)) {
      errors.push(`Ficha clínica ${form.id} referencia paciente inexistente.`);
    }
    if (!profIds.has(form.professionalId)) {
      errors.push(`Ficha clínica ${form.id} referencia profissional inexistente.`);
    }
    if (!templateIds.has(form.templateId)) {
      errors.push(`Ficha clínica ${form.id} referencia modelo clínico inexistente.`);
    }
    if (form.appointmentId) {
      const linked = apptById.get(form.appointmentId);
      if (!linked || linked.patientId !== form.patientId) {
        errors.push(`Ficha clínica ${form.id} referencia atendimento incompatível.`);
      }
    }
  }
  for (const doc of store.clinicalDocuments ?? []) {
    if (!patientIds.has(doc.patientId)) {
      errors.push(`Documento clínico ${doc.id} referencia paciente inexistente.`);
    }
    if (!profIds.has(doc.professionalId)) {
      errors.push(`Documento clínico ${doc.id} referencia profissional inexistente.`);
    }
    if (doc.appointmentId) {
      const linked = apptById.get(doc.appointmentId);
      if (!linked || linked.patientId !== doc.patientId) {
        errors.push(`Documento clínico ${doc.id} referencia atendimento inexistente ou incompatível.`);
      }
    }
  }
  for (const att of store.clinicalAttachments ?? []) {
    if (!patientIds.has(att.patientId)) {
      errors.push(`Anexo clínico ${att.id} referencia paciente inexistente.`);
    }
    if (!profIds.has(att.professionalId)) {
      errors.push(`Anexo clínico ${att.id} referencia profissional inexistente.`);
    }
    if (att.appointmentId) {
      const linked = apptById.get(att.appointmentId);
      if (!linked || linked.patientId !== att.patientId) {
        errors.push(`Anexo clínico ${att.id} referencia atendimento inexistente ou incompatível.`);
      }
    }
  }
  for (const odo of store.odontogramRecords ?? []) {
    if (!patientIds.has(odo.patientId)) {
      errors.push(`Odontograma ${odo.id} referencia paciente inexistente.`);
    }
    if (!profIds.has(odo.professionalId)) {
      errors.push(`Odontograma ${odo.id} referencia profissional inexistente.`);
    }
    if (odo.appointmentId) {
      const linked = apptById.get(odo.appointmentId);
      if (!linked || linked.patientId !== odo.patientId) {
        errors.push(`Odontograma ${odo.id} referencia atendimento inexistente ou de outro paciente.`);
      }
    }
  }
  for (const vs of store.vitalSignsRecords ?? []) {
    if (!patientIds.has(vs.patientId)) {
      errors.push(`Sinais vitais ${vs.id} referencia paciente inexistente.`);
    }
    if (!profIds.has(vs.professionalId)) {
      errors.push(`Sinais vitais ${vs.id} referencia profissional inexistente.`);
    }
    if (vs.appointmentId) {
      const linked = apptById.get(vs.appointmentId);
      if (!linked || linked.patientId !== vs.patientId) {
        errors.push(`Sinais vitais ${vs.id} referencia atendimento inexistente ou de outro paciente.`);
      }
    }
  }
  for (const alertRec of store.patientClinicalAlerts ?? []) {
    if (!patientIds.has(alertRec.patientId)) {
      errors.push(`Alerta clínico ${alertRec.id} referencia paciente inexistente.`);
    }
  }
  for (const plan of store.treatmentPlans ?? []) {
    if (!patientIds.has(plan.patientId)) {
      errors.push(`Plano de tratamento ${plan.id} referencia paciente inexistente.`);
    }
    if (!profIds.has(plan.responsibleProfessionalId)) {
      errors.push(`Plano de tratamento ${plan.id} referencia profissional inexistente.`);
    }
    for (const stage of plan.stages ?? []) {
      if (stage.procedureId && !procIds.has(stage.procedureId)) {
        errors.push(`Etapa "${stage.title}" do plano ${plan.id} referencia procedimento inexistente.`);
      }
      if (stage.linkedAppointmentId) {
        const linked = apptById.get(stage.linkedAppointmentId);
        if (!linked || linked.patientId !== plan.patientId) {
          errors.push(`Etapa "${stage.title}" do plano ${plan.id} referencia agendamento inexistente ou de outro paciente.`);
        }
      }
    }
  }

  // Financial accounts integrity
  for (const acc of store.financialAccounts ?? []) {
    if (!isSafeMoneyCents(acc.initialBalanceCents)) {
      errors.push(`Conta financeira "${acc.name}" possui saldo inicial fora do padrão de centavos inteiros.`);
    }
    if (acc.initialBalanceDate && !isValidCivilDate(acc.initialBalanceDate)) {
      errors.push(`Conta financeira "${acc.name}" possui data de referência do saldo inicial inválida.`);
    }
  }

  // Receivable titles & installments integrity
  const installmentIdsByTitle = new Map<string, Set<string>>();
  for (const t of store.receivableTitles ?? []) {
    if (!categoryIds.has(t.categoryId)) {
      errors.push(`Conta a receber ${t.id} referencia categoria inexistente.`);
    }
    if (t.patientId && !patientIds.has(t.patientId)) {
      errors.push(`Conta a receber ${t.id} referencia paciente inexistente.`);
    }
    if (t.professionalId && !profIds.has(t.professionalId)) {
      errors.push(`Conta a receber ${t.id} referencia profissional inexistente.`);
    }
    if (t.costCenterId && !costCenterIds.has(t.costCenterId)) {
      errors.push(`Conta a receber ${t.id} referencia centro de custo inexistente.`);
    }
    if (t.appointmentId && !apptIds.has(t.appointmentId)) {
      errors.push(`Conta a receber ${t.id} referencia atendimento inexistente.`);
    }
    if (t.treatmentPlanId && !planIds.has(t.treatmentPlanId)) {
      errors.push(`Conta a receber ${t.id} referencia plano de tratamento inexistente.`);
    }
    if (t.budgetId && !budgetIds.has(t.budgetId)) {
      errors.push(`Conta a receber ${t.id} referencia orçamento inexistente.`);
    }
    if (
      !isSafeMoneyCents(t.grossAmountCents) ||
      !isSafeMoneyCents(t.discountCents) ||
      !isSafeMoneyCents(t.additionCents) ||
      !isSafeMoneyCents(t.netAmountCents)
    ) {
      errors.push(`Conta a receber ${t.id} possui valores monetários inválidos.`);
    }
    if (!Array.isArray(t.installments) || t.installments.length === 0) {
      errors.push(`Conta a receber ${t.id} não possui parcelas válidas.`);
    } else {
      const set = new Set<string>();
      for (const inst of t.installments) {
        if (!inst.id || !isSafeMoneyCents(inst.amountCents) || !isSafeMoneyCents(inst.paidAmountCents)) {
          errors.push(`Parcela da conta a receber ${t.id} possui estrutura ou valor inválido.`);
        } else {
          set.add(inst.id);
        }
      }
      installmentIdsByTitle.set(t.id, set);
    }
  }

  // Receipt records integrity
  for (const r of store.receiptRecords ?? []) {
    if (!receivableIds.has(r.receivableTitleId)) {
      errors.push(`Recebimento ${r.id} referencia conta a receber inexistente.`);
    } else {
      const titleInsts = installmentIdsByTitle.get(r.receivableTitleId);
      if (titleInsts && !titleInsts.has(r.installmentId)) {
        errors.push(`Recebimento ${r.id} referencia parcela incompatível com o título.`);
      }
    }
    if (!paymentMethodIds.has(r.paymentMethodId)) {
      errors.push(`Recebimento ${r.id} referencia meio de pagamento inexistente.`);
    }
    if (!accountIds.has(r.financialAccountId)) {
      errors.push(`Recebimento ${r.id} referencia conta financeira inexistente.`);
    }
    if (
      !isSafeMoneyCents(r.grossAmountCents) ||
      !isSafeMoneyCents(r.netAmountCents) ||
      !isSafeMoneyCents(r.feeCents)
    ) {
      errors.push(`Recebimento ${r.id} possui valores monetários inválidos.`);
    }
  }

  // Card settlements integrity
  for (const cs of store.cardSettlements ?? []) {
    if (!receivableIds.has(cs.receivableTitleId)) {
      errors.push(`Liquidação de cartão ${cs.id} referencia título a receber inexistente.`);
    }
    if (!receiptIds.has(cs.receiptRecordId)) {
      errors.push(`Liquidação de cartão ${cs.id} referencia recebimento inexistente.`);
    }
    if (!paymentMethodIds.has(cs.paymentMethodId)) {
      errors.push(`Liquidação de cartão ${cs.id} referencia meio de pagamento inexistente.`);
    }
    if (!accountIds.has(cs.destinationAccountId)) {
      errors.push(`Liquidação de cartão ${cs.id} referencia conta destino inexistente.`);
    }
  }

  // Payable titles & payments integrity
  for (const p of store.payableTitles ?? []) {
    if (!categoryIds.has(p.categoryId)) {
      errors.push(`Conta a pagar ${p.id} referencia categoria inexistente.`);
    }
    if (p.supplierId && !supplierIds.has(p.supplierId)) {
      errors.push(`Conta a pagar ${p.id} referencia fornecedor inexistente.`);
    }
    if (p.costCenterId && !costCenterIds.has(p.costCenterId)) {
      errors.push(`Conta a pagar ${p.id} referencia centro de custo inexistente.`);
    }
    if (!isSafeMoneyCents(p.amountCents) || !isSafeMoneyCents(p.paidAmountCents)) {
      errors.push(`Conta a pagar ${p.id} possui valores monetários inválidos.`);
    }
  }
  for (const pm of store.paymentRecords ?? []) {
    if (!payableIds.has(pm.payableTitleId)) {
      errors.push(`Pagamento ${pm.id} referencia conta a pagar inexistente.`);
    }
    if (!paymentMethodIds.has(pm.paymentMethodId)) {
      errors.push(`Pagamento ${pm.id} referencia meio de pagamento inexistente.`);
    }
    if (!accountIds.has(pm.financialAccountId)) {
      errors.push(`Pagamento ${pm.id} referencia conta financeira inexistente.`);
    }
    if (!isSafeMoneyCents(pm.totalOutflowCents) || !isSafeMoneyCents(pm.principalPaidCents)) {
      errors.push(`Pagamento ${pm.id} possui valores monetários inválidos.`);
    }
  }

  // Movements & Transfers & Reversals
  for (const m of store.financialMovements ?? []) {
    if (!accountIds.has(m.accountId)) {
      errors.push(`Movimentação financeira ${m.id} referencia conta financeira inexistente.`);
    }
    if (!isSafeMoneyCents(m.amountCents) || m.amountCents <= 0) {
      errors.push(`Movimentação financeira ${m.id} possui valor inválido.`);
    }
    if (m.categoryId && !categoryIds.has(m.categoryId)) {
      errors.push(`Movimentação financeira ${m.id} referencia categoria inexistente.`);
    }
    if (m.costCenterId && !costCenterIds.has(m.costCenterId)) {
      errors.push(`Movimentação financeira ${m.id} referencia centro de custo inexistente.`);
    }
  }
  for (const tr of store.accountTransfers ?? []) {
    if (!accountIds.has(tr.sourceAccountId) || !accountIds.has(tr.destinationAccountId)) {
      errors.push(`Transferência ${tr.id} referencia conta de origem ou destino inexistente.`);
    }
    if (tr.sourceAccountId === tr.destinationAccountId) {
      errors.push(`Transferência ${tr.id} possui origem igual ao destino.`);
    }
    if (!isSafeMoneyCents(tr.amountCents) || tr.amountCents <= 0) {
      errors.push(`Transferência ${tr.id} possui valor inválido.`);
    }
  }
  for (const rev of store.financialReversals ?? []) {
    if (rev.targetType === 'receipt' && !receiptIds.has(rev.targetId)) {
      errors.push(`Estorno ${rev.id} referencia recebimento inexistente.`);
    } else if (rev.targetType === 'payment' && !paymentIds.has(rev.targetId)) {
      errors.push(`Estorno ${rev.id} referencia pagamento inexistente.`);
    } else if (rev.targetType === 'card_settlement' && !cardSettlementIds.has(rev.targetId)) {
      errors.push(`Estorno ${rev.id} referencia liquidação de cartão inexistente.`);
    }
    if (!isSafeMoneyCents(rev.amountCents) || rev.amountCents <= 0) {
      errors.push(`Estorno ${rev.id} possui valor inválido.`);
    }
  }

  // Budgets integrity (including anti-duplicate receivable conversion & patient match)
  const seenConvertedReceivables = new Set<string>();
  for (const b of store.budgets ?? []) {
    if (!patientIds.has(b.patientId)) {
      errors.push(`Orçamento ${b.code || b.id} referencia paciente inexistente.`);
    }
    if (!profIds.has(b.professionalId)) {
      errors.push(`Orçamento ${b.code || b.id} referencia profissional inexistente.`);
    }
    if (b.treatmentPlanId && !planIds.has(b.treatmentPlanId)) {
      errors.push(`Orçamento ${b.code || b.id} referencia plano de tratamento inexistente.`);
    }
    if (b.convertedReceivableTitleId) {
      if (!receivableIds.has(b.convertedReceivableTitleId)) {
        errors.push(`Orçamento ${b.code || b.id} referencia conta a receber convertida inexistente.`);
      } else {
        if (seenConvertedReceivables.has(b.convertedReceivableTitleId)) {
          errors.push(
            `Orçamento ${b.code || b.id} compartilha conta a receber convertida duplicada (${b.convertedReceivableTitleId}).`
          );
        }
        seenConvertedReceivables.add(b.convertedReceivableTitleId);
        const linkedRec = receivableById.get(b.convertedReceivableTitleId);
        if (linkedRec?.patientId && linkedRec.patientId !== b.patientId) {
          errors.push(
            `Orçamento ${b.code || b.id} referencia conta a receber pertencente a outro paciente.`
          );
        }
      }
    }
    if (!isSafeMoneyCents(b.netTotalCents) || !isSafeMoneyCents(b.subtotalCents)) {
      errors.push(`Orçamento ${b.code || b.id} possui valores monetários inválidos.`);
    }
  }

  // Commissions & payouts integrity
  for (const rule of store.commissionRules ?? []) {
    if (!profIds.has(rule.professionalId)) {
      errors.push(`Regra de comissão ${rule.id} referencia profissional inexistente.`);
    }
    if (rule.procedureId && !procIds.has(rule.procedureId)) {
      errors.push(`Regra de comissão ${rule.id} referencia procedimento inexistente.`);
    }
  }
  for (const ce of store.commissionEntries ?? []) {
    if (!profIds.has(ce.professionalId)) {
      errors.push(`Comissão ${ce.id} referencia profissional inexistente.`);
    }
    if (ce.patientId && !patientIds.has(ce.patientId)) {
      errors.push(`Comissão ${ce.id} referencia paciente inexistente.`);
    }
    if (ce.ruleId && !commRuleIds.has(ce.ruleId)) {
      errors.push(`Comissão ${ce.id} referencia regra de comissão inexistente.`);
    }
    if (ce.payoutId && !payoutIds.has(ce.payoutId)) {
      errors.push(`Comissão ${ce.id} referencia repasse inexistente.`);
    }
    if (!isSafeMoneyCents(ce.baseAmountCents) || !isSafeMoneyCents(ce.commissionAmountCents)) {
      errors.push(`Comissão ${ce.id} possui valores monetários inválidos.`);
    }
  }
  for (const po of store.professionalPayouts ?? []) {
    if (!profIds.has(po.professionalId)) {
      errors.push(`Repasse ${po.id} referencia profissional inexistente.`);
    }
    if (!accountIds.has(po.financialAccountId)) {
      errors.push(`Repasse ${po.id} referencia conta financeira inexistente.`);
    }
    if (!paymentMethodIds.has(po.paymentMethodId)) {
      errors.push(`Repasse ${po.id} referencia meio de pagamento inexistente.`);
    }
    for (const cid of po.commissionEntryIds ?? []) {
      if (!commEntryIds.has(cid)) {
        errors.push(`Repasse ${po.id} referencia lançamento de comissão inexistente (${cid}).`);
      }
    }
    if (!isSafeMoneyCents(po.totalAmountCents) || po.totalAmountCents <= 0) {
      errors.push(`Repasse ${po.id} possui valor total inválido.`);
    }
  }

  // Pacote 010 — Precificação, Custos e Rentabilidade referential & monetary integrity
  const careProfileIds = collectIds(
    store.careStructureProfiles,
    'Estruturas de atendimento',
    errors
  );
  collectIds(store.pricingCostItems, 'Custos de precificação', errors);
  collectIds(store.productiveCapacityConfigs, 'Configurações de capacidade', errors);
  const pricingMatIds = collectIds(store.pricingMaterials, 'Materiais de precificação', errors);
  const techSheetIds = collectIds(store.procedureTechnicalSheets, 'Fichas técnicas', errors);
  collectIds(store.pricingSnapshots, 'Snapshots de precificação', errors);
  collectIds(store.pricingSimulationScenarios, 'Cenários de simulação', errors);

  for (const prof of store.careStructureProfiles ?? []) {
    if (!orgIds.has(prof.organizationId)) {
      errors.push(`Estrutura "${prof.name}" referencia organização inexistente.`);
    }
    if (prof.clinicId && !clinicIds.has(prof.clinicId)) {
      errors.push(`Estrutura "${prof.name}" referencia clínica inexistente.`);
    }
    if (prof.professionalId && !profIds.has(prof.professionalId)) {
      errors.push(`Estrutura "${prof.name}" referencia profissional inexistente.`);
    }
  }
  for (const cost of store.pricingCostItems ?? []) {
    if (cost.profileId && !careProfileIds.has(cost.profileId)) {
      errors.push(`Custo "${cost.description}" referencia estrutura de atendimento inexistente.`);
    }
    if (cost.costCenterId && !costCenterIds.has(cost.costCenterId)) {
      errors.push(`Custo "${cost.description}" referencia centro de custo inexistente.`);
    }
    if (!isSafeMoneyCents(cost.amountCents) || !isSafeMoneyCents(cost.monthlyEquivalentCents)) {
      errors.push(`Custo "${cost.description}" possui valores monetários inválidos.`);
    }
    if (cost.isSharedCost) {
      const totalBp = (cost.allocations ?? []).reduce((s, a) => s + (a.percentageBp ?? 0), 0);
      if (totalBp > 10000) {
        errors.push(`Custo compartilhado "${cost.description}" possui rateio superior a 100%.`);
      }
    }
  }
  for (const cap of store.productiveCapacityConfigs ?? []) {
    if (!careProfileIds.has(cap.profileId)) {
      errors.push(`Capacidade produtiva ${cap.id} referencia estrutura inexistente.`);
    }
  }
  for (const mat of store.pricingMaterials ?? []) {
    if (!isSafeMoneyCents(mat.purchaseTotalCents) || mat.purchaseQuantity <= 0 || mat.conversionFactor <= 0) {
      errors.push(`Material "${mat.name}" possui quantidade, fator de conversão ou valor inválido.`);
    }
  }
  for (const sheet of store.procedureTechnicalSheets ?? []) {
    if (!procIds.has(sheet.procedureId)) {
      errors.push(`Ficha técnica "${sheet.techniqueLabel}" referencia procedimento inexistente.`);
    }
    if (!careProfileIds.has(sheet.profileId)) {
      errors.push(`Ficha técnica "${sheet.techniqueLabel}" referencia estrutura inexistente.`);
    }
    for (const item of sheet.items ?? []) {
      if (item.materialId && !pricingMatIds.has(item.materialId)) {
        errors.push(`Item "${item.description}" da ficha "${sheet.techniqueLabel}" referencia material inexistente.`);
      }
      if (!isSafeMoneyCents(item.computedCostCents)) {
        errors.push(`Item "${item.description}" da ficha "${sheet.techniqueLabel}" possui custo inválido.`);
      }
    }
  }
  for (const snap of store.pricingSnapshots ?? []) {
    if (!procIds.has(snap.procedureId)) {
      errors.push(`Snapshot de precificação ${snap.id} referencia procedimento inexistente.`);
    }
    if (!careProfileIds.has(snap.profileId)) {
      errors.push(`Snapshot de precificação ${snap.id} referencia estrutura inexistente.`);
    }
    if (!techSheetIds.has(snap.technicalSheetId)) {
      errors.push(`Snapshot de precificação ${snap.id} referencia ficha técnica inexistente.`);
    }
    if (!isSafeMoneyCents(snap.approvedPriceCents)) {
      errors.push(`Snapshot de precificação ${snap.id} possui preço aprovado inválido.`);
    }
  }

  // Pacote 011 — Gestão Cirúrgica e Acompanhamento Pós-Operatório referential integrity
  const surgicalCaseIds = collectIds(store.surgicalCases, 'Casos cirúrgicos', errors);
  collectIds(store.surgicalOperativeRecords, 'Registros transoperatórios', errors);
  collectIds(store.surgicalMaterialItems, 'Materiais/implantes cirúrgicos', errors);
  const followUpPlanIds = collectIds(store.postOpFollowUpPlans, 'Planos pós-operatórios', errors);
  collectIds(store.postOpEvolutions, 'Evoluções pós-operatórias', errors);
  collectIds(store.postOpComplications, 'Intercorrências pós-operatórias', errors);
  collectIds(store.postOpContacts, 'Contatos pós-operatórios', errors);
  collectIds(store.surgicalProtocolTemplates, 'Modelos estruturais cirúrgicos', errors);

  const surgicalCaseById = new Map((store.surgicalCases ?? []).map((c) => [c.id, c]));
  const docById = new Map((store.clinicalDocuments ?? []).map((d) => [d.id, d]));

  for (const sCase of store.surgicalCases ?? []) {
    if (!orgIds.has(sCase.organizationId)) {
      errors.push(`Caso cirúrgico "${sCase.code}" referencia organização inexistente.`);
    }
    if (!patientIds.has(sCase.patientId)) {
      errors.push(`Caso cirúrgico "${sCase.code}" referencia paciente inexistente.`);
    }
    if (!profIds.has(sCase.responsibleProfessionalId)) {
      errors.push(`Caso cirúrgico "${sCase.code}" referencia profissional inexistente.`);
    }
    if (sCase.plannedDate && !isValidCivilDate(sCase.plannedDate)) {
      errors.push(`Caso cirúrgico "${sCase.code}" possui data prevista inválida (${sCase.plannedDate}).`);
    }
    if (sCase.linkedAppointmentId) {
      const linkedAppt = apptById.get(sCase.linkedAppointmentId);
      if (!linkedAppt || linkedAppt.patientId !== sCase.patientId) {
        errors.push(`Caso cirúrgico "${sCase.code}" referencia agendamento inexistente ou de outro paciente.`);
      }
    }
    if (sCase.linkedBudgetId && !budgetIds.has(sCase.linkedBudgetId)) {
      errors.push(`Caso cirúrgico "${sCase.code}" referencia orçamento inexistente.`);
    }
    if (sCase.treatmentPlanId && !planIds.has(sCase.treatmentPlanId)) {
      errors.push(`Caso cirúrgico "${sCase.code}" referencia plano de tratamento inexistente.`);
    }
    for (const docId of sCase.linkedDocumentIds ?? []) {
      const doc = docById.get(docId);
      if (!doc || doc.patientId !== sCase.patientId) {
        errors.push(`Caso cirúrgico "${sCase.code}" referencia documento clínico incompatível (${docId}).`);
      }
    }
    for (const extra of sCase.extraCosts ?? []) {
      if (!isSafeMoneyCents(extra.estimatedCents) || extra.estimatedCents < 0) {
        errors.push(`Caso cirúrgico "${sCase.code}" possui custo extra estimado inválido.`);
      }
      if (extra.linkedPayableId && !payableIds.has(extra.linkedPayableId)) {
        errors.push(`Caso cirúrgico "${sCase.code}" referencia conta a pagar inexistente (${extra.linkedPayableId}).`);
      }
    }
  }

  for (const rec of store.surgicalOperativeRecords ?? []) {
    const parentCase = surgicalCaseById.get(rec.surgicalCaseId);
    if (!parentCase) {
      errors.push(`Registro transoperatório ${rec.id} referencia caso cirúrgico inexistente.`);
    } else if (parentCase.patientId !== rec.patientId) {
      errors.push(`Registro transoperatório ${rec.id} possui paciente incompatível com o caso cirúrgico.`);
    }
    if (!profIds.has(rec.responsibleProfessionalId)) {
      errors.push(`Registro transoperatório ${rec.id} referencia profissional inexistente.`);
    }
    if (!Number.isFinite(rec.actualDurationMinutes) || rec.actualDurationMinutes <= 0) {
      errors.push(`Registro transoperatório ${rec.id} possui duração real inválida.`);
    }
  }

  for (const mat of store.surgicalMaterialItems ?? []) {
    const parentCase = surgicalCaseById.get(mat.surgicalCaseId);
    if (!parentCase) {
      errors.push(`Material cirúrgico ${mat.id} referencia caso cirúrgico inexistente.`);
    } else if (parentCase.patientId !== mat.patientId) {
      errors.push(`Material cirúrgico ${mat.id} possui paciente incompatível com o caso cirúrgico.`);
    }
    if (!Number.isFinite(mat.quantity) || mat.quantity <= 0) {
      errors.push(`Material cirúrgico "${mat.productName}" possui quantidade inválida.`);
    }
    if (mat.unitCostCents !== undefined && (!isSafeMoneyCents(mat.unitCostCents) || mat.unitCostCents < 0)) {
      errors.push(`Material cirúrgico "${mat.productName}" possui custo unitário inválido.`);
    }
    if (mat.totalCostCents !== undefined && (!isSafeMoneyCents(mat.totalCostCents) || mat.totalCostCents < 0)) {
      errors.push(`Material cirúrgico "${mat.productName}" possui custo total inválido.`);
    }
  }

  for (const plan of store.postOpFollowUpPlans ?? []) {
    const parentCase = surgicalCaseById.get(plan.surgicalCaseId);
    if (!parentCase) {
      errors.push(`Plano pós-operatório ${plan.id} referencia caso cirúrgico inexistente.`);
    } else if (parentCase.patientId !== plan.patientId) {
      errors.push(`Plano pós-operatório ${plan.id} possui paciente incompatível com o caso cirúrgico.`);
    }
    for (const ret of plan.scheduledReturns ?? []) {
      if (!isValidCivilDate(ret.plannedDate)) {
        errors.push(`Retorno pós-operatório ${ret.id} possui data prevista inválida.`);
      }
      if (ret.linkedAppointmentId && !apptIds.has(ret.linkedAppointmentId)) {
        errors.push(`Retorno pós-operatório ${ret.id} referencia agendamento inexistente.`);
      }
    }
  }

  for (const ev of store.postOpEvolutions ?? []) {
    if (!surgicalCaseIds.has(ev.surgicalCaseId)) {
      errors.push(`Evolução pós-operatória ${ev.id} referencia caso cirúrgico inexistente.`);
    }
    if (!followUpPlanIds.has(ev.followUpPlanId)) {
      errors.push(`Evolução pós-operatória ${ev.id} referencia plano pós-operatório inexistente.`);
    }
    if (!patientIds.has(ev.patientId)) {
      errors.push(`Evolução pós-operatória ${ev.id} referencia paciente inexistente.`);
    }
    if (
      ev.painScale0To10 !== null &&
      ev.painScale0To10 !== undefined &&
      (!Number.isInteger(ev.painScale0To10) || ev.painScale0To10 < 0 || ev.painScale0To10 > 10)
    ) {
      errors.push(`Evolução pós-operatória ${ev.id} possui escala de dor fora da faixa 0..10.`);
    }
  }

  for (const comp of store.postOpComplications ?? []) {
    if (!surgicalCaseIds.has(comp.surgicalCaseId)) {
      errors.push(`Intercorrência ${comp.id} referencia caso cirúrgico inexistente.`);
    }
    if (!patientIds.has(comp.patientId)) {
      errors.push(`Intercorrência ${comp.id} referencia paciente inexistente.`);
    }
    if (!isValidCivilDate(comp.recordedDate)) {
      errors.push(`Intercorrência ${comp.id} possui data inválida.`);
    }
  }

  for (const contact of store.postOpContacts ?? []) {
    if (!surgicalCaseIds.has(contact.surgicalCaseId)) {
      errors.push(`Contato pós-operatório ${contact.id} referencia caso cirúrgico inexistente.`);
    }
    if (!patientIds.has(contact.patientId)) {
      errors.push(`Contato pós-operatório ${contact.id} referencia paciente inexistente.`);
    }
  }

  // Pacote 012 — Estoque, Compras e Fornecedores referential, quantity & monetary integrity
  const invProductIds = collectIds(store.inventoryProducts, 'Produtos de estoque', errors);
  const invVariantIds = collectIds(store.inventoryProductVariants, 'Variantes de produtos', errors);
  collectIds(store.productSupplierLinks, 'Vínculos produto-fornecedor', errors);
  const invLocationIds = collectIds(store.inventoryLocations, 'Locais de armazenamento', errors);
  const invLotIds = collectIds(store.inventoryLots, 'Lotes de estoque', errors);
  const invSerialIds = collectIds(store.inventorySerialItems, 'Números de série', errors);
  collectIds(store.inventoryMovements, 'Movimentações de estoque', errors);
  collectIds(store.inventoryReservations, 'Reservas de estoque', errors);
  collectIds(store.inventoryConsumptionPendings, 'Pendências de consumo clínico', errors);
  collectIds(store.purchaseRequisitions, 'Solicitações de compra', errors);
  collectIds(store.purchaseQuotes, 'Cotações de compra', errors);
  const poIds = collectIds(store.purchaseOrders, 'Pedidos de compra', errors);
  const poReceiptIds = collectIds(store.purchaseReceipts, 'Recebimentos de compra', errors);
  collectIds(store.inventoryCounts, 'Inventários', errors);

  for (const prod of store.inventoryProducts ?? []) {
    if (!orgIds.has(prod.organizationId)) {
      errors.push(`Produto "${prod.name}" referencia organização inexistente.`);
    }
    if (
      !Number.isFinite(prod.purchaseToStorageFactor) ||
      prod.purchaseToStorageFactor <= 0 ||
      !Number.isFinite(prod.storageToConsumptionFactor) ||
      prod.storageToConsumptionFactor <= 0
    ) {
      errors.push(`Produto "${prod.name}" possui fator de conversão inválido (deve ser > 0).`);
    }
    if (!isSafeMoneyCents(prod.referenceCostCents) || prod.referenceCostCents < 0) {
      errors.push(`Produto "${prod.name}" possui custo de referência inválido.`);
    }
  }

  for (const v of store.inventoryProductVariants ?? []) {
    if (!invProductIds.has(v.productId)) {
      errors.push(`Variante "${v.label}" referencia produto inexistente.`);
    }
  }

  for (const link of store.productSupplierLinks ?? []) {
    if (!invProductIds.has(link.productId)) {
      errors.push(`Vínculo produto-fornecedor ${link.id} referencia produto inexistente.`);
    }
    if (!supplierIds.has(link.supplierId)) {
      errors.push(`Vínculo produto-fornecedor ${link.id} referencia fornecedor inexistente.`);
    }
    if (link.variantId && !invVariantIds.has(link.variantId)) {
      errors.push(`Vínculo produto-fornecedor ${link.id} referencia variante inexistente.`);
    }
    if (!isSafeMoneyCents(link.quotedPriceCents) || link.quotedPriceCents < 0) {
      errors.push(`Vínculo produto-fornecedor ${link.id} possui preço inválido.`);
    }
  }

  for (const loc of store.inventoryLocations ?? []) {
    if (!orgIds.has(loc.organizationId)) {
      errors.push(`Local "${loc.name}" referencia organização inexistente.`);
    }
  }

  for (const lot of store.inventoryLots ?? []) {
    if (!invProductIds.has(lot.productId)) {
      errors.push(`Lote "${lot.lotNumber}" referencia produto inexistente.`);
    }
    if (lot.variantId && !invVariantIds.has(lot.variantId)) {
      errors.push(`Lote "${lot.lotNumber}" referencia variante inexistente.`);
    }
    if (!invLocationIds.has(lot.initialLocationId)) {
      errors.push(`Lote "${lot.lotNumber}" referencia local de armazenamento inexistente.`);
    }
    if (lot.supplierId && !supplierIds.has(lot.supplierId)) {
      errors.push(`Lote "${lot.lotNumber}" referencia fornecedor inexistente.`);
    }
    if (lot.expirationDate && !lot.expirationNotApplicable && !isValidCivilDate(lot.expirationDate)) {
      errors.push(`Lote "${lot.lotNumber}" possui data de validade inválida (${lot.expirationDate}).`);
    }
    if (!isSafeMoneyCents(lot.unitAcquisitionCostCents) || lot.unitAcquisitionCostCents < 0) {
      errors.push(`Lote "${lot.lotNumber}" possui custo de aquisição inválido.`);
    }
  }

  for (const sn of store.inventorySerialItems ?? []) {
    if (!invProductIds.has(sn.productId)) {
      errors.push(`Número de série "${sn.serialNumber}" referencia produto inexistente.`);
    }
    if (sn.lotId && !invLotIds.has(sn.lotId)) {
      errors.push(`Número de série "${sn.serialNumber}" referencia lote inexistente.`);
    }
    if (!invLocationIds.has(sn.locationId)) {
      errors.push(`Número de série "${sn.serialNumber}" referencia local inexistente.`);
    }
  }

  for (const mov of store.inventoryMovements ?? []) {
    if (!orgIds.has(mov.organizationId)) {
      errors.push(`Movimentação de estoque ${mov.id} referencia organização inexistente.`);
    }
    if (!invProductIds.has(mov.productId)) {
      errors.push(`Movimentação de estoque ${mov.id} referencia produto inexistente.`);
    }
    if (!invLocationIds.has(mov.locationId)) {
      errors.push(`Movimentação de estoque ${mov.id} referencia local inexistente.`);
    }
    if (mov.lotId && !invLotIds.has(mov.lotId)) {
      errors.push(`Movimentação de estoque ${mov.id} referencia lote inexistente.`);
    }
    if (mov.serialItemId && !invSerialIds.has(mov.serialItemId)) {
      errors.push(`Movimentação de estoque ${mov.id} referencia número de série inexistente.`);
    }
    if (mov.patientId && !patientIds.has(mov.patientId)) {
      errors.push(`Movimentação de estoque ${mov.id} referencia paciente inexistente.`);
    }
    if (mov.surgicalCaseId && !surgicalCaseIds.has(mov.surgicalCaseId)) {
      errors.push(`Movimentação de estoque ${mov.id} referencia caso cirúrgico inexistente.`);
    }
    if (mov.purchaseOrderId && !poIds.has(mov.purchaseOrderId)) {
      errors.push(`Movimentação de estoque ${mov.id} referencia pedido de compra inexistente.`);
    }
    if (mov.purchaseReceiptId && !poReceiptIds.has(mov.purchaseReceiptId)) {
      errors.push(`Movimentação de estoque ${mov.id} referencia recebimento inexistente.`);
    }
    if (!Number.isFinite(mov.quantity) || mov.quantity <= 0) {
      errors.push(`Movimentação de estoque ${mov.id} possui quantidade inválida.`);
    }
    if (
      !isSafeMoneyCents(mov.unitCostCentsSnapshot) ||
      mov.unitCostCentsSnapshot < 0 ||
      !isSafeMoneyCents(mov.totalCostCentsSnapshot) ||
      mov.totalCostCentsSnapshot < 0
    ) {
      errors.push(`Movimentação de estoque ${mov.id} possui custo associado inválido.`);
    }
    if (!isValidCivilDate(mov.movementDate)) {
      errors.push(`Movimentação de estoque ${mov.id} possui data inválida (${mov.movementDate}).`);
    }
  }

  for (const res of store.inventoryReservations ?? []) {
    if (!invProductIds.has(res.productId)) {
      errors.push(`Reserva ${res.id} referencia produto inexistente.`);
    }
    if (!invLocationIds.has(res.locationId)) {
      errors.push(`Reserva ${res.id} referencia local inexistente.`);
    }
    if (res.surgicalCaseId && !surgicalCaseIds.has(res.surgicalCaseId)) {
      errors.push(`Reserva ${res.id} referencia caso cirúrgico inexistente.`);
    }
    if (!Number.isFinite(res.quantity) || res.quantity <= 0) {
      errors.push(`Reserva ${res.id} possui quantidade inválida.`);
    }
  }

  for (const po of store.purchaseOrders ?? []) {
    if (!supplierIds.has(po.supplierId)) {
      errors.push(`Pedido de compra ${po.code} referencia fornecedor inexistente.`);
    }
    if (!invLocationIds.has(po.destinationLocationId)) {
      errors.push(`Pedido de compra ${po.code} referencia local de destino inexistente.`);
    }
    if (!isSafeMoneyCents(po.totalOrderCents) || po.totalOrderCents < 0) {
      errors.push(`Pedido de compra ${po.code} possui valor total inválido.`);
    }
    for (const pid of po.linkedPayableIds ?? []) {
      if (!payableIds.has(pid)) {
        errors.push(`Pedido de compra ${po.code} referencia conta a pagar inexistente (${pid}).`);
      }
    }
  }

  for (const rec of store.purchaseReceipts ?? []) {
    if (!poIds.has(rec.purchaseOrderId)) {
      errors.push(`Recebimento ${rec.code} referencia pedido de compra inexistente.`);
    }
    if (!invLocationIds.has(rec.destinationLocationId)) {
      errors.push(`Recebimento ${rec.code} referencia local de destino inexistente.`);
    }
    if (!isValidCivilDate(rec.receivedDate)) {
      errors.push(`Recebimento ${rec.code} possui data inválida.`);
    }
  }

  // Pacote 013 — CRM, Captação de Pacientes e Gestão Comercial referential integrity
  const crmChannelIds = collectIds(store.crmAcquisitionChannels, 'Canais de aquisição CRM', errors);
  const crmLeadIds = collectIds(store.crmLeads, 'Leads CRM', errors);
  const crmStageIds = collectIds(store.crmPipelineStages, 'Etapas do funil CRM', errors);
  const crmOppIds = collectIds(store.crmOpportunities, 'Oportunidades CRM', errors);
  collectIds(store.crmContactLogs, 'Contatos CRM', errors);
  collectIds(store.crmTasks, 'Tarefas comerciais CRM', errors);
  collectIds(store.crmMessageTemplates, 'Modelos de mensagens CRM', errors);
  const crmCampaignIds = collectIds(store.crmCampaigns, 'Campanhas CRM', errors);
  collectIds(store.crmCampaignInvestments, 'Investimentos de campanha CRM', errors);
  collectIds(store.crmPatientContactPreferences, 'Preferências de contato CRM', errors);

  for (const lead of store.crmLeads ?? []) {
    if (!orgIds.has(lead.organizationId)) {
      errors.push(`Lead ${lead.internalCode} referencia organização inexistente.`);
    }
    if (lead.acquisitionChannelId && !crmChannelIds.has(lead.acquisitionChannelId)) {
      errors.push(`Lead ${lead.internalCode} referencia canal de aquisição inexistente.`);
    }
    if (lead.campaignId && !crmCampaignIds.has(lead.campaignId)) {
      errors.push(`Lead ${lead.internalCode} referencia campanha inexistente.`);
    }
    if (lead.linkedPatientId && !patientIds.has(lead.linkedPatientId)) {
      errors.push(`Lead ${lead.internalCode} referencia paciente inexistente.`);
    }
    if (lead.interestProfessionalId && !profIds.has(lead.interestProfessionalId)) {
      errors.push(`Lead ${lead.internalCode} referencia profissional inexistente.`);
    }
    if (!isValidCivilDate(lead.firstContactDate)) {
      errors.push(`Lead ${lead.internalCode} possui data de primeiro contato inválida.`);
    }
  }

  for (const opp of store.crmOpportunities ?? []) {
    if (!orgIds.has(opp.organizationId)) {
      errors.push(`Oportunidade ${opp.code} referencia organização inexistente.`);
    }
    if (!crmStageIds.has(opp.stageId)) {
      errors.push(`Oportunidade ${opp.code} referencia etapa do funil inexistente.`);
    }
    if (opp.leadId && !crmLeadIds.has(opp.leadId)) {
      errors.push(`Oportunidade ${opp.code} referencia lead inexistente.`);
    }
    if (opp.patientId && !patientIds.has(opp.patientId)) {
      errors.push(`Oportunidade ${opp.code} referencia paciente inexistente.`);
    }
    if (opp.professionalId && !profIds.has(opp.professionalId)) {
      errors.push(`Oportunidade ${opp.code} referencia profissional inexistente.`);
    }
    if (opp.linkedBudgetId) {
      if (!budgetIds.has(opp.linkedBudgetId)) {
        errors.push(`Oportunidade ${opp.code} referencia orçamento inexistente.`);
      } else if (opp.patientId) {
        const linkedBudget = budgetById.get(opp.linkedBudgetId);
        if (linkedBudget && linkedBudget.patientId !== opp.patientId) {
          errors.push(`Oportunidade ${opp.code} referencia orçamento pertencente a outro paciente.`);
        }
      }
    }
    if (opp.linkedAppointmentId && !apptIds.has(opp.linkedAppointmentId)) {
      errors.push(`Oportunidade ${opp.code} referencia agendamento inexistente.`);
    }
    if (opp.linkedTreatmentPlanId && !planIds.has(opp.linkedTreatmentPlanId)) {
      errors.push(`Oportunidade ${opp.code} referencia plano de tratamento inexistente.`);
    }
    if (opp.campaignId && !crmCampaignIds.has(opp.campaignId)) {
      errors.push(`Oportunidade ${opp.code} referencia campanha inexistente.`);
    }
    if (
      opp.estimatedValueCents !== undefined &&
      (!isSafeMoneyCents(opp.estimatedValueCents) || opp.estimatedValueCents < 0)
    ) {
      errors.push(`Oportunidade ${opp.code} possui valor estimado inválido.`);
    }
  }

  for (const camp of store.crmCampaigns ?? []) {
    if (!orgIds.has(camp.organizationId)) {
      errors.push(`Campanha ${camp.code} referencia organização inexistente.`);
    }
    if (!crmChannelIds.has(camp.channelId)) {
      errors.push(`Campanha ${camp.code} referencia canal inexistente.`);
    }
    if (!isSafeMoneyCents(camp.plannedBudgetCents) || camp.plannedBudgetCents < 0) {
      errors.push(`Campanha ${camp.code} possui orçamento previsto inválido.`);
    }
    if (!isValidCivilDate(camp.startDate)) {
      errors.push(`Campanha ${camp.code} possui data inicial inválida.`);
    }
  }

  for (const inv of store.crmCampaignInvestments ?? []) {
    if (!crmCampaignIds.has(inv.campaignId)) {
      errors.push(`Investimento CRM ${inv.id} referencia campanha inexistente.`);
    }
    if (inv.linkedPayableTitleId && !payableIds.has(inv.linkedPayableTitleId)) {
      errors.push(`Investimento CRM ${inv.id} referencia conta a pagar inexistente.`);
    }
    if (!isSafeMoneyCents(inv.amountCents) || inv.amountCents <= 0) {
      errors.push(`Investimento CRM ${inv.id} possui valor inválido.`);
    }
    if (!isValidCivilDate(inv.occurredDate)) {
      errors.push(`Investimento CRM ${inv.id} possui data inválida.`);
    }
  }

  for (const log of store.crmContactLogs ?? []) {
    if (log.leadId && !crmLeadIds.has(log.leadId)) {
      errors.push(`Contato CRM ${log.id} referencia lead inexistente.`);
    }
    if (log.patientId && !patientIds.has(log.patientId)) {
      errors.push(`Contato CRM ${log.id} referencia paciente inexistente.`);
    }
    if (log.opportunityId && !crmOppIds.has(log.opportunityId)) {
      errors.push(`Contato CRM ${log.id} referencia oportunidade inexistente.`);
    }
  }

  for (const task of store.crmTasks ?? []) {
    if (task.leadId && !crmLeadIds.has(task.leadId)) {
      errors.push(`Tarefa CRM ${task.id} referencia lead inexistente.`);
    }
    if (task.patientId && !patientIds.has(task.patientId)) {
      errors.push(`Tarefa CRM ${task.id} referencia paciente inexistente.`);
    }
    if (task.opportunityId && !crmOppIds.has(task.opportunityId)) {
      errors.push(`Tarefa CRM ${task.id} referencia oportunidade inexistente.`);
    }
    if (task.budgetId && !budgetIds.has(task.budgetId)) {
      errors.push(`Tarefa CRM ${task.id} referencia orçamento inexistente.`);
    }
    if (!isValidCivilDate(task.dueDate)) {
      errors.push(`Tarefa CRM ${task.id} possui prazo inválido.`);
    }
  }

  for (const pref of store.crmPatientContactPreferences ?? []) {
    if (!patientIds.has(pref.patientId)) {
      errors.push(`Preferência de contato CRM ${pref.id} referencia paciente inexistente.`);
    }
  }

  // Pacote 014 — Inteligência Gerencial (Metas e Alertas) referential integrity
  collectIds(store.managerialGoals, 'Metas gerenciais', errors);
  for (const goal of store.managerialGoals ?? []) {
    if (!orgIds.has(goal.organizationId)) {
      errors.push(`Meta gerencial "${goal.title}" referencia organização inexistente.`);
    }
    if (!clinicIds.has(goal.clinicId)) {
      errors.push(`Meta gerencial "${goal.title}" referencia clínica inexistente.`);
    }
    if (goal.professionalId && !profIds.has(goal.professionalId)) {
      errors.push(`Meta gerencial "${goal.title}" referencia profissional inexistente.`);
    }
    if (goal.careStructureProfileId && !careProfileIds.has(goal.careStructureProfileId)) {
      errors.push(`Meta gerencial "${goal.title}" referencia estrutura de atendimento inexistente.`);
    }
    if (!isValidCivilDate(goal.periodStart) || !isValidCivilDate(goal.periodEnd)) {
      errors.push(`Meta gerencial "${goal.title}" possui período civil inválido.`);
    } else if (goal.periodStart > goal.periodEnd) {
      errors.push(`Meta gerencial "${goal.title}" possui data inicial posterior à data final.`);
    }
    if (!Number.isFinite(goal.targetValue)) {
      errors.push(`Meta gerencial "${goal.title}" possui valor-alvo numérico inválido.`);
    }
  }
  const seenAlertKeys = new Set<string>();
  for (const st of store.alertStates ?? []) {
    if (!st || typeof st.alertKey !== 'string' || !st.alertKey.trim()) {
      errors.push('Estado de alerta administrativo possui chave (alertKey) inválida.');
      continue;
    }
    if (seenAlertKeys.has(st.alertKey)) {
      errors.push(`Estado de alerta administrativo duplicado (${st.alertKey}).`);
    }
    seenAlertKeys.add(st.alertKey);
  }

  // Pacote 019 — Parte 1/2: Central de Documentos (modelos, documentos estendidos e revogações)
  const docTemplateIds = collectIds(store.documentTemplates, 'Modelos de documentos', errors);
  const clinicalDocIds = new Set((store.clinicalDocuments ?? []).map((d) => d.id));

  for (const tpl of store.documentTemplates ?? []) {
    if (!orgIds.has(tpl.organizationId)) {
      errors.push(`Modelo de documento "${tpl.name}" referencia organização inexistente.`);
    }
    if (!clinicIds.has(tpl.clinicId)) {
      errors.push(`Modelo de documento "${tpl.name}" referencia clínica inexistente.`);
    }
    if (tpl.professionalId && !profIds.has(tpl.professionalId)) {
      errors.push(`Modelo de documento "${tpl.name}" referencia profissional inexistente.`);
    }
    if (!Number.isInteger(tpl.versionNumber) || tpl.versionNumber < 1) {
      errors.push(`Modelo de documento "${tpl.name}" possui número de versão inválido.`);
    }
  }

  const clinicalNoteIds = new Set((store.clinicalNotes ?? []).map((n) => n.id));
  const serviceLocationIds = new Set((store.serviceLocations ?? []).map((l) => l.id));

  for (const doc of store.clinicalDocuments ?? []) {
    if (doc.templateId && !docTemplateIds.has(doc.templateId)) {
      errors.push(`Documento "${doc.title}" referencia modelo inexistente (${doc.templateId}).`);
    }
    if (doc.clinicalNoteId && !clinicalNoteIds.has(doc.clinicalNoteId)) {
      errors.push(`Documento "${doc.title}" referencia registro clínico (evolução) inexistente.`);
    }
    if (doc.serviceLocationId && !serviceLocationIds.has(doc.serviceLocationId)) {
      errors.push(`Documento "${doc.title}" referencia local de atendimento inexistente.`);
    }
    if (doc.treatmentPlanId && !planIds.has(doc.treatmentPlanId)) {
      errors.push(`Documento "${doc.title}" referencia plano de tratamento inexistente.`);
    }
    if (doc.budgetId && !budgetIds.has(doc.budgetId)) {
      errors.push(`Documento "${doc.title}" referencia orçamento inexistente.`);
    }
    if (doc.surgicalCaseId && !surgicalCaseIds.has(doc.surgicalCaseId)) {
      errors.push(`Documento "${doc.title}" referencia caso cirúrgico inexistente.`);
    }
    if (doc.amendedDocumentId && !clinicalDocIds.has(doc.amendedDocumentId)) {
      errors.push(`Aditivo "${doc.title}" referencia documento original inexistente.`);
    }
  }

  collectIds(store.documentRevocations, 'Revogações de autorizações', errors);
  for (const rev of store.documentRevocations ?? []) {
    if (!orgIds.has(rev.organizationId)) {
      errors.push(`Revogação ${rev.id} referencia organização inexistente.`);
    }
    if (!clinicIds.has(rev.clinicId)) {
      errors.push(`Revogação ${rev.id} referencia clínica inexistente.`);
    }
    if (!clinicalDocIds.has(rev.documentId)) {
      errors.push(`Revogação ${rev.id} referencia documento inexistente.`);
    }
    if (!patientIds.has(rev.patientId)) {
      errors.push(`Revogação ${rev.id} referencia paciente inexistente.`);
    }
  }

  // Pacote 019 — Parte 2/2: Anexos estendidos, Assinaturas demonstrativas, Compartilhamento e Auditoria
  const attachmentIds = new Set((store.clinicalAttachments ?? []).map((a) => a.id));
  for (const att of store.clinicalAttachments ?? []) {
    if (att.sourceAttachmentId && !attachmentIds.has(att.sourceAttachmentId)) {
      errors.push(`Anexo derivado "${att.title}" referencia anexo original inexistente.`);
    }
    if (att.treatmentPlanId && !planIds.has(att.treatmentPlanId)) {
      errors.push(`Anexo "${att.title}" referencia plano de tratamento inexistente.`);
    }
    if (att.surgicalCaseId && !surgicalCaseIds.has(att.surgicalCaseId)) {
      errors.push(`Anexo "${att.title}" referencia caso cirúrgico inexistente.`);
    }
    if (att.documentId && !clinicalDocIds.has(att.documentId)) {
      errors.push(`Anexo "${att.title}" referencia documento inexistente.`);
    }
  }

  collectIds(store.signatureRequests, 'Solicitações de assinatura', errors);
  for (const req of store.signatureRequests ?? []) {
    if (!orgIds.has(req.organizationId)) {
      errors.push(`Solicitação de assinatura ${req.id} referencia organização inexistente.`);
    }
    if (!clinicIds.has(req.clinicId)) {
      errors.push(`Solicitação de assinatura ${req.id} referencia clínica inexistente.`);
    }
    if (!clinicalDocIds.has(req.documentId)) {
      errors.push(`Solicitação de assinatura ${req.id} referencia documento inexistente.`);
    }
    if (!patientIds.has(req.patientId)) {
      errors.push(`Solicitação de assinatura ${req.id} referencia paciente inexistente.`);
    }
    if (!Number.isInteger(req.documentVersionNumber) || req.documentVersionNumber < 1) {
      errors.push(`Solicitação de assinatura ${req.id} possui número de versão inválido.`);
    }
  }

  collectIds(store.documentShareRecords, 'Registros de compartilhamento documental', errors);
  for (const share of store.documentShareRecords ?? []) {
    if (!orgIds.has(share.organizationId)) {
      errors.push(`Compartilhamento ${share.id} referencia organização inexistente.`);
    }
    if (!clinicIds.has(share.clinicId)) {
      errors.push(`Compartilhamento ${share.id} referencia clínica inexistente.`);
    }
    if (!patientIds.has(share.patientId)) {
      errors.push(`Compartilhamento ${share.id} referencia paciente inexistente.`);
    }
    if (!share.documentId && !share.attachmentId) {
      errors.push(`Compartilhamento ${share.id} deve referenciar um documento ou anexo específico.`);
    }
    if (share.documentId && !clinicalDocIds.has(share.documentId)) {
      errors.push(`Compartilhamento ${share.id} referencia documento inexistente.`);
    }
    if (share.attachmentId && !attachmentIds.has(share.attachmentId)) {
      errors.push(`Compartilhamento ${share.id} referencia anexo inexistente.`);
    }
    if (share.hasPublicPermanentUrl !== false) {
      errors.push(`Compartilhamento ${share.id} viola política de proibição de URL pública permanente.`);
    }
  }

  collectIds(store.documentAuditEvents, 'Eventos de auditoria documental', errors);
  for (const ev of store.documentAuditEvents ?? []) {
    if (!orgIds.has(ev.organizationId)) {
      errors.push(`Evento de auditoria documental ${ev.id} referencia organização inexistente.`);
    }
    if (!clinicIds.has(ev.clinicId)) {
      errors.push(`Evento de auditoria documental ${ev.id} referencia clínica inexistente.`);
    }
  }

  // I009 + Organização/Locais + Convênios (I011) — Integridade de identificadores, vínculos e cross-tenant (I016)
  const serviceLocationIdsCollected = collectIds(store.serviceLocations, 'Locais de atendimento', errors);
  const serviceLocationById = new Map((store.serviceLocations ?? []).map((l) => [l.id, l]));
  const careRoomIds = collectIds(store.careRooms, 'Salas de atendimento', errors);
  const sharedResourceIds = collectIds(store.sharedResources, 'Recursos compartilhados', errors);
  collectIds(store.resourceReservations, 'Reservas de recursos', errors);
  collectIds(store.organizationTeams, 'Equipes organizacionais', errors);
  collectIds(store.internalTasks, 'Tarefas internas', errors);
  collectIds(store.feeCalculationRecords, 'Cálculos de repasse/honorários', errors);
  collectIds(store.userWorkspacePreferences, 'Preferências de workspace', errors);

  for (const loc of store.serviceLocations ?? []) {
    if (!orgIds.has(loc.organizationId)) {
      errors.push(`Local de atendimento "${loc.name}" referencia organização inexistente.`);
    }
  }
  for (const room of store.careRooms ?? []) {
    if (!orgIds.has(room.organizationId)) {
      errors.push(`Sala "${room.name}" referencia organização inexistente.`);
    }
    const parentLoc = serviceLocationById.get(room.serviceLocationId);
    if (!parentLoc || parentLoc.organizationId !== room.organizationId) {
      errors.push(`Sala "${room.name}" referencia local de atendimento inexistente ou de outra organização.`);
    }
  }
  for (const res of store.resourceReservations ?? []) {
    if (!orgIds.has(res.organizationId)) {
      errors.push(`Reserva de recurso ${res.id} referencia organização inexistente.`);
    }
    if (res.roomId && !careRoomIds.has(res.roomId)) {
      errors.push(`Reserva de recurso ${res.id} referencia sala inexistente.`);
    }
    if (res.resourceId && !sharedResourceIds.has(res.resourceId)) {
      errors.push(`Reserva de recurso ${res.id} referencia recurso compartilhado inexistente.`);
    }
  }

  // I009 — Execuções de procedimentos e retiradas externas de materiais
  const procedureExecutionIds = collectIds(
    store.procedureExecutions,
    'Execuções de procedimentos',
    errors
  );
  const procedureExecutionById = new Map((store.procedureExecutions ?? []).map((e) => [e.id, e]));
  for (const exec of store.procedureExecutions ?? []) {
    if (!orgIds.has(exec.organizationId)) {
      errors.push(`Execução clínica ${exec.id} referencia organização inexistente.`);
    }
    const linkedPatient = patientById.get(exec.patientId);
    if (!linkedPatient) {
      errors.push(`Execução clínica ${exec.id} referencia paciente inexistente.`);
    } else if (linkedPatient.organizationId !== exec.organizationId) {
      errors.push(
        `Execução clínica ${exec.id} vincula paciente de outra organização (violação cross-tenant).`
      );
    }
    const linkedProf = profById.get(exec.professionalId);
    if (!linkedProf) {
      errors.push(`Execução clínica ${exec.id} referencia profissional inexistente.`);
    } else if (linkedProf.organizationId !== exec.organizationId) {
      errors.push(
        `Execução clínica ${exec.id} vincula profissional de outra organização (violação cross-tenant).`
      );
    }
    if (exec.appointmentId) {
      const linkedAppt = apptById.get(exec.appointmentId);
      if (!linkedAppt || linkedAppt.patientId !== exec.patientId || linkedAppt.organizationId !== exec.organizationId) {
        errors.push(`Execução clínica ${exec.id} referencia agendamento inexistente ou incompatível.`);
      }
    }
    if (exec.treatmentPlanId && !planIds.has(exec.treatmentPlanId)) {
      errors.push(`Execução clínica ${exec.id} referencia plano de tratamento inexistente.`);
    }
    if (exec.serviceLocationId && !serviceLocationIdsCollected.has(exec.serviceLocationId)) {
      errors.push(`Execução clínica ${exec.id} referencia local de atendimento inexistente.`);
    }
    if (!isValidCivilDate(exec.executedAt)) {
      errors.push(`Execução clínica ${exec.id} possui data civil inválida (${exec.executedAt}).`);
    }
  }

  collectIds(store.externalMaterialWithdrawals, 'Retiradas externas de materiais', errors);
  for (const wd of store.externalMaterialWithdrawals ?? []) {
    if (!orgIds.has(wd.organizationId)) {
      errors.push(`Retirada externa ${wd.id} referencia organização inexistente.`);
    }
    if (!invLocationIds.has(wd.sourceLocationId)) {
      errors.push(`Retirada externa ${wd.id} referencia local de estoque de origem inexistente.`);
    }
    if (!invLocationIds.has(wd.externalLocationId)) {
      errors.push(`Retirada externa ${wd.id} referencia local de destino externo inexistente.`);
    }
    const linkedProf = profById.get(wd.professionalId);
    if (!linkedProf) {
      errors.push(`Retirada externa ${wd.id} referencia profissional inexistente.`);
    } else if (linkedProf.organizationId !== wd.organizationId) {
      errors.push(
        `Retirada externa ${wd.id} vincula profissional de outra organização (violação cross-tenant).`
      );
    }
    if (!isValidCivilDate(wd.withdrawalDate)) {
      errors.push(`Retirada externa ${wd.id} possui data de retirada inválida (${wd.withdrawalDate}).`);
    }
    for (const item of wd.items ?? []) {
      if (!invProductIds.has(item.productId)) {
        errors.push(`Item da retirada externa ${wd.id} referencia produto inexistente.`);
      }
      if (!Number.isFinite(item.withdrawnQty) || item.withdrawnQty <= 0) {
        errors.push(`Item da retirada externa ${wd.id} possui quantidade retirada inválida.`);
      }
      if (
        !Number.isFinite(item.consumedQty) ||
        item.consumedQty < 0 ||
        !Number.isFinite(item.returnedQty) ||
        item.returnedQty < 0 ||
        item.consumedQty + item.returnedQty > item.withdrawnQty + 1e-6
      ) {
        errors.push(
          `Item da retirada externa ${wd.id} possui saldo consumido + devolvido superior à quantidade retirada.`
        );
      }
    }
  }

  // I011 — Convênios, Guias, Glosas e Conciliação
  const operatorIds = collectIds(store.insuranceOperators, 'Operadoras de convênio', errors);
  const insurancePlanIds = collectIds(store.insurancePlans, 'Planos de convênio', errors);
  collectIds(store.insuranceProviderContracts, 'Contratos com operadoras', errors);
  const patientInsuranceIds = collectIds(store.patientInsurances, 'Carteirinhas de convênio', errors);
  collectIds(store.eligibilityVerifications, 'Verificações de elegibilidade', errors);
  collectIds(store.authorizationRequests, 'Solicitações de autorização', errors);
  const insuranceGuideIds = collectIds(store.insuranceGuides, 'Guias de convênio', errors);
  const billingBatchIds = collectIds(store.billingBatches, 'Lotes de faturamento', errors);
  const glosaIds = collectIds(store.glosaRecords, 'Registros de glosa', errors);
  collectIds(store.glosaAppeals, 'Recursos de glosa', errors);
  collectIds(store.insuranceReconciliations, 'Conciliações de convênio', errors);

  for (const plan of store.insurancePlans ?? []) {
    if (!orgIds.has(plan.organizationId)) {
      errors.push(`Plano de convênio "${plan.name}" referencia organização inexistente.`);
    }
    if (!operatorIds.has(plan.operatorId)) {
      errors.push(`Plano de convênio "${plan.name}" referencia operadora inexistente.`);
    }
  }
  for (const pi of store.patientInsurances ?? []) {
    const linkedPatient = patientById.get(pi.patientId);
    if (!linkedPatient) {
      errors.push(`Vínculo de convênio ${pi.id} referencia paciente inexistente.`);
    } else if (linkedPatient.organizationId !== pi.organizationId) {
      errors.push(`Vínculo de convênio ${pi.id} vincula paciente de outra organização (violação cross-tenant).`);
    }
    if (!operatorIds.has(pi.operatorId)) {
      errors.push(`Vínculo de convênio ${pi.id} referencia operadora inexistente.`);
    }
    if (!insurancePlanIds.has(pi.planId)) {
      errors.push(`Vínculo de convênio ${pi.id} referencia plano inexistente.`);
    }
  }
  for (const guide of store.insuranceGuides ?? []) {
    if (!orgIds.has(guide.organizationId)) {
      errors.push(`Guia de convênio ${guide.guideNumber || guide.id} referencia organização inexistente.`);
    }
    const linkedPatient = patientById.get(guide.patientId);
    if (!linkedPatient) {
      errors.push(`Guia de convênio ${guide.guideNumber || guide.id} referencia paciente inexistente.`);
    } else if (linkedPatient.organizationId !== guide.organizationId) {
      errors.push(`Guia de convênio ${guide.guideNumber || guide.id} vincula paciente de outra organização.`);
    }
    if (!operatorIds.has(guide.operatorId)) {
      errors.push(`Guia de convênio ${guide.guideNumber || guide.id} referencia operadora inexistente.`);
    }
    if (guide.patientInsuranceId && !patientInsuranceIds.has(guide.patientInsuranceId)) {
      errors.push(`Guia de convênio ${guide.guideNumber || guide.id} referencia carteirinha inexistente.`);
    }
    if (guide.batchId && !billingBatchIds.has(guide.batchId)) {
      errors.push(`Guia de convênio ${guide.guideNumber || guide.id} referencia lote de faturamento inexistente.`);
    }
    if (guide.appointmentId) {
      const linkedAppt = apptById.get(guide.appointmentId);
      if (!linkedAppt || linkedAppt.patientId !== guide.patientId || linkedAppt.organizationId !== guide.organizationId) {
        errors.push(`Guia de convênio ${guide.guideNumber || guide.id} referencia agendamento inexistente ou de outro paciente.`);
      }
    }
    if (guide.treatmentPlanId && !planIds.has(guide.treatmentPlanId)) {
      errors.push(`Guia de convênio ${guide.guideNumber || guide.id} referencia plano de tratamento inexistente.`);
    }
    for (const item of guide.items ?? []) {
      const maybeExecId = (item as { procedureExecutionId?: string }).procedureExecutionId;
      if (maybeExecId) {
        if (!procedureExecutionIds.has(maybeExecId)) {
          errors.push(`Item da guia ${guide.guideNumber || guide.id} referencia execução clínica inexistente.`);
        } else {
          const exec = procedureExecutionById.get(maybeExecId);
          if (exec && (exec.patientId !== guide.patientId || exec.organizationId !== guide.organizationId)) {
            errors.push(`Item da guia ${guide.guideNumber || guide.id} referencia execução de outro paciente/organização.`);
          }
        }
      }
    }
  }
  for (const glosa of store.glosaRecords ?? []) {
    if (!insuranceGuideIds.has(glosa.guideId)) {
      errors.push(`Glosa ${glosa.id} referencia guia de convênio inexistente.`);
    }
  }
  for (const appeal of store.glosaAppeals ?? []) {
    if (!glosaIds.has(appeal.glosaId)) {
      errors.push(`Recurso de glosa ${appeal.id} referencia glosa inexistente.`);
    }
  }

  // I014 — Isolamento e integridade das preferências de painel por usuário e organização
  const seenPrefOrgUser = new Set<string>();
  const prefServiceLocationById = new Map((store.serviceLocations ?? []).map((l) => [l.id, l]));
  for (const pref of store.userWorkspacePreferences ?? []) {
    if (!orgIds.has(pref.organizationId)) {
      errors.push(`Preferência de usuário ${pref.id} referencia organização inexistente.`);
    }
    if (!pref.userId || typeof pref.userId !== 'string') {
      errors.push(`Preferência de usuário ${pref.id} não possui userId válido.`);
    } else {
      const key = `${pref.organizationId}::${pref.userId}`;
      if (seenPrefOrgUser.has(key)) {
        errors.push(
          `Preferências duplicadas para o usuário ${pref.userId} na organização ${pref.organizationId}.`
        );
      }
      seenPrefOrgUser.add(key);
    }
    if (pref.dashboardPreferences) {
      const dp = pref.dashboardPreferences;
      if (!Array.isArray(dp.visibleCardIds)) {
        errors.push(`Preferência de painel ${pref.id} possui visibleCardIds inválido.`);
      }
      if (dp.defaultServiceLocationId && dp.defaultServiceLocationId !== 'all') {
        const loc = prefServiceLocationById.get(dp.defaultServiceLocationId);
        if (loc && loc.organizationId !== pref.organizationId) {
          errors.push(
            `Preferência de painel ${pref.id} referencia local de atendimento de outra organização (violação cross-tenant).`
          );
        }
      }
    }
  }

  // Validate civil dates on all financial & pricing records in imported payload
  const dateIssues = findInconsistentFinancialDates(store);
  for (const issue of dateIssues) {
    errors.push(
      `${issue.entity} (${issue.summary}): data inválida no campo "${issue.field}" (${issue.value}).`
    );
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

export interface HistoricalInconsistencyReport {
  checkedAtIso: string;
  totalIssues: number;
  referentialAndStructuralErrors: string[];
  invalidDateIssues: InconsistentDateIssue[];
  /** Diagnóstico somente leitura: jamais exclui ou altera registros automaticamente. */
  readOnlyNotice: string;
}

/**
 * Scanner somente leitura de inconsistências históricas em toda a base (Incremento 014-A.2).
 * Identifica relacionamentos quebrados, datas civis inválidas e divergências sem nunca
 * excluir ou sobrescrever registros automaticamente.
 */
export function findHistoricalInconsistencies(store: StorageSchemaV1): HistoricalInconsistencyReport {
  const integrity = validateStoreReferentialIntegrity(store);
  const invalidDateIssues = findInconsistentFinancialDates(store);
  return {
    checkedAtIso: new Date().toISOString(),
    totalIssues: integrity.errors.length,
    referentialAndStructuralErrors: integrity.errors,
    invalidDateIssues,
    readOnlyNotice:
      'Relatório diagnóstico somente leitura: nenhum registro histórico foi excluído ou modificado automaticamente.',
  };
}

