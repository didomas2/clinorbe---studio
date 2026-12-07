export interface LocaleConfig {
  locale: 'pt-BR';
  currency: 'BRL';
  defaultTimezone: string;
}

export const DEFAULT_LOCALE_CONFIG: LocaleConfig = {
  locale: 'pt-BR',
  currency: 'BRL',
  defaultTimezone: 'America/Maceio',
};

export const AVAILABLE_TIMEZONES: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'America/Maceio', label: 'America/Maceio (BRT -03:00)' },
  { value: 'America/Sao_Paulo', label: 'America/Sao_Paulo (BRT -03:00)' },
  { value: 'America/Recife', label: 'America/Recife (BRT -03:00)' },
  { value: 'America/Fortaleza', label: 'America/Fortaleza (BRT -03:00)' },
  { value: 'America/Manaus', label: 'America/Manaus (AMT -04:00)' },
  { value: 'America/Rio_Branco', label: 'America/Rio_Branco (ACT -05:00)' },
];

export const APPOINTMENT_TYPE_LABELS: Record<string, string> = {
  consulta: 'Consulta',
  avaliacao: 'Avaliação',
  retorno: 'Retorno',
  procedimento: 'Procedimento',
  cirurgia: 'Cirurgia',
  pos_operatorio: 'Pós-operatório',
  teleconsulta: 'Teleconsulta',
};

export const APPOINTMENT_MODALITY_LABELS: Record<string, string> = {
  presencial: 'Presencial',
  teleconsulta: 'Teleconsulta',
};

export const APPOINTMENT_STATUS_LABELS: Record<string, string> = {
  agendado: 'Agendado',
  confirmado: 'Confirmado',
  em_atendimento: 'Em atendimento',
  concluido: 'Concluído',
  cancelado: 'Cancelado',
  nao_compareceu: 'Não compareceu',
};

export const PATIENT_SEX_LABELS: Record<string, string> = {
  feminino: 'Feminino',
  masculino: 'Masculino',
  outro: 'Outro',
  nao_informar: 'Não informar',
};

export const CLINICAL_FIELD_STATUS_LABELS: Record<string, string> = {
  unanswered: 'Não respondido',
  unknown: 'Desconhecido',
  denied: 'Nega',
  informed: 'Confirmado / Presente',
};

export const OVERBOOKING_REASON_LABELS: Record<string, string> = {
  urgencia_emergencia: 'Urgência ou emergência',
  encaixe_autorizado: 'Encaixe autorizado',
  atendimento_rapido: 'Atendimento rápido',
  outro: 'Outro motivo',
};

export const RESCHEDULE_REASON_LABELS: Record<string, string> = {
  solicitacao_paciente: 'Solicitação do paciente',
  solicitacao_profissional: 'Solicitação do profissional',
  reorganizacao_agenda: 'Reorganização da agenda',
  outro: 'Outro motivo',
  nao_informado: 'Não informado',
};

export const WEEKDAY_LABELS: Record<string, string> = {
  mon: 'Segunda-feira',
  tue: 'Terça-feira',
  wed: 'Quarta-feira',
  thu: 'Quinta-feira',
  fri: 'Sexta-feira',
  sat: 'Sábado',
  sun: 'Domingo',
};

export const WEEKDAY_SHORT_LABELS: Record<string, string> = {
  mon: 'Seg',
  tue: 'Ter',
  wed: 'Qua',
  thu: 'Qui',
  fri: 'Sex',
  sat: 'Sáb',
  sun: 'Dom',
};

export const OUT_OF_SCHEDULE_REASON_LABELS: Record<string, string> = {
  urgencia_emergencia: 'Urgência ou emergência',
  atendimento_extraordinario: 'Atendimento extraordinário',
  procedimento_programado: 'Procedimento programado',
  solicitacao_profissional: 'Solicitação do profissional',
  outro: 'Outro motivo',
};

export const SCHEDULE_BLOCK_TYPE_LABELS: Record<string, string> = {
  feriado: 'Feriado',
  ferias: 'Férias',
  folga: 'Folga',
  reuniao: 'Reunião',
  curso_congresso: 'Curso ou congresso',
  manutencao: 'Manutenção',
  almoco_intervalo: 'Almoço ou intervalo',
  ausencia_medica: 'Ausência médica',
  evento_institucional: 'Evento institucional',
  outro: 'Outro',
};

