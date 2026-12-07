import type { PermissionCode, RoleCode } from './authContracts';

// ============================================================================
// HEALTHTECH — CATÁLOGO CANÔNICO DE PAPÉIS, PERMISSÕES E RESTRIÇÕES (V0.9.4)
// Política de negação por padrão (deny-by-default).
// - `platform_tech_admin` NÃO possui acesso clínico irrestrito (prontuários negados).
// - `org_admin` NÃO recebe leitura/escrita automática de prontuários sem vínculo
//   assistencial explícito (`hasClinicalCareLink = true`).
// - Nenhum usuário pode conceder privilégios superiores aos próprios privilégios.
// - Remoção/rebaixamento do último `org_admin` ativo da organização é bloqueada.
// ============================================================================

export interface PermissionMetadata {
  code: PermissionCode;
  module: string;
  operation: string;
  scope: 'organizacao' | 'unidade' | 'assistencial' | 'proprio_usuario';
  restrictions: string;
  sensitiveClinical: boolean;
}

export const PERMISSION_CATALOG: readonly PermissionMetadata[] = [
  {
    code: 'patients.view',
    module: 'Pacientes',
    operation: 'Visualizar cadastro de paciente',
    scope: 'organizacao',
    restrictions: 'Apenas dados cadastrais/administrativos; não concede leitura de prontuário.',
    sensitiveClinical: false,
  },
  {
    code: 'patients.create',
    module: 'Pacientes',
    operation: 'Criar paciente',
    scope: 'organizacao',
    restrictions: 'Exige vínculo ativo na organização.',
    sensitiveClinical: false,
  },
  {
    code: 'patients.edit',
    module: 'Pacientes',
    operation: 'Editar paciente',
    scope: 'organizacao',
    restrictions: 'Exige controle otimista de versão (rowVersion).',
    sensitiveClinical: false,
  },
  {
    code: 'patients.archive',
    module: 'Pacientes',
    operation: 'Arquivar / inativar paciente',
    scope: 'organizacao',
    restrictions: 'Sem exclusão física definitiva; preserva histórico e gera auditoria.',
    sensitiveClinical: false,
  },
  {
    code: 'agenda.view',
    module: 'Agenda',
    operation: 'Visualizar agenda',
    scope: 'organizacao',
    restrictions: 'Restrito às unidades autorizadas do vínculo.',
    sensitiveClinical: false,
  },
  {
    code: 'agenda.create',
    module: 'Agenda',
    operation: 'Criar agendamento',
    scope: 'organizacao',
    restrictions: 'Valida conflitos e bloqueios restritivos no servidor.',
    sensitiveClinical: false,
  },
  {
    code: 'agenda.reschedule',
    module: 'Agenda',
    operation: 'Reagendar atendimento',
    scope: 'organizacao',
    restrictions: 'Exige expectedRowVersion e registra auditoria.',
    sensitiveClinical: false,
  },
  {
    code: 'agenda.cancel',
    module: 'Agenda',
    operation: 'Cancelar agendamento',
    scope: 'organizacao',
    restrictions: 'Preserva registro histórico com status cancelado.',
    sensitiveClinical: false,
  },
  {
    code: 'agenda.authorize_overbooking',
    module: 'Agenda',
    operation: 'Autorizar encaixe (overbooking)',
    scope: 'organizacao',
    restrictions: 'Exige justificativa explícita e trilha de auditoria.',
    sensitiveClinical: false,
  },
  {
    code: 'clinical_records.view',
    module: 'Prontuário',
    operation: 'Visualizar prontuário',
    scope: 'assistencial',
    restrictions: 'Exige papel clínico ou vínculo assistencial; negado a técnico SaaS e recepção.',
    sensitiveClinical: true,
  },
  {
    code: 'clinical_records.create',
    module: 'Prontuário',
    operation: 'Criar registro clínico (rascunho)',
    scope: 'assistencial',
    restrictions: 'Exclusivo para profissional de saúde habilitado com vínculo assistencial.',
    sensitiveClinical: true,
  },
  {
    code: 'clinical_records.finalize',
    module: 'Prontuário',
    operation: 'Finalizar registro clínico',
    scope: 'assistencial',
    restrictions: 'Após finalizado, sobrescrita e exclusão ficam bloqueadas para TODOS os papéis.',
    sensitiveClinical: true,
  },
  {
    code: 'clinical_records.amend',
    module: 'Prontuário',
    operation: 'Retificar registro clínico',
    scope: 'assistencial',
    restrictions: 'Append-only: preserva integralmente o conteúdo original.',
    sensitiveClinical: true,
  },
  {
    code: 'documents.view',
    module: 'Documentos',
    operation: 'Visualizar documentos',
    scope: 'assistencial',
    restrictions: 'Documentos clínicos exigem escopo assistencial.',
    sensitiveClinical: true,
  },
  {
    code: 'documents.generate',
    module: 'Documentos',
    operation: 'Gerar documentos',
    scope: 'assistencial',
    restrictions: 'Sem assinatura digital legal nesta versão; apenas geração estruturada.',
    sensitiveClinical: true,
  },
  {
    code: 'finance.view',
    module: 'Financeiro',
    operation: 'Visualizar financeiro',
    scope: 'organizacao',
    restrictions: 'Sem acesso a conteúdo clínico sensível.',
    sensitiveClinical: false,
  },
  {
    code: 'finance.register_receipt',
    module: 'Financeiro',
    operation: 'Registrar recebimento',
    scope: 'organizacao',
    restrictions: 'Exige Idempotency-Key e transação ACID no servidor.',
    sensitiveClinical: false,
  },
  {
    code: 'finance.register_payment',
    module: 'Financeiro',
    operation: 'Registrar pagamento',
    scope: 'organizacao',
    restrictions: 'Transacional e auditado; sem exclusão física.',
    sensitiveClinical: false,
  },
  {
    code: 'finance.reverse',
    module: 'Financeiro',
    operation: 'Estornar operações',
    scope: 'organizacao',
    restrictions: 'Nunca apaga lançamento original; gera lançamento de estorno auditado.',
    sensitiveClinical: false,
  },
  {
    code: 'finance.manage_budgets',
    module: 'Financeiro',
    operation: 'Gerenciar e converter orçamentos',
    scope: 'organizacao',
    restrictions: 'Conversão única e idempotente para contas a receber.',
    sensitiveClinical: false,
  },
  {
    code: 'pricing.view',
    module: 'Precificação',
    operation: 'Visualizar precificação e rentabilidade',
    scope: 'organizacao',
    restrictions: 'Atualização de custos preserva snapshots históricos.',
    sensitiveClinical: false,
  },
  {
    code: 'inventory.manage',
    module: 'Estoque',
    operation: 'Gerenciar estoque e consumos',
    scope: 'organizacao',
    restrictions: 'Baixa concorrente protegida por lock transacional.',
    sensitiveClinical: false,
  },
  {
    code: 'inventory.approve_purchase',
    module: 'Estoque',
    operation: 'Aprovar compras',
    scope: 'organizacao',
    restrictions: 'Alçada administrativa/financeira auditada.',
    sensitiveClinical: false,
  },
  {
    code: 'crm.manage',
    module: 'CRM',
    operation: 'Gerenciar CRM e captação',
    scope: 'organizacao',
    restrictions: 'Respeito obrigatório a preferências de contato; sem acesso ao prontuário.',
    sensitiveClinical: false,
  },
  {
    code: 'data.export',
    module: 'Governança',
    operation: 'Exportar dados',
    scope: 'organizacao',
    restrictions: 'Sempre auditado; nunca inclui hashes de senha ou tokens de sessão.',
    sensitiveClinical: false,
  },
  {
    code: 'users.manage',
    module: 'Administração',
    operation: 'Gerenciar usuários e vínculos',
    scope: 'organizacao',
    restrictions: 'Não pode remover/suspender o último administrador ativo da organização.',
    sensitiveClinical: false,
  },
  {
    code: 'permissions.manage',
    module: 'Administração',
    operation: 'Gerenciar papéis e permissões',
    scope: 'organizacao',
    restrictions: 'Bloqueio estrito contra escalonamento acima dos próprios privilégios.',
    sensitiveClinical: false,
  },
  {
    code: 'audit.view',
    module: 'Segurança e Auditoria',
    operation: 'Visualizar trilha de auditoria',
    scope: 'organizacao',
    restrictions: 'Somente leitura; registros append-only protegidos contra alteração.',
    sensitiveClinical: false,
  },
  // Pacote 017 — Gestão Organizacional, Equipes, Unidades, Recursos, Escalas e Contratos
  {
    code: 'organization.manage',
    module: 'Organização',
    operation: 'Gerenciar estrutura organizacional e onboarding',
    scope: 'organizacao',
    restrictions: 'Administração institucional sem conceder acesso clínico automático.',
    sensitiveClinical: false,
  },
  {
    code: 'professionals.manage',
    module: 'Equipe e Profissionais',
    operation: 'Gerenciar cadastro avançado e vínculos de profissionais',
    scope: 'organizacao',
    restrictions: 'Desligamento preserva integralmente histórico clínico e autoria.',
    sensitiveClinical: false,
  },
  {
    code: 'employees.manage',
    module: 'Equipe e Profissionais',
    operation: 'Gerenciar colaboradores administrativos',
    scope: 'organizacao',
    restrictions: 'Permite cadastro de colaboradores sem acesso ao aplicativo.',
    sensitiveClinical: false,
  },
  {
    code: 'teams.manage',
    module: 'Equipe e Profissionais',
    operation: 'Gerenciar equipes e coordenações',
    scope: 'organizacao',
    restrictions: 'Participar de equipe não concede acesso a prontuários de terceiros.',
    sensitiveClinical: false,
  },
  {
    code: 'units.manage',
    module: 'Unidades e Locais',
    operation: 'Gerenciar unidades próprias e locais externos',
    scope: 'organizacao',
    restrictions: 'Locais externos nunca compartilham dados automaticamente com terceiros.',
    sensitiveClinical: false,
  },
  {
    code: 'resources.manage',
    module: 'Salas e Recursos',
    operation: 'Gerenciar salas, equipamentos reserváveis e reservas',
    scope: 'organizacao',
    restrictions: 'Conflito exclusivo de sala/recurso bloqueia sobreposição independente de encaixe profissional.',
    sensitiveClinical: false,
  },
  {
    code: 'schedules.manage',
    module: 'Escalas e Ausências',
    operation: 'Gerenciar escalas versionadas, deslocamento e ausências',
    scope: 'organizacao',
    restrictions: 'Ausências administrativas nunca exigem diagnóstico médico nem cancelam consultas automaticamente.',
    sensitiveClinical: false,
  },
  {
    code: 'contracts.manage',
    module: 'Contratos e Repasses',
    operation: 'Gerenciar condições de remuneração e aluguel de consultório',
    scope: 'organizacao',
    restrictions: 'Alteração futura preserva snapshots históricos; sem geração jurídica ou assinatura digital.',
    sensitiveClinical: false,
  },
  {
    code: 'fees.view',
    module: 'Contratos e Repasses',
    operation: 'Visualizar honorários e repasses apurados',
    scope: 'organizacao',
    restrictions: 'Profissional visualiza seus próprios honorários sem expor receita bruta organizacional como receita própria.',
    sensitiveClinical: false,
  },
  {
    code: 'tasks.manage',
    module: 'Tarefas e Avisos Internos',
    operation: 'Gerenciar tarefas internas, recorrências e avisos administrativos',
    scope: 'organizacao',
    restrictions: 'Tarefas restritas respeitam permissões do módulo associado; avisos não devem conter dados clínicos sensíveis.',
    sensitiveClinical: false,
  },
  {
    code: 'reports.export',
    module: 'Indicadores e Relatórios',
    operation: 'Exportar relatórios organizacionais em CSV',
    scope: 'organizacao',
    restrictions: 'Respeita escopo de permissão; nunca exporta credenciais ou dados sensíveis não autorizados.',
    sensitiveClinical: false,
  },
  // Pacote 018 — Convênios e Faturamento da Saúde Suplementar
  {
    code: 'insurance.operators.manage',
    module: 'Convênios e Faturamento',
    operation: 'Gerenciar operadoras, planos e contratos de credenciamento',
    scope: 'organizacao',
    restrictions: 'Sem acesso a conteúdo clínico sensível do prontuário.',
    sensitiveClinical: false,
  },
  {
    code: 'insurance.tables.manage',
    module: 'Convênios e Faturamento',
    operation: 'Gerenciar terminologias TUSS/TISS e tabelas contratuais',
    scope: 'organizacao',
    restrictions: 'Preserva snapshots históricos em guias anteriores; não declara conformidade ANS/TISS.',
    sensitiveClinical: false,
  },
  {
    code: 'insurance.eligibility.manage',
    module: 'Convênios e Faturamento',
    operation: 'Gerenciar carteirinhas e registros manuais de elegibilidade',
    scope: 'organizacao',
    restrictions: 'Verificação manual; pendência administrativa nunca bloqueia registro clínico.',
    sensitiveClinical: false,
  },
  {
    code: 'insurance.authorizations.manage',
    module: 'Convênios e Faturamento',
    operation: 'Solicitar e registrar respostas de autorizações',
    scope: 'organizacao',
    restrictions: 'Suporta autorização parcial e controle anti-duplicação de consumo.',
    sensitiveClinical: false,
  },
  {
    code: 'insurance.guides.manage',
    module: 'Convênios e Faturamento',
    operation: 'Emitir e gerenciar guias internas médicas e odontológicas',
    scope: 'organizacao',
    restrictions: 'Sem acesso irrestrito ao prontuário; apenas dados estruturados de faturamento.',
    sensitiveClinical: false,
  },
  {
    code: 'insurance.billing.manage',
    module: 'Convênios e Faturamento',
    operation: 'Montar lotes de faturamento e registrar envio/retorno manual',
    scope: 'organizacao',
    restrictions: 'Apenas procedimentos efetivamente realizados; transmissão oficial XML desabilitada.',
    sensitiveClinical: false,
  },
  {
    code: 'insurance.glosas.manage',
    module: 'Convênios e Faturamento',
    operation: 'Registrar e acompanhar glosas parciais e integrais',
    scope: 'organizacao',
    restrictions: 'Proibida transferência automática de glosa ao paciente.',
    sensitiveClinical: false,
  },
  {
    code: 'insurance.appeals.manage',
    module: 'Convênios e Faturamento',
    operation: 'Elaborar e acompanhar recursos de glosa',
    scope: 'organizacao',
    restrictions: 'Preserva valores originais e histórico sem sobrescrever lançamentos financeiros.',
    sensitiveClinical: false,
  },
  {
    code: 'insurance.reconciliation.manage',
    module: 'Convênios e Faturamento',
    operation: 'Conciliar repasses, retenções e contas a receber de operadoras',
    scope: 'organizacao',
    restrictions: 'Distingue retenções, descontos e glosas; evita duplicidade de receitas.',
    sensitiveClinical: false,
  },
  {
    code: 'insurance.reports.view',
    module: 'Convênios e Faturamento',
    operation: 'Visualizar indicadores e relatórios de convênios e rentabilidade',
    scope: 'organizacao',
    restrictions: 'Indicadores determinísticos; nunca substitui julgamento clínico.',
    sensitiveClinical: false,
  },
  {
    code: 'insurance.exports.manage',
    module: 'Convênios e Faturamento',
    operation: 'Exportar relatórios CSV e resumos demonstrativos de convênios',
    scope: 'organizacao',
    restrictions: 'Proteção contra injeção de fórmulas CSV e aviso de documento demonstrativo.',
    sensitiveClinical: false,
  },
  // Pacote 019 (Parte 1/2) — Central de Documentos, Modelos, Contratos, Consentimentos e Revogações
  {
    code: 'documents.templates.manage',
    module: 'Documentos',
    operation: 'Criar, editar, duplicar, versionar e desativar modelos de documentos',
    scope: 'organizacao',
    restrictions: 'Alterações ou novas versões de modelos nunca alteram documentos já finalizados.',
    sensitiveClinical: false,
  },
  {
    code: 'documents.finalize',
    module: 'Documentos',
    operation: 'Finalizar documentos e emitir aditivos ou novas versões vinculadas',
    scope: 'assistencial',
    restrictions: 'Documentos finalizados são imutáveis; exige vínculo assistencial.',
    sensitiveClinical: true,
  },
  {
    code: 'documents.contracts.manage',
    module: 'Documentos',
    operation: 'Gerenciar contratos de prestação de serviços, aditivos e termos ilustrativos',
    scope: 'organizacao',
    restrictions: 'Contratos ilustrativos não geram títulos financeiros automaticamente nem possuem validade jurídica homologada.',
    sensitiveClinical: false,
  },
  {
    code: 'documents.consents.manage',
    module: 'Documentos',
    operation: 'Elaborar e revisar termos de consentimento informado e autorizações clínicas',
    scope: 'assistencial',
    restrictions: 'Exige revisão profissional manual; nunca gera riscos clínicos ou aptidão cirúrgica automaticamente.',
    sensitiveClinical: true,
  },
  {
    code: 'documents.authorizations.revoke',
    module: 'Documentos',
    operation: 'Registrar revogação separada de consentimentos e autorizações preservando o original',
    scope: 'organizacao',
    restrictions: 'Registro apendado (append-only) preservando integralmente o documento finalizado original.',
    sensitiveClinical: false,
  },
  // Pacote 019 (Parte 2/2) — Arquivos Clínicos, Galeria, Assinatura Preparatória, Compartilhamento e Auditoria
  {
    code: 'documents.attachments.manage',
    module: 'Documentos',
    operation: 'Enviar, registrar metadados, baixar e arquivar anexos e arquivos clínicos',
    scope: 'organizacao',
    restrictions: 'Valida extensão, MIME, assinatura binária e limites de armazenamento; sem exclusão física genérica.',
    sensitiveClinical: false,
  },
  {
    code: 'documents.gallery.view',
    module: 'Documentos',
    operation: 'Visualizar galeria clínica de imagens do paciente e comparação visual não destrutiva',
    scope: 'assistencial',
    restrictions: 'Exige papel clínico ou vínculo assistencial; sem diagnóstico automático nem medição não validada.',
    sensitiveClinical: true,
  },
  {
    code: 'documents.signatures.manage',
    module: 'Documentos',
    operation: 'Criar e acompanhar solicitações demonstrativas de assinatura eletrônica',
    scope: 'organizacao',
    restrictions: 'Assinatura exclusivamente demonstrativa sem validade jurídica; responsável financeiro sem autoridade de consentimento clínico.',
    sensitiveClinical: false,
  },
  {
    code: 'documents.share.manage',
    module: 'Documentos',
    operation: 'Controlar compartilhamentos específicos de documentos e anexos, expiração e revogação',
    scope: 'organizacao',
    restrictions: 'Proibido expor prontuário completo automaticamente ou gerar URLs públicas permanentes.',
    sensitiveClinical: false,
  },
  {
    code: 'documents.audit.view',
    module: 'Documentos',
    operation: 'Consultar trilha técnica de auditoria documental e políticas de retenção',
    scope: 'organizacao',
    restrictions: 'Somente leitura de eventos técnicos append-only sem corpo clínico completo.',
    sensitiveClinical: false,
  },
];

