// ============================================================================
// HEALTHTECH — MODELOS ILUSTRATIVOS DEMONSTRATIVOS (PACOTE 019 — PARTE 1/2)
// v0.12.1–v0.12.4
// Todos os modelos são sintéticos, ilustrativos e totalmente substituíveis.
// - Nunca recomendam medicamentos, doses, diagnósticos, afastamentos ou riscos
//   clínicos validados automaticamente.
// - Separam rigorosamente declaração administrativa vs. atestado clínico,
//   e consentimento clínico vs. contrato vs. autorização de uso de imagem vs.
//   preferências de comunicação vs. tratamento de dados.
// ============================================================================

import { BRAND_CONFIG } from '@/shared/brand';
import type {
  ConsentStructuredSections,
  DocumentCategory,
  DocumentDynamicFieldKey,
  DocumentSubtype,
  DocumentTemplate,
} from '@/src/types/models';

const DEFAULT_HEADER_HTML =
  '<p data-align="center"><strong>{{clinica.nome}}</strong> — {{organizacao.nome}}</p><p data-align="center">{{clinica.endereco}} | Tel.: {{clinica.telefone}}</p><hr />';

const DEFAULT_FOOTER_HTML =
  '<hr /><p data-align="center"><em>Documento demonstrativo sem validade jurídica, clínica ou regulatória homologada. Sem assinatura eletrônica real. Emitido em {{data.hoje}}.</em></p>';

interface TemplateSeedSpec {
  idSuffix: string;
  familySuffix: string;
  name: string;
  category: DocumentCategory;
  subtype: DocumentSubtype;
  specialty?: string;
  description: string;
  bodyHtml: string;
  requiredFields: DocumentDynamicFieldKey[];
  consentSections?: ConsentStructuredSections;
}

const BLANK_CONSENT_SECTIONS = (procedureLabel: string): ConsentStructuredSections => ({
  proposedProcedure: `${procedureLabel} — [Especificar detalhes clínicos individualizados pelo profissional]`,
  objectives: '[Descrever os objetivos assistenciais conforme avaliação individual do paciente]',
  expectedBenefits: '[Descrever benefícios esperados conforme avaliação profissional]',
  disclosedRisks:
    '[Preencher manualmente os riscos, desconfortos e possíveis intercorrências esclarecidos ao paciente durante a consulta — este sistema não gera riscos clínicos automaticamente]',
  alternatives: '[Descrever alternativas terapêuticas discutidas com o paciente ou responsável]',
  limitations: '[Informar limitações esperadas e condições para acompanhamento]',
  instructions:
    '[Registrar orientações fornecidas e destacar que o paciente ou responsável pode tirar dúvidas e revogar o consentimento a qualquer momento antes da realização]',
  signaturePlaceholders:
    'Paciente / Responsável legal: ______________________________ | Profissional responsável ({{profissional.nome}} — {{profissional.conselho}} {{profissional.registro}}): ______________________________ | Data: {{data.hoje}}',
});