export const SCHEDULE_BLOCK_MODALITY_LABELS: Record<string, string> = {
  restritivo: 'Restritivo (bloqueia novos agendamentos)',
  flexivel: 'Flexível (permite exceção justificada)',
};

export const WAITLIST_STATUS_LABELS: Record<string, string> = {
  aguardando: 'Aguardando',
  contatado: 'Contatado',
  agendado: 'Agendado',
  cancelado: 'Cancelado',
};

export const WAITLIST_PRIORITY_LABELS: Record<string, string> = {
  baixa: 'Baixa (administrativa)',
  media: 'Média (administrativa)',
  alta: 'Alta (administrativa)',
};

export const WAITLIST_SHIFT_LABELS: Record<string, string> = {
  manha: 'Manhã',
  tarde: 'Tarde',
  qualquer: 'Qualquer horário',
};

export const PROCEDURE_CLASSIFICATION_LABELS: Record<string, string> = {
  consulta: 'Consulta',
  procedimento: 'Procedimento',
  cirurgia: 'Cirurgia',
};

export const CONTACT_PREFERENCE_LABELS: Record<string, string> = {
  whatsapp: 'WhatsApp (informativo)',
  ligacao: 'Ligação telefônica',
  sms: 'SMS',
  email: 'E-mail',
  nao_informado: 'Não informado',
};

export const TREATMENT_PLAN_STATUS_LABELS: Record<string, string> = {
  rascunho: 'Rascunho',
  proposto: 'Proposto',
  aceito: 'Aceito (registro administrativo demo)',
  em_andamento: 'Em andamento',
  suspenso: 'Suspenso',
  concluido: 'Concluído',
  cancelado: 'Cancelado',
};

export const TREATMENT_STAGE_STATUS_LABELS: Record<string, string> = {
  planejada: 'Planejada',
  agendada: 'Agendada',
  em_andamento: 'Em andamento',
  realizada: 'Realizada',
  suspensa: 'Suspensa',
  cancelada: 'Cancelada',
};

export const CLINICAL_TEMPLATE_FIELD_TYPE_LABELS: Record<string, string> = {
  short_text: 'Texto curto',
  long_text: 'Texto longo',
  number: 'Número',
  date: 'Data',
  single_select: 'Seleção única',
  multi_select: 'Seleção múltipla',
  yes_no: 'Sim ou não',
  yes_no_unknown: 'Sim, não ou desconhecido',
  observations: 'Observações',
};

export const CLINICAL_TEMPLATE_CATEGORY_LABELS: Record<string, string> = {
  geral: 'Geral',
  odontologia: 'Odontologia',
  bucomaxilofacial: 'Cirurgia Bucomaxilofacial',
  implantodontia: 'Implantodontia',
  dtm: 'DTM / Dor Orofacial',
  medica: 'Clínica Médica',
  pediatria: 'Pediatria',
  personalizado: 'Personalizado',
};

export const CLINICAL_ALERT_STATUS_LABELS: Record<string, string> = {
  present: 'Condição presente',
  denied: 'Condição negada',
  unknown: 'Informação desconhecida',
  unfilled: 'Informação ainda não preenchida',
};

export const CLINICAL_ALERT_CATEGORY_LABELS: Record<string, string> = {
  allergies: 'Alergias',
  medications: 'Medicamentos em uso',
  systemic_conditions: 'Condições sistêmicas relevantes',
  anticoagulants: 'Uso de anticoagulantes',
  special_needs: 'Necessidades especiais',
  other: 'Outras observações importantes',
};

export const CLINICAL_DOCUMENT_TYPE_LABELS: Record<string, string> = {
  atestado_demo: 'Atestado (registro demonstrativo)',
  declaracao_demo: 'Declaração de comparecimento (demo)',
  relatorio_demo: 'Relatório clínico (demo)',
  termo_demo: 'Registro de termo informativo (demo)',
  outro: 'Outro documento demonstrativo',
};

export const CLINICAL_ATTACHMENT_CATEGORY_LABELS: Record<string, string> = {
  imagem: 'Imagem clínica / radiografia',
  exame_laboratorial: 'Exame laboratorial',
  laudo: 'Laudo complementar',
  encaminhamento: 'Encaminhamento',
  outro: 'Outro anexo',
};

export const ODONTOGRAM_DENTITION_LABELS: Record<string, string> = {
  permanent: 'Dentição Permanente (FDI 11–48)',
  deciduous: 'Dentição Decídua (FDI 51–85)',
  mixed: 'Dentição Mista (Permanente + Decídua)',
};