export const ALL_PERMISSION_CODES: readonly PermissionCode[] = PERMISSION_CATALOG.map(
  (item) => item.code
);

export const CLINICAL_ONLY_PERMISSIONS: ReadonlySet<PermissionCode> = new Set<PermissionCode>([
  'clinical_records.view',
  'clinical_records.create',
  'clinical_records.finalize',
  'clinical_records.amend',
  'documents.view',
  'documents.generate',
  'documents.finalize',
  'documents.consents.manage',
  'documents.gallery.view',
]);

export interface RoleDefinition {
  code: RoleCode;
  label: string;
  description: string;
  scopeSummary: string;
  restrictionsNote: string;
  basePermissions: readonly PermissionCode[];
}

export const ROLE_CATALOG: Record<RoleCode, RoleDefinition> = {
  org_admin: {
    code: 'org_admin',
    label: 'Administrador da organização',
    description:
      'Administração organizacional, usuários, permissões, configurações, operações financeiras e auditoria.',
    scopeSummary: 'Organização (administrativo/operacional)',
    restrictionsNote:
      'Não recebe acesso automático a prontuários clínicos sem vínculo assistencial explícito (profissional de saúde).',
    basePermissions: [
      'patients.view',
      'patients.create',
      'patients.edit',
      'patients.archive',
      'agenda.view',
      'agenda.create',
      'agenda.reschedule',
      'agenda.cancel',
      'agenda.authorize_overbooking',
      'finance.view',
      'finance.register_receipt',
      'finance.register_payment',
      'finance.reverse',
      'finance.manage_budgets',
      'pricing.view',
      'inventory.manage',
      'inventory.approve_purchase',
      'crm.manage',
      'data.export',
      'users.manage',
      'permissions.manage',
      'audit.view',
      'organization.manage',
      'professionals.manage',
      'employees.manage',
      'teams.manage',
      'units.manage',
      'resources.manage',
      'schedules.manage',
      'contracts.manage',
      'fees.view',
      'tasks.manage',
      'reports.export',
      'insurance.operators.manage',
      'insurance.tables.manage',
      'insurance.eligibility.manage',
      'insurance.authorizations.manage',
      'insurance.guides.manage',
      'insurance.billing.manage',
      'insurance.glosas.manage',
      'insurance.appeals.manage',
      'insurance.reconciliation.manage',
      'insurance.reports.view',
      'insurance.exports.manage',
      'documents.templates.manage',
      'documents.contracts.manage',
      'documents.authorizations.revoke',
      'documents.attachments.manage',
      'documents.signatures.manage',
      'documents.share.manage',
      'documents.audit.view',
    ],
  },
  manager: {
    code: 'manager',
    label: 'Gestor',
    description:
      'Coordenação operacional de agenda, cadastro, compras, CRM, precificação e acompanhamento gerencial.',
    scopeSummary: 'Organização / Unidades vinculadas',
    restrictionsNote: 'Sem acesso a conteúdo clínico sensível nem gestão de permissões.',
    basePermissions: [
      'patients.view',
      'patients.create',
      'patients.edit',
      'agenda.view',
      'agenda.create',
      'agenda.reschedule',
      'agenda.cancel',
      'agenda.authorize_overbooking',
      'finance.view',
      'finance.manage_budgets',
      'pricing.view',
      'inventory.manage',
      'inventory.approve_purchase',
      'crm.manage',
      'data.export',
      'professionals.manage',
      'employees.manage',
      'teams.manage',
      'units.manage',
      'resources.manage',
      'schedules.manage',
      'fees.view',
      'tasks.manage',
      'reports.export',
      'insurance.operators.manage',
      'insurance.tables.manage',
      'insurance.eligibility.manage',
      'insurance.authorizations.manage',
      'insurance.guides.manage',
      'insurance.billing.manage',
      'insurance.glosas.manage',
      'insurance.appeals.manage',
      'insurance.reports.view',
      'insurance.exports.manage',
      'documents.templates.manage',
      'documents.contracts.manage',
      'documents.authorizations.revoke',
      'documents.attachments.manage',
      'documents.signatures.manage',
      'documents.share.manage',
      'documents.audit.view',
    ],
  },
  health_professional: {
    code: 'health_professional',
    label: 'Profissional de saúde',
    description:
      'Atendimento assistencial, prontuário eletrônico, evoluções, retificações, documentos e agenda clínica.',
    scopeSummary: 'Escopo assistencial na organização',
    restrictionsNote:
      'Sem estorno financeiro, sem gestão de usuários/permissões; finalização clínica é imutável.',
    basePermissions: [
      'patients.view',
      'patients.create',
      'patients.edit',
      'agenda.view',
      'agenda.create',
      'agenda.reschedule',
      'agenda.cancel',
      'agenda.authorize_overbooking',
      'clinical_records.view',
      'clinical_records.create',
      'clinical_records.finalize',
      'clinical_records.amend',
      'documents.view',
      'documents.generate',
      'documents.templates.manage',
      'documents.finalize',
      'documents.contracts.manage',
      'documents.consents.manage',
      'documents.authorizations.revoke',
      'documents.attachments.manage',
      'documents.gallery.view',
      'documents.signatures.manage',
      'documents.share.manage',
      'documents.audit.view',
      'pricing.view',
      'fees.view',
      'tasks.manage',
      'insurance.eligibility.manage',
      'insurance.authorizations.manage',
      'insurance.guides.manage',
      'insurance.reports.view',
    ],
  },
  receptionist: {
    code: 'receptionist',
    label: 'Recepcionista',
    description:
      'Atendimento de frente de clínica: cadastro administrativo de pacientes, agenda e CRM operacional.',
    scopeSummary: 'Unidades vinculadas (administrativo)',
    restrictionsNote:
      'Acesso negado a prontuários, evoluções clínicas, estornos e administração de acessos.',
    basePermissions: [
      'patients.view',
      'patients.create',
      'patients.edit',
      'agenda.view',
      'agenda.create',
      'agenda.reschedule',
      'agenda.cancel',
      'crm.manage',
      'tasks.manage',
      'insurance.eligibility.manage',
      'insurance.authorizations.manage',
    ],
  },
  financial: {
    code: 'financial',
    label: 'Financeiro',
    description:
      'Controladoria financeira: contas a receber/pagar, recebimentos, pagamentos, estornos, orçamentos e precificação.',
    scopeSummary: 'Organização (financeiro)',
    restrictionsNote: 'Sem acesso a prontuário clínico nem criação/edição de registros clínicos.',
    basePermissions: [
      'patients.view',
      'agenda.view',
      'finance.view',
      'finance.register_receipt',
      'finance.register_payment',
      'finance.reverse',
      'finance.manage_budgets',
      'pricing.view',
      'inventory.approve_purchase',
      'data.export',
      'contracts.manage',
      'fees.view',
      'tasks.manage',
      'reports.export',
      'insurance.operators.manage',
      'insurance.tables.manage',
      'insurance.eligibility.manage',
      'insurance.authorizations.manage',
      'insurance.guides.manage',
      'insurance.billing.manage',
      'insurance.glosas.manage',
      'insurance.appeals.manage',
      'insurance.reconciliation.manage',
      'insurance.reports.view',
      'insurance.exports.manage',
      'documents.contracts.manage',
      'documents.signatures.manage',
    ],
  },
  commercial: {
    code: 'commercial',
    label: 'Comercial',
    description: 'Captação de leads, relacionamento comercial (CRM), orçamentos e acompanhamento.',
    scopeSummary: 'Organização (comercial)',
    restrictionsNote: 'Sem acesso a prontuários clínicos, estornos ou gestão de estoque.',
    basePermissions: [
      'patients.view',
      'patients.create',
      'agenda.view',
      'agenda.create',
      'finance.manage_budgets',
      'crm.manage',
      'tasks.manage',
    ],
  },
  inventory_manager: {
    code: 'inventory_manager',
    label: 'Responsável pelo estoque',
    description: 'Gestão de produtos, lotes, validades, movimentações, inventários e compras.',
    scopeSummary: 'Organização / Locais de estoque',
    restrictionsNote: 'Sem acesso a cadastro clínico, prontuário ou receitas financeiras.',
    basePermissions: ['inventory.manage', 'pricing.view', 'resources.manage', 'tasks.manage'],
  },
  auditor: {
    code: 'auditor',
    label: 'Auditor autorizado',
    description:
      'Consulta somente leitura de trilhas de auditoria, indicadores financeiros e conformidade operacional.',
    scopeSummary: 'Organização (somente leitura)',
    restrictionsNote:
      'Nenhuma permissão de escrita; sem acesso a prontuários clínicos detalhados.',
    basePermissions: [
      'patients.view',
      'agenda.view',
      'finance.view',
      'pricing.view',
      'audit.view',
      'fees.view',
      'reports.export',
      'insurance.reports.view',
      'documents.audit.view',
    ],
  },
  platform_tech_admin: {
    code: 'platform_tech_admin',
    label: 'Administrador técnico da plataforma',
    description:
      'Suporte técnico, diagnóstico operacional e auditoria técnica da plataforma SaaS.',
    scopeSummary: 'Plataforma técnica (sem acesso assistencial)',
    restrictionsNote:
      'RESTRIÇÃO ESTRITA: zero acesso a prontuários clínicos, documentos clínicos ou movimentações financeiras dos tenants.',
    basePermissions: ['audit.view'],
  },
};