const TEMPLATE_SPECS: readonly TemplateSeedSpec[] = [
  // =========================================================================
  // v0.12.2 — DOCUMENTOS CLÍNICOS (MULTI-ESPECIALIDADE)
  // =========================================================================
  {
    idSuffix: 'clin-atestado-odontologico',
    familySuffix: 'fam-clin-atestado-odontologico',
    name: 'Atestado Odontológico (Modelo Ilustrativo)',
    category: 'clinical_document',
    subtype: 'atestado_odontologico',
    specialty: 'Odontologia',
    description:
      'Modelo clínico ilustrativo para atestado odontológico. Período e justificativa devem ser preenchidos manualmente pelo cirurgião-dentista.',
    requiredFields: ['paciente.nome', 'profissional.nome', 'profissional.registro', 'clinica.nome', 'data.hoje'],
    bodyHtml:
      '<h1 data-align="center">Atestado Odontológico (Demonstrativo)</h1><p>Atesto, para fins exclusivamente demonstrativos, que o(a) paciente <strong>{{paciente.nome}}</strong> (Código: {{paciente.codigo}}) esteve sob cuidados odontológicos na unidade <strong>{{clinica.nome}}</strong> em {{data.hoje}}.</p><p><strong>Período de afastamento/repouso (preenchimento manual pelo profissional):</strong> [Informar manualmente horas ou dias, se clinicamente indicado].</p><p><strong>Observações clínicas revisadas (opcional, sem cópia automática de prontuário):</strong> [Inserir apenas informações expressamente autorizadas e revisadas].</p><p>Local e data: {{clinica.nome}}, {{data.hoje}}.</p><p><strong>{{profissional.nome}}</strong> — {{profissional.especialidade}} ({{profissional.conselho}} {{profissional.registro}})</p>',
  },
  {
    idSuffix: 'clin-atestado-medico',
    familySuffix: 'fam-clin-atestado-medico',
    name: 'Atestado Médico / Pediátrico (Modelo Ilustrativo)',
    category: 'clinical_document',
    subtype: 'atestado_medico',
    specialty: 'Pediatria',
    description:
      'Modelo clínico ilustrativo para atestado médico/pediátrico. Nunca insere CID ou dias de afastamento automaticamente.',
    requiredFields: ['paciente.nome', 'profissional.nome', 'profissional.registro', 'clinica.nome', 'data.hoje'],
    bodyHtml:
      '<h1 data-align="center">Atestado Médico (Demonstrativo)</h1><p>Atesto, para fins exclusivamente demonstrativos, que <strong>{{paciente.nome}}</strong> (Nascimento: {{paciente.data_nascimento}} | Responsável legal: {{responsavel_legal.nome}}) recebeu atendimento médico em {{data.hoje}} na unidade {{clinica.nome}}.</p><p><strong>Conduta de afastamento (preenchimento exclusivamente manual):</strong> [Informar período apenas se indicado pelo médico].</p><p><strong>Diagnóstico / código (somente com autorização expressa):</strong> [Não incluído automaticamente].</p><p><strong>{{profissional.nome}}</strong> — {{profissional.especialidade}} ({{profissional.conselho}} {{profissional.registro}})</p>',
  },
  {
    idSuffix: 'clin-declaracao-comparecimento',
    familySuffix: 'fam-clin-declaracao-comparecimento',
    name: 'Declaração Administrativa de Comparecimento',
    category: 'clinical_document',
    subtype: 'declaracao_comparecimento',
    specialty: 'Clínica Geral',
    description:
      'Documento estritamente administrativo de comprovação de presença na unidade (não substitui atestado clínico nem contém diagnósticos).',
    requiredFields: ['paciente.nome', 'clinica.nome', 'data.hoje'],
    bodyHtml:
      '<h1 data-align="center">Declaração Administrativa de Comparecimento</h1><p><em>Classificação: documento administrativo (distinto de atestado clínico; não contém diagnóstico nem recomendação de afastamento).</em></p><p>Declaramos, para fins exclusivamente demonstrativos, que <strong>{{paciente.nome}}</strong> (Código: {{paciente.codigo}}) compareceu à unidade <strong>{{clinica.nome}}</strong> na data {{data.hoje}}, no período de {{atendimento.horario}}.</p><p>Responsável pelo registro: {{profissional.nome}} ({{profissional.conselho}} {{profissional.registro}}).</p>',
  },
  {
    idSuffix: 'clin-relatorio-clinico',
    familySuffix: 'fam-clin-relatorio-clinico',
    name: 'Relatório Clínico Estruturado',
    category: 'clinical_document',
    subtype: 'relatorio_clinico',
    specialty: 'Clínica Geral',
    description: 'Relatório clínico revisado manualmente pelo profissional.',
    requiredFields: ['paciente.nome', 'profissional.nome', 'data.hoje'],
    bodyHtml:
      '<h1>Relatório Clínico (Demonstrativo)</h1><p><strong>Paciente:</strong> {{paciente.nome}} ({{paciente.idade}}) | <strong>Código:</strong> {{paciente.codigo}}</p><p><strong>Profissional emissor:</strong> {{profissional.nome}} — {{profissional.conselho}} {{profissional.registro}}</p><h2>Histórico Resumido (Revisado Manualmente)</h2><p>[Redigir resumo revisado pelo profissional — prontuários completos nunca são copiados automaticamente].</p><h2>Conduta e Recomendações</h2><p>[Descrever conduta e acompanhamento propostos].</p>',
  },
  {
    idSuffix: 'clin-relatorio-cirurgico',
    familySuffix: 'fam-clin-relatorio-cirurgico',
    name: 'Relatório Cirúrgico — Cirurgia Bucomaxilofacial / Implantodontia',
    category: 'clinical_document',
    subtype: 'relatorio_cirurgico',
    specialty: 'Cirurgia Bucomaxilofacial',
    description: 'Relatório pós-cirúrgico demonstrativo para cirurgia oral, bucomaxilofacial e implantodontia.',
    requiredFields: ['paciente.nome', 'profissional.nome', 'clinica.nome', 'data.hoje'],
    bodyHtml:
      '<h1>Relatório Cirúrgico (Demonstrativo)</h1><p><strong>Paciente:</strong> {{paciente.nome}} | <strong>Unidade / Local:</strong> {{local_atendimento.nome}} | <strong>Data:</strong> {{data.hoje}}</p><h2>Procedimento Realizado</h2><p>[Descrever procedimento realizado e materiais utilizados sob revisão profissional].</p><h2>Evolução Transoperatória e Encaminhamentos</h2><p>[Registrar achados relevantes e plano de retornos pós-operatórios].</p><p><strong>{{profissional.nome}}</strong> — {{profissional.especialidade}} ({{profissional.conselho}} {{profissional.registro}})</p>',
  },
  {
    idSuffix: 'clin-encaminhamento',
    familySuffix: 'fam-clin-encaminhamento',
    name: 'Encaminhamento Interdisciplinar',
    category: 'clinical_document',
    subtype: 'encaminhamento',
    specialty: 'Clínica Geral',
    description: 'Encaminhamento para outra especialidade ou avaliação complementar.',
    requiredFields: ['paciente.nome', 'profissional.nome', 'data.hoje'],
    bodyHtml:
      '<h1>Encaminhamento Profissional (Demonstrativo)</h1><p>Prezado(a) colega,</p><p>Encaminho o(a) paciente <strong>{{paciente.nome}}</strong> (Nascimento: {{paciente.data_nascimento}} | Telefone: {{paciente.telefone}}) para avaliação especializada em: [Informar especialidade de destino].</p><h2>Motivo do Encaminhamento (Revisado Manualmente)</h2><p>[Descrever o motivo do encaminhamento e questionamentos clínicos pertinentes].</p><p>Atenciosamente,<br /><strong>{{profissional.nome}}</strong> — {{profissional.conselho}} {{profissional.registro}}</p>',
  },
  {
    idSuffix: 'clin-solicitacao-exames',
    familySuffix: 'fam-clin-solicitacao-exames',
    name: 'Solicitação de Exames Complementares',
    category: 'clinical_document',
    subtype: 'solicitacao_exames',
    specialty: 'Implantodontia',
    description: 'Modelo ilustrativo para requisição de exames de imagem ou laboratoriais.',
    requiredFields: ['paciente.nome', 'profissional.nome', 'profissional.registro', 'data.hoje'],
    bodyHtml:
      '<h1>Solicitação de Exames (Demonstrativo)</h1><p><strong>Paciente:</strong> {{paciente.nome}} ({{paciente.idade}}) | <strong>Data:</strong> {{data.hoje}}</p><h2>Exames Solicitados (Preenchimento Manual)</h2><ul><li>[Inserir exame solicitado 1]</li><li>[Inserir exame solicitado 2]</li></ul><h2>Indicação Clínica Resumida</h2><p>[Informar justificativa revisada manualmente pelo profissional].</p><p><strong>{{profissional.nome}}</strong> — {{profissional.conselho}} {{profissional.registro}}</p>',
  },
  {
    idSuffix: 'clin-prescricao-manual',
    familySuffix: 'fam-clin-prescricao-manual',
    name: 'Prescrição Manual Estruturada (Sem Sugestão Automática)',
    category: 'clinical_document',
    subtype: 'prescricao',
    specialty: 'Odontologia',
    description:
      'Prescrição demonstrativa com preenchimento 100% manual pelo profissional (medicamento, forma, concentração, dose, via, frequência, duração, quantidade e orientações).',
    requiredFields: ['paciente.nome', 'profissional.nome', 'profissional.registro', 'data.hoje'],
    bodyHtml:
      '<h1 data-align="center">Receituário / Prescrição Manual (Demonstrativo)</h1><p><strong>Paciente:</strong> {{paciente.nome}} | <strong>Nascimento:</strong> {{paciente.data_nascimento}} | <strong>Data:</strong> {{data.hoje}}</p><p><em>Aviso: os itens abaixo são preenchidos exclusivamente de forma manual pelo profissional. Este ambiente demonstrativo não recomenda medicamentos nem possui validade regulatória.</em></p><p><strong>{{profissional.nome}}</strong> — {{profissional.conselho}} {{profissional.registro}}</p>',
  },
  {
    idSuffix: 'clin-orientacoes-pre-op',
    familySuffix: 'fam-clin-orientacoes-pre-op',
    name: 'Orientações Pré-Operatórias — Implantodontia / Cirurgia',
    category: 'clinical_document',
    subtype: 'orientacoes_pre_operatorias',
    specialty: 'Implantodontia',
    description: 'Instruções pré-operatórias editáveis pelo profissional responsável.',
    requiredFields: ['paciente.nome', 'profissional.nome', 'clinica.nome', 'data.hoje'],
    bodyHtml:
      '<h1>Orientações Pré-Operatórias (Demonstrativo)</h1><p><strong>Paciente:</strong> {{paciente.nome}} | <strong>Local:</strong> {{local_atendimento.nome}} | <strong>Profissional:</strong> {{profissional.nome}}</p><h2>Recomendações Personalizadas pelo Profissional</h2><ul><li>[Informar preparo específico definido pelo cirurgião/médico].</li><li>[Informar orientações sobre alimentação, acompanhante e documentos].</li><li>[Informar canal de contato da unidade {{clinica.telefone}} em caso de dúvidas].</li></ul>',
  },
  {
    idSuffix: 'clin-orientacoes-pos-op',
    familySuffix: 'fam-clin-orientacoes-pos-op',
    name: 'Orientações Pós-Operatórias — Cirurgia / Pediatria',
    category: 'clinical_document',
    subtype: 'orientacoes_pos_operatorias',
    specialty: 'Cirurgia Bucomaxilofacial',
    description: 'Instruções pós-operatórias revisadas e individualizadas manualmente.',
    requiredFields: ['paciente.nome', 'profissional.nome', 'clinica.telefone', 'data.hoje'],
    bodyHtml:
      '<h1>Orientações Pós-Operatórias (Demonstrativo)</h1><p><strong>Paciente:</strong> {{paciente.nome}} | <strong>Data:</strong> {{data.hoje}}</p><h2>Cuidados Pós-Procedimento (Editável pelo Profissional)</h2><ul><li>[Inserir orientações de higiene, repouso e alimentação].</li><li>[Inserir sinais de alerta orientados ao paciente/responsável].</li><li>Em caso de intercorrências, contatar {{clinica.nome}} ({{clinica.telefone}}).</li></ul><p><strong>{{profissional.nome}}</strong> — {{profissional.conselho}} {{profissional.registro}}</p>',
  },
  {
    idSuffix: 'clin-resumo-clinico',
    familySuffix: 'fam-clin-resumo-clinico',
    name: 'Resumo Clínico de Acompanhamento',
    category: 'clinical_document',
    subtype: 'resumo_clinico',
    specialty: 'Pediatria',
    description: 'Resumo clínico sintético redigido manualmente para o paciente ou responsável.',
    requiredFields: ['paciente.nome', 'profissional.nome', 'data.hoje'],
    bodyHtml:
      '<h1>Resumo Clínico (Demonstrativo)</h1><p><strong>Paciente:</strong> {{paciente.nome}} ({{paciente.idade}}) | <strong>Responsável legal:</strong> {{responsavel_legal.nome}}</p><p><strong>Plano vinculado:</strong> {{plano.titulo}}</p><h2>Síntese Revisada</h2><p>[Redigir síntese clara e compreensível ao paciente/responsável].</p>',
  },
  {
    idSuffix: 'clin-personalizado',
    familySuffix: 'fam-clin-personalizado',
    name: 'Documento Clínico Personalizado',
    category: 'clinical_document',
    subtype: 'documento_personalizado',
    specialty: 'Clínica Geral',
    description: 'Estrutura livre com cabeçalho, rodapé e campos dinâmicos.',
    requiredFields: ['paciente.nome', 'profissional.nome', 'data.hoje'],
    bodyHtml:
      '<h1>Documento Personalizado (Demonstrativo)</h1><p><strong>Paciente:</strong> {{paciente.nome}} | <strong>Profissional:</strong> {{profissional.nome}} | <strong>Data:</strong> {{data.hoje}}</p><p>[Escrever o conteúdo personalizado aqui].</p>',
  },

  // =========================================================================
  // v0.12.3 — CONTRATOS DE PRESTAÇÃO DE SERVIÇOS (MODELOS ILUSTRATIVOS)
  // =========================================================================
  {
    idSuffix: 'ctr-servicos-medicos',
    familySuffix: 'fam-ctr-servicos-medicos',
    name: 'Contrato Ilustrativo — Prestação de Serviços Médicos',
    category: 'service_agreement',
    subtype: 'contrato_servicos_medicos',
    specialty: 'Pediatria',
    description: 'Minuta ilustrativa substituível por texto jurídico próprio. Não possui validade jurídica homologada.',
    requiredFields: ['paciente.nome', 'prestador.nome', 'local_atendimento.nome', 'contrato.valor_total'],
    bodyHtml:
      '<h1 data-align="center">Contrato de Prestação de Serviços Médicos (Minuta Ilustrativa)</h1><p><em>Aviso: minuta exclusivamente ilustrativa e demonstrativa, substituível pelo texto jurídico próprio da clínica/profissional.</em></p><h2>1. Identificação das Partes</h2><p><strong>Prestador de Serviços:</strong> {{prestador.nome}} | <strong>Local físico de atendimento:</strong> {{local_atendimento.nome}} (Titular do local: {{local_atendimento.proprietario}}).</p><p><strong>Paciente:</strong> {{paciente.nome}} (Código: {{paciente.codigo}})</p><p><strong>Responsável Legal:</strong> {{responsavel_legal.nome}} | <strong>Responsável Financeiro:</strong> {{responsavel_financeiro.nome}}</p><h2>2. Objeto e Vigência</h2><p>O objeto deste contrato compreende os procedimentos aceitos vinculados ao plano <strong>{{plano.titulo}}</strong> (Orçamento: {{orcamento.codigo}}), com vigência {{contrato.vigencia}}.</p><h2>3. Valores e Condições de Pagamento</h2><p>Valor total contratado: <strong>{{contrato.valor_total}}</strong> (Desconto: {{contrato.desconto}}). Condições: {{contrato.condicoes_pagamento}}.</p>',
  },
  {
    idSuffix: 'ctr-odontologico',
    familySuffix: 'fam-ctr-odontologico',
    name: 'Contrato Ilustrativo — Tratamento Odontológico',
    category: 'service_agreement',
    subtype: 'contrato_tratamento_odontologico',
    specialty: 'Odontologia',
    description: 'Minuta ilustrativa para tratamentos odontológicos clínicos e reabilitadores.',
    requiredFields: ['paciente.nome', 'prestador.nome', 'local_atendimento.nome', 'contrato.valor_total'],
    bodyHtml:
      '<h1 data-align="center">Contrato de Tratamento Odontológico (Minuta Ilustrativa)</h1><p><strong>Prestador:</strong> {{prestador.nome}} | <strong>Local físico:</strong> {{local_atendimento.nome}} (Titular: {{local_atendimento.proprietario}}).</p><p><strong>Paciente:</strong> {{paciente.nome}} | <strong>Responsável Financeiro:</strong> {{responsavel_financeiro.nome}}.</p><h2>Objeto Contratado</h2><p>Procedimentos incluídos (Orçamento {{orcamento.codigo}}): {{procedimentos.lista}}.</p><h2>Condições Financeiras</h2><p>Total contratado: <strong>{{contrato.valor_total}}</strong> | Entrada: {{contrato.entrada}} | {{contrato.parcelas}} | {{contrato.condicoes_pagamento}}.</p>',
  },
  {
    idSuffix: 'ctr-implantodontia',
    familySuffix: 'fam-ctr-implantodontia',
    name: 'Contrato Ilustrativo — Implantodontia e Reabilitação',
    category: 'service_agreement',
    subtype: 'contrato_implantodontia',
    specialty: 'Implantodontia',
    description: 'Minuta ilustrativa para planos de implantodontia com etapas cirúrgica e protética.',
    requiredFields: ['paciente.nome', 'prestador.nome', 'orcamento.codigo', 'contrato.valor_total'],
    bodyHtml:
      '<h1 data-align="center">Contrato de Tratamento em Implantodontia (Minuta Ilustrativa)</h1><p><strong>Prestador contratado:</strong> {{prestador.nome}} | <strong>Local de atendimento:</strong> {{local_atendimento.nome}} (Titular: {{local_atendimento.proprietario}}).</p><p><strong>Paciente:</strong> {{paciente.nome}} | <strong>Plano:</strong> {{plano.titulo}} | <strong>Orçamento aceito:</strong> {{orcamento.codigo}}.</p><p><strong>Total contratado:</strong> {{contrato.valor_total}} — {{contrato.condicoes_pagamento}}.</p><p><em>Observação: o termo de consentimento informado clínico é documento separado e independente deste contrato.</em></p>',
  },
  {
    idSuffix: 'ctr-ortodontia',
    familySuffix: 'fam-ctr-ortodontia',
    name: 'Contrato Ilustrativo — Ortodontia',
    category: 'service_agreement',
    subtype: 'contrato_ortodontia',
    specialty: 'Odontologia',
    description: 'Minuta ilustrativa para acompanhamento ortodôntico mensal.',
    requiredFields: ['paciente.nome', 'prestador.nome', 'contrato.valor_total'],
    bodyHtml:
      '<h1 data-align="center">Contrato de Tratamento Ortodôntico (Minuta Ilustrativa)</h1><p><strong>Prestador:</strong> {{prestador.nome}} | <strong>Paciente:</strong> {{paciente.nome}} | <strong>Vigência:</strong> {{contrato.vigencia}}.</p><p><strong>Condições:</strong> {{contrato.valor_total}} — {{contrato.condicoes_pagamento}}.</p>',
  },
  {
    idSuffix: 'ctr-cirurgia',
    familySuffix: 'fam-ctr-cirurgia',
    name: 'Contrato Ilustrativo — Procedimento Cirúrgico',
    category: 'service_agreement',
    subtype: 'contrato_cirurgia',
    specialty: 'Cirurgia Bucomaxilofacial',
    description: 'Minuta ilustrativa para cirurgias ambulatoriais ou bucomaxilofaciais.',
    requiredFields: ['paciente.nome', 'prestador.nome', 'local_atendimento.nome', 'contrato.valor_total'],
    bodyHtml:
      '<h1 data-align="center">Contrato de Prestação de Serviços Cirúrgicos (Minuta Ilustrativa)</h1><p><strong>Cirurgião / Prestador:</strong> {{prestador.nome}} | <strong>Local de realização:</strong> {{local_atendimento.nome}} (Proprietário/gestor do espaço: {{local_atendimento.proprietario}}).</p><p><strong>Paciente:</strong> {{paciente.nome}} | <strong>Total contratado:</strong> {{contrato.valor_total}}.</p><p><em>O consentimento informado cirúrgico é coletado em instrumento clínico separado.</em></p>',
  },
  {
    idSuffix: 'ctr-multidisciplinar',
    familySuffix: 'fam-ctr-multidisciplinar',
    name: 'Contrato Ilustrativo — Plano Multidisciplinar',
    category: 'service_agreement',
    subtype: 'contrato_multidisciplinar',
    specialty: 'Clínica Geral',
    description: 'Minuta ilustrativa para atendimento envolvendo mais de uma especialidade.',
    requiredFields: ['paciente.nome', 'prestador.nome', 'contrato.valor_total'],
    bodyHtml:
      '<h1 data-align="center">Contrato de Acompanhamento Multidisciplinar (Minuta Ilustrativa)</h1><p><strong>Organização / Prestador:</strong> {{prestador.nome}} | <strong>Paciente:</strong> {{paciente.nome}} | <strong>Plano:</strong> {{plano.titulo}}.</p><p><strong>Valores e pagamento:</strong> {{contrato.valor_total}} — {{contrato.condicoes_pagamento}}.</p>',
  },
  {
    idSuffix: 'ctr-aditivo',
    familySuffix: 'fam-ctr-aditivo',
    name: 'Aditivo Contratual (Minuta Ilustrativa)',
    category: 'service_agreement',
    subtype: 'aditivo_contratual',
    specialty: 'Clínica Geral',
    description: 'Aditivo vinculado a contrato finalizado preservando integralmente o documento original.',
    requiredFields: ['paciente.nome', 'prestador.nome', 'data.hoje'],
    bodyHtml:
      '<h1 data-align="center">Aditivo Contratual (Minuta Ilustrativa)</h1><p>Pelo presente aditivo demonstrativo celebrado em {{data.hoje}}, <strong>{{prestador.nome}}</strong> e <strong>{{paciente.nome}}</strong> (Resp. Financeiro: {{responsavel_financeiro.nome}}) ajustam o escopo ou condições descritas abaixo, preservando o contrato original imutável.</p><p><strong>Alterações acordadas:</strong> [Descrever itens adicionados, removidos ou ajustados].</p>',
  },
  {
    idSuffix: 'ctr-renegociacao',
    familySuffix: 'fam-ctr-renegociacao',
    name: 'Termo de Renegociação Financeira (Minuta Ilustrativa)',
    category: 'service_agreement',
    subtype: 'termo_renegociacao',
    specialty: 'Clínica Geral',
    description: 'Registro documental de renegociação de prazos/parcelas (não altera automaticamente títulos financeiros).',
    requiredFields: ['paciente.nome', 'prestador.nome', 'contrato.valor_total', 'data.hoje'],
    bodyHtml:
      '<h1 data-align="center">Termo de Renegociação de Condições (Minuta Ilustrativa)</h1><p>Em {{data.hoje}}, as partes {{prestador.nome}} e {{paciente.nome}} (Resp. Financeiro: {{responsavel_financeiro.nome}}) formalizam a renegociação documental das condições: {{contrato.condicoes_pagamento}} (Total renegociado: {{contrato.valor_total}}).</p>',
  },
  {
    idSuffix: 'ctr-distrato',
    familySuffix: 'fam-ctr-distrato',
    name: 'Termo de Distrato / Encerramento (Minuta Ilustrativa)',
    category: 'service_agreement',
    subtype: 'termo_distrato',
    specialty: 'Clínica Geral',
    description: 'Minuta ilustrativa para encerramento de prestação de serviços.',
    requiredFields: ['paciente.nome', 'prestador.nome', 'data.hoje'],
    bodyHtml:
      '<h1 data-align="center">Termo de Encerramento / Distrato (Minuta Ilustrativa)</h1><p>Em {{data.hoje}}, {{prestador.nome}} e {{paciente.nome}} registram o encerramento do contrato vinculado ao plano {{plano.titulo}}, conforme condições e acertos descritos abaixo.</p><p>[Descrever etapas já concluídas e acerto acordado entre as partes].</p>',
  },

  // =========================================================================
  // v0.12.4 — CONSENTIMENTO INFORMADO E AUTORIZAÇÕES INDEPENDENTES
  // =========================================================================
  {
    idSuffix: 'cons-odontologico',
    familySuffix: 'fam-cons-odontologico',
    name: 'TCLE — Procedimento Odontológico (Editável)',
    category: 'informed_consent',
    subtype: 'consentimento_odontologico',
    specialty: 'Odontologia',
    description: 'Termo de consentimento informado clínico estruturado. Riscos e condutas exigem revisão manual.',
    requiredFields: ['paciente.nome', 'profissional.nome', 'profissional.registro', 'data.hoje'],
    bodyHtml: '<p>Estrutura gerada a partir das seções de consentimento revisadas pelo profissional.</p>',
    consentSections: BLANK_CONSENT_SECTIONS('Procedimento odontológico'),
  },
  {
    idSuffix: 'cons-implante',
    familySuffix: 'fam-cons-implante',
    name: 'TCLE — Instalação de Implante Dentário (Editável)',
    category: 'informed_consent',
    subtype: 'consentimento_implante',
    specialty: 'Implantodontia',
    description: 'Consentimento clínico específico para instalação de implantes.',
    requiredFields: ['paciente.nome', 'profissional.nome', 'profissional.registro', 'data.hoje'],
    bodyHtml: '<p>Estrutura gerada a partir das seções de consentimento revisadas pelo profissional.</p>',
    consentSections: BLANK_CONSENT_SECTIONS('Instalação de implante osseointegrável'),
  },
  {
    idSuffix: 'cons-enxerto',
    familySuffix: 'fam-cons-enxerto',
    name: 'TCLE — Enxerto Ósseo (Editável)',
    category: 'informed_consent',
    subtype: 'consentimento_enxerto_osseo',
    specialty: 'Implantodontia',
    description: 'Consentimento clínico específico para reconstrução ou enxerto ósseo.',
    requiredFields: ['paciente.nome', 'profissional.nome', 'profissional.registro', 'data.hoje'],
    bodyHtml: '<p>Estrutura gerada a partir das seções de consentimento revisadas pelo profissional.</p>',
    consentSections: BLANK_CONSENT_SECTIONS('Enxerto ósseo / reconstrução alveolar'),
  },
  {
    idSuffix: 'cons-extracao',
    familySuffix: 'fam-cons-extracao',
    name: 'TCLE — Extração Dentária (Editável)',
    category: 'informed_consent',
    subtype: 'consentimento_extracao',
    specialty: 'Odontologia',
    description: 'Consentimento clínico específico para exodontia.',
    requiredFields: ['paciente.nome', 'profissional.nome', 'profissional.registro', 'data.hoje'],
    bodyHtml: '<p>Estrutura gerada a partir das seções de consentimento revisadas pelo profissional.</p>',
    consentSections: BLANK_CONSENT_SECTIONS('Extração dentária (exodontia)'),
  },
  {
    idSuffix: 'cons-terceiro-molar',
    familySuffix: 'fam-cons-terceiro-molar',
    name: 'TCLE — Cirurgia de Terceiro Molar (Editável)',
    category: 'informed_consent',
    subtype: 'consentimento_terceiro_molar',
    specialty: 'Cirurgia Bucomaxilofacial',
    description: 'Consentimento clínico específico para cirurgia de terceiros molares.',
    requiredFields: ['paciente.nome', 'profissional.nome', 'profissional.registro', 'data.hoje'],
    bodyHtml: '<p>Estrutura gerada a partir das seções de consentimento revisadas pelo profissional.</p>',
    consentSections: BLANK_CONSENT_SECTIONS('Cirurgia de terceiro molar'),
  },
  {
    idSuffix: 'cons-bucomaxilo',
    familySuffix: 'fam-cons-bucomaxilo',
    name: 'TCLE — Cirurgia Bucomaxilofacial (Editável)',
    category: 'informed_consent',
    subtype: 'consentimento_bucomaxilofacial',
    specialty: 'Cirurgia Bucomaxilofacial',
    description: 'Consentimento clínico para procedimentos de cirurgia e traumatologia bucomaxilofacial.',
    requiredFields: ['paciente.nome', 'profissional.nome', 'profissional.registro', 'data.hoje'],
    bodyHtml: '<p>Estrutura gerada a partir das seções de consentimento revisadas pelo profissional.</p>',
    consentSections: BLANK_CONSENT_SECTIONS('Procedimento cirúrgico bucomaxilofacial'),
  },
  {
    idSuffix: 'cons-dtm',
    familySuffix: 'fam-cons-dtm',
    name: 'TCLE — Tratamento de DTM e Dor Orofacial (Editável)',
    category: 'informed_consent',
    subtype: 'consentimento_dtm',
    specialty: 'Odontologia',
    description: 'Consentimento clínico para abordagem de disfunção temporomandibular.',
    requiredFields: ['paciente.nome', 'profissional.nome', 'profissional.registro', 'data.hoje'],
    bodyHtml: '<p>Estrutura gerada a partir das seções de consentimento revisadas pelo profissional.</p>',
    consentSections: BLANK_CONSENT_SECTIONS('Tratamento de DTM / dor orofacial'),
  },
  {
    idSuffix: 'cons-medico',
    familySuffix: 'fam-cons-medico',
    name: 'TCLE — Procedimento Médico (Editável)',
    category: 'informed_consent',
    subtype: 'consentimento_medico',
    specialty: 'Clínica Geral',
    description: 'Consentimento informado clínico geral para procedimentos médicos.',
    requiredFields: ['paciente.nome', 'profissional.nome', 'profissional.registro', 'data.hoje'],
    bodyHtml: '<p>Estrutura gerada a partir das seções de consentimento revisadas pelo profissional.</p>',
    consentSections: BLANK_CONSENT_SECTIONS('Procedimento médico proposto'),
  },
  {
    idSuffix: 'cons-pediatrico',
    familySuffix: 'fam-cons-pediatrico',
    name: 'TCLE — Atendimento / Procedimento Pediátrico (Editável)',
    category: 'informed_consent',
    subtype: 'consentimento_pediatrico',
    specialty: 'Pediatria',
    description: 'Consentimento informado clínico com identificação destacada do responsável legal.',
    requiredFields: ['paciente.nome', 'responsavel_legal.nome', 'profissional.nome', 'data.hoje'],
    bodyHtml: '<p>Estrutura gerada a partir das seções de consentimento revisadas pelo profissional.</p>',
    consentSections: BLANK_CONSENT_SECTIONS('Procedimento pediátrico com ciência do responsável legal'),
  },
  {
    idSuffix: 'cons-personalizado',
    familySuffix: 'fam-cons-personalizado',
    name: 'TCLE — Procedimento Personalizado',
    category: 'informed_consent',
    subtype: 'consentimento_personalizado',
    specialty: 'Clínica Geral',
    description: 'Consentimento informado personalizável para qualquer especialidade registrada.',
    requiredFields: ['paciente.nome', 'profissional.nome', 'data.hoje'],
    bodyHtml: '<p>Estrutura gerada a partir das seções de consentimento revisadas pelo profissional.</p>',
    consentSections: BLANK_CONSENT_SECTIONS('Procedimento personalizado'),
  },
  // Autorizações estritamente independentes (nunca mescladas ao TCLE clínico)
  {
    idSuffix: 'auth-uso-imagem',
    familySuffix: 'fam-auth-uso-imagem',
    name: 'Autorização Independente de Uso de Imagem',
    category: 'image_use_authorization',
    subtype: 'autorizacao_uso_imagem',
    specialty: 'Clínica Geral',
    description:
      'Autorização opcional e totalmente separada do consentimento clínico, com granularidade por finalidade e revogação independente.',
    requiredFields: ['paciente.nome', 'clinica.nome', 'data.hoje'],
    bodyHtml: '<p>Autorização independente de uso de imagem com finalidades discriminadas.</p>',
    consentSections: {
      proposedProcedure: 'Registro fotográfico / audiovisual com finalidades discriminadas separadamente',
      objectives: 'Definir explicitamente se há ou não autorização para prontuário interno, ensino científico ou comunicação institucional.',
      expectedBenefits: 'Documentação clínica evolutiva e transparência sobre o uso de imagens.',
      disclosedRisks: '[Informar alcance da autorização concedida e limitações de retirada em materiais já publicados, quando aplicável]',
      alternatives: 'A recusa total ou parcial de uso de imagem não prejudica o atendimento clínico.',
      limitations: 'Válida apenas para as finalidades expressamente assinaladas.',
      instructions: 'Esta autorização é independente e pode ser revogada separadamente a qualquer momento.',
      signaturePlaceholders:
        'Paciente / Responsável legal: ______________________________ | Unidade ({{clinica.nome}}) | Data: {{data.hoje}}',
    },
  },
  {
    idSuffix: 'auth-administrativa',
    familySuffix: 'fam-auth-administrativa',
    name: 'Autorização Administrativa Independente',
    category: 'administrative_authorization',
    subtype: 'autorizacao_administrativa',
    specialty: 'Clínica Geral',
    description: 'Autorização administrativa separada (ex.: retirada de exames por terceiros ou acompanhamento administrativo).',
    requiredFields: ['paciente.nome', 'clinica.nome', 'data.hoje'],
    bodyHtml: '<p>Autorização administrativa independente.</p>',
    consentSections: {
      proposedProcedure: '[Descrever escopo administrativo específico autorizado]',
      objectives: 'Formalizar autorização administrativa específica sem vinculação ao consentimento clínico.',
      expectedBenefits: 'Organização operacional e clareza documental.',
      disclosedRisks: '[Informar eventuais cuidados de confidencialidade envolvidos na autorização administrativa]',
      alternatives: 'O paciente pode optar por realizar o ato pessoalmente sem autorizar terceiros.',
      limitations: 'Restrita ao escopo e prazo definidos.',
      instructions: 'Revogável separadamente a qualquer momento.',
      signaturePlaceholders: 'Paciente / Responsável: ______________________________ | Data: {{data.hoje}}',
    },
  },
  {
    idSuffix: 'auth-comunicacao',
    familySuffix: 'fam-auth-comunicacao',
    name: 'Termo de Preferências de Comunicação',
    category: 'communication_preference',
    subtype: 'preferencia_comunicacao',
    specialty: 'Clínica Geral',
    description: 'Registro independente de canais e finalidades de comunicação desejadas pelo paciente.',
    requiredFields: ['paciente.nome', 'clinica.nome', 'data.hoje'],
    bodyHtml: '<p>Preferências independentes de comunicação do paciente.</p>',
    consentSections: {
      proposedProcedure: 'Definição de canais autorizados para lembretes de agenda, pós-atendimento e comunicações institucionais',
      objectives: 'Respeitar os canais escolhidos pelo paciente.',
      expectedBenefits: 'Facilidade de confirmação de consultas e acompanhamento.',
      disclosedRisks: '[Informar cuidados básicos ao receber lembretes em dispositivos compartilhados]',
      alternatives: 'O paciente pode recusar comunicações promocionais mantendo apenas contatos essenciais de agenda.',
      limitations: 'Ambiente demonstrativo sem envio real de mensagens.',
      instructions: 'Pode ser alterado ou revogado separadamente a qualquer momento.',
      signaturePlaceholders: 'Paciente / Responsável: ______________________________ | Data: {{data.hoje}}',
    },
  },
  {
    idSuffix: 'auth-tratamento-dados',
    familySuffix: 'fam-auth-tratamento-dados',
    name: 'Autorização de Tratamento de Dados (Demonstrativo)',
    category: 'data_processing_authorization',
    subtype: 'autorizacao_tratamento_dados',
    specialty: 'Clínica Geral',
    description: 'Registro demonstrativo separado sobre finalidades específicas de tratamento de dados (não substitui assessoria jurídica LGPD).',
    requiredFields: ['paciente.nome', 'organizacao.nome', 'data.hoje'],
    bodyHtml: '<p>Autorização demonstrativa separada sobre tratamento de dados.</p>',
    consentSections: {
      proposedProcedure: 'Esclarecimento demonstrativo sobre finalidades específicas de tratamento de dados',
      objectives: 'Separar escolhas de tratamento de dados do consentimento clínico e do contrato.',
      expectedBenefits: 'Transparência demonstrativa sobre preferências registradas.',
      disclosedRisks: '[Aviso: este protótipo armazena dados fictícios em LocalStorage e não possui homologação LGPD de produção]',
      alternatives: 'O titular pode recusar finalidades opcionais sem prejuízo ao atendimento.',
      limitations: 'Uso exclusivamente demonstrativo com dados sintéticos.',
      instructions: 'Revogável separadamente a qualquer momento.',
      signaturePlaceholders: 'Titular / Responsável: ______________________________ | Data: {{data.hoje}}',
    },
  },
];

export function createDocumentTemplatesSeed(params: {
  organizationId: string;
  clinicId: string;
  createdAt?: string;
}): DocumentTemplate[] {
  const now = params.createdAt ?? new Date().toISOString();
  return TEMPLATE_SPECS.map((spec) => ({
    id: `tpl-doc-${spec.idSuffix}`,
    templateFamilyId: `tpl-${spec.familySuffix}`,
    versionNumber: 1,
    organizationId: params.organizationId,
    clinicId: params.clinicId,
    specialty: spec.specialty,
    name: spec.name,
    category: spec.category,
    subtype: spec.subtype,
    description: spec.description,
    isIllustrative: true,
    active: true,
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: spec.bodyHtml,
    footerHtml: DEFAULT_FOOTER_HTML,
    showOrganizationLogo: true,
    logoLabel: BRAND_CONFIG.demoLabel,
    requiredFields: [...spec.requiredFields],
    ...(spec.consentSections ? { consentSections: { ...spec.consentSections } } : {}),
    createdByName: 'Sistema Demonstrativo',
    createdAt: now,
    updatedAt: now,
  }));
}