export const TOOTH_SURFACE_LABELS: Record<string, string> = {
  M: 'Mesial (M)',
  D: 'Distal (D)',
  V: 'Vestibular (V)',
  L: 'Lingual / Palatina (L/P)',
  O: 'Oclusal / Incisal (O/I)',
  whole: 'Todo o elemento',
};

export const TOOTH_SURFACE_SHORT_LABELS: Record<string, string> = {
  M: 'M',
  D: 'D',
  V: 'V',
  L: 'L/P',
  O: 'O/I',
  whole: 'Total',
};

export const ODONTOGRAM_CATEGORY_LABELS: Record<string, string> = {
  condicao: 'Condição / Achado Clínico',
  procedimento_planejado: 'Procedimento Planejado',
  procedimento_realizado: 'Procedimento Realizado',
};

export const ODONTOGRAM_ENTRY_KIND_LABELS: Record<string, string> = {
  sem_alteracao: 'Sem alteração clínica',
  carie: 'Cárie / Lesão cariosa',
  restauracao: 'Restauração',
  fratura: 'Fratura dentária',
  ausencia: 'Ausência dentária',
  implante: 'Implante',
  coroa: 'Coroa protética',
  protese: 'Prótese',
  tratamento_endodontico: 'Tratamento endodôntico',
  lesao: 'Lesão / Alteração periapical',
  mobilidade: 'Mobilidade dentária',
  procedimento_planejado: 'Procedimento planejado',
  procedimento_realizado: 'Procedimento realizado',
  outra_condicao: 'Outra condição registrada',
};

export interface OdontogramKindVisualMeta {
  code: string;
  label: string;
  fillHex: string;
  badgeClass: string;
}