export const ALL_ROLE_CODES: readonly RoleCode[] = Object.keys(ROLE_CATALOG) as RoleCode[];

/**
 * Resolve permissões efetivas sob política deny-by-default.
 * - `platform_tech_admin` nunca recebe permissões clínicas, mesmo se presentes em papel customizado.
 * - Permissões clínicas exigem papel `health_professional` ou `hasClinicalCareLink = true`.
 */
export function resolveEffectivePermissions(input: {
  roleCode: RoleCode;
  customPermissions?: readonly PermissionCode[];
  hasClinicalCareLink?: boolean;
}): PermissionCode[] {
  const roleDef = ROLE_CATALOG[input.roleCode];
  if (!roleDef) return [];

  const candidateSet = new Set<PermissionCode>(
    input.customPermissions && input.customPermissions.length > 0
      ? input.customPermissions
      : roleDef.basePermissions
  );

  // Acúmulo explícito de vínculo assistencial (ex.: sócio-administrador que também é cirurgião-dentista)
  if (input.hasClinicalCareLink && input.roleCode !== 'platform_tech_admin') {
    if (input.roleCode === 'org_admin' || input.roleCode === 'manager') {
      candidateSet.add('clinical_records.view');
      candidateSet.add('clinical_records.create');
      candidateSet.add('clinical_records.finalize');
      candidateSet.add('clinical_records.amend');
      candidateSet.add('documents.view');
      candidateSet.add('documents.generate');
      candidateSet.add('documents.finalize');
      candidateSet.add('documents.consents.manage');
      candidateSet.add('documents.gallery.view');
    }
  }

  // Guarda estrutural inegociável:
  // 1) Administrador técnico da plataforma nunca acessa prontuário ou documento clínico.
  if (input.roleCode === 'platform_tech_admin') {
    for (const perm of CLINICAL_ONLY_PERMISSIONS) {
      candidateSet.delete(perm);
    }
  }

  // 2) Nenhum papel não-clínico sem vínculo assistencial pode receber permissão clínica.
  if (input.roleCode !== 'health_professional' && !input.hasClinicalCareLink) {
    for (const perm of CLINICAL_ONLY_PERMISSIONS) {
      candidateSet.delete(perm);
    }
  }

  return Array.from(candidateSet).sort();
}

/**
 * Impede escalonamento indevido de privilégios:
 * um usuário só pode conceder permissões que ele próprio possui (e deve possuir `permissions.manage`).
 */
export function validatePrivilegeGrant(input: {
  actorPermissions: readonly PermissionCode[];
  requestedPermissions: readonly PermissionCode[];
}): { allowed: boolean; unauthorizedPermissions: PermissionCode[] } {
  const actorSet = new Set<PermissionCode>(input.actorPermissions);
  if (!actorSet.has('permissions.manage')) {
    return {
      allowed: false,
      unauthorizedPermissions: [...input.requestedPermissions],
    };
  }
  const unauthorized = input.requestedPermissions.filter((perm) => !actorSet.has(perm));
  return {
    allowed: unauthorized.length === 0,
    unauthorizedPermissions: unauthorized,
  };
}

/**
 * Impede remoção, suspensão ou rebaixamento do último administrador ativo da organização.
 */
export function validateNotRemovingLastOrgAdmin(input: {
  activeOrgAdminsCount: number;
  targetCurrentlyActiveOrgAdmin: boolean;
  nextRoleCode: RoleCode;
  nextActive: boolean;
}): { allowed: boolean; reason?: string } {
  const willStillBeActiveOrgAdmin = input.nextActive && input.nextRoleCode === 'org_admin';
  if (
    input.targetCurrentlyActiveOrgAdmin &&
    !willStillBeActiveOrgAdmin &&
    input.activeOrgAdminsCount <= 1
  ) {
    return {
      allowed: false,
      reason:
        'Operação bloqueada: não é permitido remover, suspender ou rebaixar o último administrador ativo da organização.',
    };
  }
  return { allowed: true };
}