export const ODONTOGRAM_ENTRY_KIND_META: Record<string, OdontogramKindVisualMeta> = {
  sem_alteracao: {
    code: 'OK',
    label: 'Sem alteração',
    fillHex: '#E2E8F0',
    badgeClass: 'bg-slate-100 text-[#172B3A] border-slate-300',
  },
  carie: {
    code: 'CAR',
    label: 'Cárie',
    fillHex: '#DC2626',
    badgeClass: 'bg-red-50 text-red-800 border-red-200',
  },
  restauracao: {
    code: 'REST',
    label: 'Restauração',
    fillHex: '#2563EB',
    badgeClass: 'bg-blue-50 text-blue-800 border-blue-200',
  },
  fratura: {
    code: 'FRAT',
    label: 'Fratura',
    fillHex: '#D97706',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  ausencia: {
    code: 'AUS',
    label: 'Ausência',
    fillHex: '#64748B',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-300',
  },
  implante: {
    code: 'IMP',
    label: 'Implante',
    fillHex: '#0D9488',
    badgeClass: 'bg-teal-50 text-teal-800 border-teal-200',
  },
  coroa: {
    code: 'COR',
    label: 'Coroa',
    fillHex: '#4F46E5',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  },
  protese: {
    code: 'PROT',
    label: 'Prótese',
    fillHex: '#7C3AED',
    badgeClass: 'bg-violet-50 text-violet-800 border-violet-200',
  },
  tratamento_endodontico: {
    code: 'ENDO',
    label: 'Endodontia',
    fillHex: '#C026D3',
    badgeClass: 'bg-fuchsia-50 text-fuchsia-800 border-fuchsia-200',
  },
  lesao: {
    code: 'LES',
    label: 'Lesão',
    fillHex: '#B91C1C',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
  },
  mobilidade: {
    code: 'MOB',
    label: 'Mobilidade',
    fillHex: '#EA580C',
    badgeClass: 'bg-orange-50 text-orange-800 border-orange-200',
  },
  procedimento_planejado: {
    code: 'PLAN',
    label: 'Planejado',
    fillHex: '#24677D',
    badgeClass: 'bg-sky-50 text-[#24677D] border-sky-200',
  },
  procedimento_realizado: {
    code: 'REAL',
    label: 'Realizado',
    fillHex: '#15803D',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  outra_condicao: {
    code: 'OUT',
    label: 'Outra condição',
    fillHex: '#475569',
    badgeClass: 'bg-slate-100 text-slate-800 border-slate-300',
  },
};

export const CLINICAL_NOTE_FORMAT_LABELS: Record<string, string> = {
  livre: 'Evolução livre',
  soap: 'Modelo SOAP (Subjetivo, Objetivo, Avaliação e Plano)',
};

export const FINANCIAL_ACCOUNT_TYPE_LABELS: Record<string, string> = {
  caixa_fisico: 'Caixa físico',
  conta_bancaria: 'Conta bancária',
  conta_digital: 'Conta digital',
  cartao_recebimento: 'Conta recebimento cartão',
  outro: 'Outra conta',
};

export const FINANCIAL_CATEGORY_KIND_LABELS: Record<string, string> = {
  income: 'Receita',
  expense: 'Despesa',
};

export const EXPENSE_BEHAVIOR_LABELS: Record<string, string> = {
  fixed: 'Custo fixo',
  variable: 'Custo variável',
  unclassified: 'Não classificado',
};

export const PAYMENT_METHOD_KIND_LABELS: Record<string, string> = {
  dinheiro: 'Dinheiro',
  pix: 'PIX',
  debito: 'Cartão de débito',
  credito_avista: 'Cartão de crédito à vista',
  credito_parcelado: 'Cartão de crédito parcelado',
  transferencia: 'Transferência bancária',
  boleto: 'Boleto',
  convenio_futuro: 'Convênio (futuro)',
  outro: 'Outro meio',
};

export const RECEIVABLE_STATUS_LABELS: Record<string, string> = {
  aberto: 'Em aberto',
  parcial: 'Parcialmente recebido',
  recebida: 'Recebida',
  vencida: 'Vencida',
  cancelada: 'Cancelada',
};

export const RECEIVABLE_ORIGIN_LABELS: Record<string, string> = {
  manual: 'Lançamento manual',
  atendimento: 'Atendimento',
  procedimento: 'Procedimento',
  plano_tratamento: 'Plano de tratamento',
  orcamento: 'Orçamento convertido',
};

export const CARD_SETTLEMENT_STATUS_LABELS: Record<string, string> = {
  pendente: 'A liquidar',
  liquidada: 'Liquidada',
  estornada: 'Estornada',
};

export const PAYABLE_STATUS_LABELS: Record<string, string> = {
  aberto: 'Em aberto',
  parcial: 'Parcialmente paga',
  paga: 'Paga',
  vencida: 'Vencida',
  cancelada: 'Cancelada',
};

export const RECURRENCE_FREQUENCY_LABELS: Record<string, string> = {
  weekly: 'Semanal',
  monthly: 'Mensal',
  annual: 'Anual',
  custom_days: 'Intervalo personalizado (dias)',
};

export const FINANCIAL_MOVEMENT_ORIGIN_LABELS: Record<string, string> = {
  recebimento: 'Recebimento',
  liquidacao_cartao: 'Liquidação de cartão',
  pagamento: 'Pagamento',
  transferencia_saida: 'Transferência (saída)',
  transferencia_entrada: 'Transferência (entrada)',
  ajuste_manual: 'Ajuste manual de saldo',
  estorno: 'Estorno compensatório',
  repasse: 'Repasse a profissional',
};

export const BUDGET_STATUS_LABELS: Record<string, string> = {
  rascunho: 'Rascunho',
  apresentado: 'Apresentado',
  em_negociacao: 'Em negociação',
  aceito: 'Aceito (comercial demo)',
  recusado: 'Recusado',
  expirado: 'Expirado',
  cancelado: 'Cancelado',
};

export const COMMISSION_MODALITY_LABELS: Record<string, string> = {
  fixed_cents: 'Valor fixo por execução',
  percentage_bp: 'Percentual (%)',
  none: 'Sem repasse',
};

export const COMMISSION_BASE_LABELS: Record<string, string> = {
  gross_procedure: 'Valor bruto do procedimento',
  net_after_discount: 'Valor líquido após descontos',
  actually_received: 'Valor efetivamente recebido',
  custom_base: 'Base personalizada',
};

export const COMMISSION_TRIGGER_LABELS: Record<string, string> = {
  procedure_completed: 'Procedimento realizado / concluído',
  financial_receipt: 'Recebimento financeiro efetivo',
  manual_approval: 'Aprovação manual',
};

export const COMMISSION_STATUS_LABELS: Record<string, string> = {
  calculated: 'Calculada',
  pending_approval: 'Pendente de aprovação',
  approved: 'Aprovada para repasse',
  paid: 'Paga / Repassada',
  reversed: 'Estornada',
};