// ============================================================================
// I013 (v0.12.23) — PERFIS CONFIGURÁVEIS, MATRIZ GRANULAR MÓDULO × OPERAÇÃO,
// BLOQUEIO DE AUTOATRIBUIÇÃO ADMINISTRATIVA E DISTINÇÃO DEMO VS PRODUÇÃO
// ============================================================================

export type RbacOperationCategory =
  | 'view'
  | 'create'
  | 'edit'
  | 'finalize'
  | 'cancel'
  | 'export'
  | 'administer';

export const RBAC_OPERATION_CATEGORIES: readonly RbacOperationCategory[] = [
  'view',
  'create',
  'edit',
  'finalize',
  'cancel',
  'export',
  'administer',
] as const;

export const RBAC_OPERATION_LABELS: Record<RbacOperationCategory, string> = {
  view: 'Visualizar',
  create: 'Criar',
  edit: 'Editar',
  finalize: 'Finalizar',
  cancel: 'Cancelar / Revogar',
  export: 'Exportar',
  administer: 'Administrar',
};

export type RbacDomainArea =
  | 'clinical'
  | 'administrative'
  | 'commercial'
  | 'financial'
  | 'governance';

export type ConfigurableRoleProfileCode =
  | 'owner'
  | 'administrator'
  | 'healthcare_professional'
  | 'receptionist'
  | 'assistant'
  | 'financial_operator';

export interface ConfigurableRoleProfile {
  code: ConfigurableRoleProfileCode;
  label: string;
  description: string;
  baseRoleCode: RoleCode;
  defaultClinicalCareLink: boolean;
  allowsClinicalCareLink: boolean;
  domains: readonly RbacDomainArea[];
  defaultPermissions: readonly PermissionCode[];
  restrictionsSummary: string;
}

export const ADMINISTRATIVE_PRIVILEGE_PERMISSIONS: readonly PermissionCode[] = [
  'users.manage',
  'permissions.manage',
  'organization.manage',
  'units.manage',
  'audit.view',
] as const;

export const CONFIGURABLE_ROLE_PROFILES: Record<
  ConfigurableRoleProfileCode,
  ConfigurableRoleProfile
> = {
  owner: {
    code: 'owner',
    label: 'Proprietário / Sócio-Administrador',
    description:
      'Titular da organização com governança completa de unidades, equipes, finanças, contratos e permissões. Acesso clínico opcional somente quando também possuir vínculo assistencial.',
    baseRoleCode: 'org_admin',
    defaultClinicalCareLink: false,
    allowsClinicalCareLink: true,
    domains: ['administrative', 'commercial', 'financial', 'governance'],
    defaultPermissions: ROLE_CATALOG.org_admin.basePermissions,
    restrictionsSummary:
      'Prontuários clínicos permanecem isolados até que o vínculo assistencial explícito (CRO/CRM) seja ativado.',
  },
  administrator: {
    code: 'administrator',
    label: 'Administrador da Organização',
    description:
      'Gestão administrativa, operacional, comercial, financeira e de acessos da organização.',
    baseRoleCode: 'org_admin',
    defaultClinicalCareLink: false,
    allowsClinicalCareLink: true,
    domains: ['administrative', 'commercial', 'financial', 'governance'],
    defaultPermissions: ROLE_CATALOG.org_admin.basePermissions,
    restrictionsSummary:
      'Não herda acesso a prontuários clínicos detalhados sem vínculo assistencial explícito.',
  },
  healthcare_professional: {
    code: 'healthcare_professional',
    label: 'Profissional de Saúde',
    description:
      'Atendimento assistencial completo: prontuário, anamnese, evoluções, odontograma, planos de tratamento, documentos clínicos e consentimentos.',
    baseRoleCode: 'health_professional',
    defaultClinicalCareLink: true,
    allowsClinicalCareLink: true,
    domains: ['clinical'],
    defaultPermissions: ROLE_CATALOG.health_professional.basePermissions,
    restrictionsSummary:
      'Sem acesso à gestão financeira geral, caixa, estornos, usuários ou alteração de permissões.',
  },
  receptionist: {
    code: 'receptionist',
    label: 'Recepcionista',
    description:
      'Atendimento de recepção: cadastro rápido e completo de pacientes, agenda, remarcações, cancelamentos de horário e elegibilidade de convênios.',
    baseRoleCode: 'receptionist',
    defaultClinicalCareLink: false,
    allowsClinicalCareLink: false,
    domains: ['administrative'],
    defaultPermissions: ROLE_CATALOG.receptionist.basePermissions,
    restrictionsSummary:
      'Sem acesso a prontuários clínicos, evoluções, galeria clínica, estornos financeiros ou administração de papéis.',
  },
  assistant: {
    code: 'assistant',
    label: 'Auxiliar Clínico / Administrativo',
    description:
      'Apoio operacional à equipe assistencial e organização de sala/agenda/estoque sem autorização para finalizar evoluções, emitir prescrições ou alterar finanças/permissões.',
    baseRoleCode: 'receptionist',
    defaultClinicalCareLink: false,
    allowsClinicalCareLink: false,
    domains: ['administrative'],
    defaultPermissions: [
      'patients.view',
      'patients.create',
      'patients.edit',
      'agenda.view',
      'agenda.create',
      'agenda.reschedule',
      'tasks.manage',
      'inventory.manage',
      'resources.manage',
    ],
    restrictionsSummary:
      'Restrição estrita: não pode ler/finalizar/retificar prontuários clínicos, emitir documentos clínicos, movimentar finanças ou administrar usuários.',
  },
  financial_operator: {
    code: 'financial_operator',
    label: 'Operador Financeiro',
    description:
      'Operação financeira, contas a receber/pagar, recebimentos, estornos, precificação, repasses, contratos financeiros e faturamento de convênios.',
    baseRoleCode: 'financial',
    defaultClinicalCareLink: false,
    allowsClinicalCareLink: false,
    domains: ['financial'],
    defaultPermissions: ROLE_CATALOG.financial.basePermissions,
    restrictionsSummary:
      'Isolamento clínico estrito: zero acesso a prontuários, evoluções, anamnese ou documentos clínicos.',
  },
};

export const ALL_CONFIGURABLE_ROLE_PROFILES: readonly ConfigurableRoleProfile[] = Object.values(
  CONFIGURABLE_ROLE_PROFILES
);

export type GranularModuleCode =
  | 'patients'
  | 'agenda'
  | 'clinical_records'
  | 'documents'
  | 'finance'
  | 'pricing'
  | 'inventory'
  | 'crm'
  | 'insurance'
  | 'organization'
  | 'team'
  | 'audit';

export interface GranularModuleOperationDefinition {
  moduleCode: GranularModuleCode;
  moduleLabel: string;
  domain: RbacDomainArea;
  operations: Partial<Record<RbacOperationCategory, readonly PermissionCode[]>>;
}

export const GRANULAR_MODULE_OPERATION_MATRIX: readonly GranularModuleOperationDefinition[] = [
  {
    moduleCode: 'patients',
    moduleLabel: 'Pacientes',
    domain: 'administrative',
    operations: {
      view: ['patients.view'],
      create: ['patients.create'],
      edit: ['patients.edit'],
      cancel: ['patients.archive'],
      export: ['data.export'],
    },
  },
  {
    moduleCode: 'agenda',
    moduleLabel: 'Agenda e Agendamentos',
    domain: 'administrative',
    operations: {
      view: ['agenda.view'],
      create: ['agenda.create'],
      edit: ['agenda.reschedule'],
      cancel: ['agenda.cancel'],
      administer: ['agenda.authorize_overbooking', 'schedules.manage'],
    },
  },
  {
    moduleCode: 'clinical_records',
    moduleLabel: 'Prontuário Clínico',
    domain: 'clinical',
    operations: {
      view: ['clinical_records.view'],
      create: ['clinical_records.create'],
      edit: ['clinical_records.amend'],
      finalize: ['clinical_records.finalize'],
    },
  },
  {
    moduleCode: 'documents',
    moduleLabel: 'Documentos, Contratos e Anexos',
    domain: 'clinical',
    operations: {
      view: ['documents.view', 'documents.gallery.view'],
      create: ['documents.generate'],
      edit: ['documents.templates.manage', 'documents.attachments.manage'],
      finalize: ['documents.finalize', 'documents.signatures.manage'],
      cancel: ['documents.authorizations.revoke'],
      export: ['documents.share.manage'],
      administer: ['documents.contracts.manage', 'documents.consents.manage', 'documents.audit.view'],
    },
  },
  {
    moduleCode: 'finance',
    moduleLabel: 'Financeiro e Repasses',
    domain: 'financial',
    operations: {
      view: ['finance.view'],
      create: ['finance.register_receipt', 'finance.register_payment'],
      edit: ['finance.manage_budgets'],
      cancel: ['finance.reverse'],
      export: ['reports.export'],
    },
  },
  {
    moduleCode: 'pricing',
    moduleLabel: 'Precificação e Rentabilidade',
    domain: 'financial',
    operations: {
      view: ['pricing.view'],
      export: ['reports.export'],
    },
  },
  {
    moduleCode: 'inventory',
    moduleLabel: 'Estoque e Compras',
    domain: 'administrative',
    operations: {
      view: ['inventory.manage'],
      create: ['inventory.manage'],
      edit: ['inventory.manage'],
      finalize: ['inventory.approve_purchase'],
    },
  },
  {
    moduleCode: 'crm',
    moduleLabel: 'CRM e Acompanhamento',
    domain: 'commercial',
    operations: {
      view: ['crm.manage'],
      create: ['crm.manage'],
      edit: ['crm.manage'],
    },
  },
  {
    moduleCode: 'insurance',
    moduleLabel: 'Convênios e Saúde Suplementar',
    domain: 'financial',
    operations: {
      view: ['insurance.reports.view', 'insurance.eligibility.manage'],
      create: ['insurance.guides.manage', 'insurance.authorizations.manage'],
      edit: ['insurance.glosas.manage', 'insurance.appeals.manage', 'insurance.reconciliation.manage'],
      finalize: ['insurance.billing.manage'],
      export: ['insurance.exports.manage'],
      administer: ['insurance.operators.manage', 'insurance.tables.manage'],
    },
  },
  {
    moduleCode: 'organization',
    moduleLabel: 'Organização, Unidades e Locais',
    domain: 'governance',
    operations: {
      view: ['units.manage'],
      edit: ['resources.manage'],
      administer: ['organization.manage', 'units.manage', 'contracts.manage'],
    },
  },
  {
    moduleCode: 'team',
    moduleLabel: 'Equipes, Usuários e Permissões',
    domain: 'governance',
    operations: {
      view: ['tasks.manage'],
      create: ['professionals.manage', 'employees.manage'],
      edit: ['teams.manage', 'tasks.manage'],
      administer: ['users.manage', 'permissions.manage'],
    },
  },
  {
    moduleCode: 'audit',
    moduleLabel: 'Auditoria e Exportações',
    domain: 'governance',
    operations: {
      view: ['audit.view', 'documents.audit.view'],
      export: ['data.export', 'reports.export'],
    },
  },
];

export function evaluateModuleOperationMatrix(
  effectivePermissions: readonly PermissionCode[]
): Record<GranularModuleCode, Record<RbacOperationCategory, boolean>> {
  const permSet = new Set<PermissionCode>(effectivePermissions);
  const result = {} as Record<GranularModuleCode, Record<RbacOperationCategory, boolean>>;

  for (const mod of GRANULAR_MODULE_OPERATION_MATRIX) {
    const row = {} as Record<RbacOperationCategory, boolean>;
    for (const op of RBAC_OPERATION_CATEGORIES) {
      const required = mod.operations[op];
      row[op] = Boolean(required && required.length > 0 && required.some((code) => permSet.has(code)));
    }
    result[mod.moduleCode] = row;
  }

  return result;
}

export function resolvePermissionsForConfigurableProfile(input: {
  profileCode: ConfigurableRoleProfileCode;
  hasClinicalCareLink?: boolean;
  customPermissions?: readonly PermissionCode[];
}): PermissionCode[] {
  const profile = CONFIGURABLE_ROLE_PROFILES[input.profileCode];
  if (!profile) return [];

  const effectiveClinicalLink =
    profile.allowsClinicalCareLink &&
    (input.hasClinicalCareLink ?? profile.defaultClinicalCareLink);

  return resolveEffectivePermissions({
    roleCode: profile.baseRoleCode,
    customPermissions:
      input.customPermissions && input.customPermissions.length > 0
        ? input.customPermissions
        : profile.defaultPermissions,
    hasClinicalCareLink: effectiveClinicalLink,
  });
}

/**
 * Impede autoatribuição de privilégios administrativos ou elevação do próprio papel.
 * Um usuário nunca pode alterar o próprio papel para obter novas permissões administrativas
 * nem conceder a si mesmo acesso que não possuía anteriormente.
 */
export function validateSelfPrivilegeAssignment(input: {
  actorUserId: string;
  targetUserId: string;
  currentRoleCode: RoleCode;
  nextRoleCode: RoleCode;
  currentPermissions?: readonly PermissionCode[];
  nextPermissions?: readonly PermissionCode[];
}): { allowed: boolean; reason?: string; reasonCode?: string } {
  if (!input.actorUserId || !input.targetUserId || input.actorUserId !== input.targetUserId) {
    return { allowed: true };
  }

  const currentSet = new Set<PermissionCode>(
    input.currentPermissions ??
      resolveEffectivePermissions({
        roleCode: input.currentRoleCode,
        hasClinicalCareLink: input.currentRoleCode === 'health_professional',
      })
  );
  const nextSet = new Set<PermissionCode>(
    input.nextPermissions ??
      resolveEffectivePermissions({
        roleCode: input.nextRoleCode,
        hasClinicalCareLink: input.nextRoleCode === 'health_professional',
      })
  );

  const newlyAddedPerms = Array.from(nextSet).filter((perm) => !currentSet.has(perm));
  const newlyAddedAdminPerms = newlyAddedPerms.filter((perm) =>
    ADMINISTRATIVE_PRIVILEGE_PERMISSIONS.includes(perm)
  );

  if (
    newlyAddedAdminPerms.length > 0 ||
    (input.currentRoleCode !== 'org_admin' && input.nextRoleCode === 'org_admin') ||
    newlyAddedPerms.length > 0
  ) {
    return {
      allowed: false,
      reasonCode: 'SELF_PRIVILEGE_ASSIGNMENT_BLOCKED',
      reason:
        'Operação bloqueada: não é permitido autoatribuir permissões administrativas ou elevar o próprio papel organizacional.',
    };
  }

  return { allowed: true };
}

export const AUTHORIZATION_ENVIRONMENT_NOTICES = {
  demoLocalSimulated:
    'Autorização simulada localmente (demo_local): útil apenas para validação de fluxos e interface com dados sintéticos. Não substitui autenticação criptográfica, sessões HttpOnly nem validação server-side em produção.',
  backendServerEnforced:
    'Autorização aplicada no servidor (API REST + cookie HttpOnly + CSRF + escopo de organização). Homologação completa de produção permanece condicionada a PostgreSQL com RLS ativo e auditoria operacional.',
} as const;

