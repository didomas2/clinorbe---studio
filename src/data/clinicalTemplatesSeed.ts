import { generateUuid } from '@/src/lib/uuid';
import {
  ClinicalTemplate,
  ClinicalTemplateCategory,
  ClinicalTemplateField,
  ClinicalTemplateFieldType,
  ClinicalTemplateSection,
  ClinicalTemplateTargetKind,
} from '@/src/types/models';

interface FieldBlueprint {
  key: string;
  label: string;
  type: ClinicalTemplateFieldType;
  required?: boolean;
  placeholder?: string;
  helpText?: string;
  options?: string[];
  optionalByAgeGroup?: boolean;
}

interface SectionBlueprint {
  title: string;
  description?: string;
  fields: FieldBlueprint[];
}

interface TemplateBlueprint {
  code: string;
  name: string;
  category: ClinicalTemplateCategory;
  targetKind: ClinicalTemplateTargetKind;
  specialtyHint: string;
  description: string;
  professionalResponsibilityNotice?: string;
  sections: SectionBlueprint[];
}

function buildSections(sections: SectionBlueprint[]): ClinicalTemplateSection[] {
  return sections.map((sec, sIdx) => ({
    id: generateUuid(),
    title: sec.title,
    description: sec.description,
    order: sIdx + 1,
    fields: sec.fields.map(
      (f, fIdx): ClinicalTemplateField => ({
        id: generateUuid(),
        key: f.key,
        label: f.label,
        type: f.type,
        required: Boolean(f.required),
        placeholder: f.placeholder,
        helpText: f.helpText,
        options: f.options,
        order: fIdx + 1,
        optionalByAgeGroup: f.optionalByAgeGroup,
      })
    ),
  }));
}

export function createInitialClinicalTemplates(
  organizationId: string,
  clinicId: string,
  nowIso: string
): ClinicalTemplate[] {
  const blueprints: TemplateBlueprint[] = [
    {
      code: 'ANAM-GERAL',
      name: 'Anamnese Geral',
      category: 'geral',
      targetKind: 'anamnese',
      specialtyHint: 'Multidisciplinar',
      description:
        'Modelo geral de entrevista clínica para acolhimento inicial em múltiplas especialidades.',
      sections: [
        {
          title: 'Motivo e História Clínica',
          fields: [
            {
              key: 'queixa_principal',
              label: 'Queixa principal',
              type: 'long_text',
              required: true,
              placeholder: 'Descreva o motivo principal referido pelo paciente (dados fictícios)...',
            },
            {
              key: 'historia_condicao_atual',
              label: 'História da condição atual',
              type: 'long_text',
              placeholder: 'Início, duração e evolução dos sintomas relatados...',
            },
            {
              key: 'data_inicio_sintomas',
              label: 'Data aproximada de início',
              type: 'date',
            },
            {
              key: 'intensidade_desconforto',
              label: 'Escala de desconforto referida (0 a 10)',
              type: 'number',
              placeholder: '0 a 10',
            },
          ],
        },
        {
          title: 'Antecedentes e Condições de Atenção',
          fields: [
            {
              key: 'alergias_conhecidas',
              label: 'Possui alergias conhecidas?',
              type: 'yes_no_unknown',
              required: true,
              helpText:
                'Diferencie explicitamente alergia conhecida, negação ou informação desconhecida.',
            },
            {
              key: 'medicamentos_em_uso',
              label: 'Faz uso contínuo de medicamentos?',
              type: 'yes_no_unknown',
              required: true,
            },
            {
              key: 'condicoes_sistemicas',
              label: 'Condições sistêmicas informadas',
              type: 'multi_select',
              options: [
                'Nenhuma informada',
                'Hipertensão arterial',
                'Diabetes mellitus',
                'Asma / Bronquite',
                'Cardiopatia',
                'Distúrbio de coagulação',
                'Outra condição',
              ],
            },
            {
              key: 'observacoes_gerais',
              label: 'Observações clínicas complementares',
              type: 'observations',
            },
          ],
        },
      ],
    },
    {
      code: 'ANAM-ODONTO',
      name: 'Anamnese Odontológica',
      category: 'odontologia',
      targetKind: 'anamnese',
      specialtyHint: 'Odontologia Clínica',
      description:
        'Modelo odontológico completo contemplando história médica, história odontológica e avaliação clínica registrada pelo profissional.',
      professionalResponsibilityNotice:
        'Campos de avaliação clínica, hipóteses e conduta refletem exclusivamente o registro do profissional, sem sugestão automática de diagnósticos ou prescrições.',
      sections: [
        {
          title: 'História Médica',
          fields: [
            {
              key: 'od_queixa_principal',
              label: 'Queixa principal',
              type: 'long_text',
              required: true,
            },
            {
              key: 'od_historia_condicao_atual',
              label: 'História da condição atual',
              type: 'long_text',
            },
            {
              key: 'od_doencas_preexistentes',
              label: 'Doenças preexistentes',
              type: 'yes_no_unknown',
              required: true,
            },
            {
              key: 'od_historico_internacoes',
              label: 'Histórico de internações',
              type: 'yes_no_unknown',
            },
            {
              key: 'od_cirurgias_anteriores',
              label: 'Cirurgias anteriores',
              type: 'yes_no_unknown',
            },
            {
              key: 'od_alergias',
              label: 'Alergias (anestésicos, látex, fármacos)',
              type: 'yes_no_unknown',
              required: true,
            },
            {
              key: 'od_medicamentos',
              label: 'Medicamentos em uso',
              type: 'yes_no_unknown',
              required: true,
            },
            {
              key: 'od_alteracoes_hemorragicas',
              label: 'Histórico de alterações hemorrágicas',
              type: 'yes_no_unknown',
            },
            {
              key: 'od_habitos_vida',
              label: 'Hábitos de vida (tabagismo, etilismo, outros)',
              type: 'short_text',
            },
            {
              key: 'od_historico_familiar',
              label: 'Histórico familiar relevante',
              type: 'long_text',
            },
          ],
        },
        {
          title: 'História Odontológica',
          fields: [
            {
              key: 'od_motivo_consulta',
              label: 'Motivo da consulta',
              type: 'single_select',
              required: true,
              options: [
                'Avaliação inicial / Check-up',
                'Dor ou sensibilidade',
                'Estética / Restauração',
                'Cirurgia / Exodontia',
                'Prótese / Implante',
                'Retorno / Acompanhamento',
              ],
            },
            {
              key: 'od_tratamentos_anteriores',
              label: 'Tratamentos odontológicos anteriores',
              type: 'long_text',
            },
            {
              key: 'od_experiencias_cirurgicas',
              label: 'Experiências cirúrgicas odontológicas anteriores',
              type: 'long_text',
            },
            {
              key: 'od_historico_dor',
              label: 'Histórico de dor',
              type: 'yes_no_unknown',
            },
            {
              key: 'od_sensibilidade_dentaria',
              label: 'Sensibilidade dentária',
              type: 'yes_no_unknown',
            },
            {
              key: 'od_sangramento_gengival',
              label: 'Sangramento gengival',
              type: 'yes_no_unknown',
            },
            {
              key: 'od_bruxismo',
              label: 'Bruxismo',
              type: 'yes_no_unknown',
            },
            {
              key: 'od_habitos_parafuncionais',
              label: 'Hábitos parafuncionais',
              type: 'multi_select',
              options: [
                'Nenhum relatado',
                'Apertamento diurno',
                'Onicofagia',
                'Morder objetos',
                'Respiração bucal',
              ],
            },
            {
              key: 'od_higiene_oral',
              label: 'Higiene oral',
              type: 'short_text',
              placeholder: 'Ex.: Escovação 3x ao dia, uso de fio dental',
            },
            {
              key: 'od_uso_proteses',
              label: 'Uso de próteses',
              type: 'yes_no_unknown',
            },
            {
              key: 'od_historico_implantes',
              label: 'Histórico de implantes',
              type: 'yes_no_unknown',
            },
          ],
        },
        {
          title: 'Avaliação Clínica',
          fields: [
            {
              key: 'od_exame_extraoral',
              label: 'Exame extraoral',
              type: 'long_text',
            },
            {
              key: 'od_exame_intraoral',
              label: 'Exame intraoral',
              type: 'long_text',
            },
            {
              key: 'od_tecidos_moles',
              label: 'Avaliação de tecidos moles',
              type: 'long_text',
            },
            {
              key: 'od_avaliacao_dentaria',
              label: 'Avaliação dentária',
              type: 'long_text',
            },
            {
              key: 'od_avaliacao_periodontal',
              label: 'Avaliação periodontal',
              type: 'long_text',
            },
            {
              key: 'od_avaliacao_oclusal',
              label: 'Avaliação oclusal',
              type: 'long_text',
            },
            {
              key: 'od_avaliacao_atm',
              label: 'Avaliação da ATM',
              type: 'long_text',
            },
            {
              key: 'od_hipoteses_diagnosticas',
              label: 'Hipóteses diagnósticas registradas pelo profissional',
              type: 'long_text',
            },
            {
              key: 'od_diagnosticos',
              label: 'Diagnósticos registrados pelo profissional',
              type: 'long_text',
            },
            {
              key: 'od_conduta',
              label: 'Conduta',
              type: 'observations',
            },
          ],
        },
      ],
    },
    {
      code: 'ANAM-BMF',
      name: 'Ficha de Cirurgia Bucomaxilofacial',
      category: 'bucomaxilofacial',
      targetKind: 'exame_clinico',
      specialtyHint: 'Cirurgia Bucomaxilofacial',
      description:
        'Roteiro clínico completo para avaliação pré-operatória, funcional, neurossensorial e planejamento em cirurgia bucomaxilofacial.',
      professionalResponsibilityNotice:
        'Os achados de imagem, hipóteses e planejamento cirúrgico devem ser descritos exclusivamente pelo profissional. Este ambiente não interpreta imagens automaticamente e não sugere procedimentos ou medicamentos.',
      sections: [
        {
          title: 'História e Antecedentes',
          fields: [
            {
              key: 'bmf_historia_atual',
              label: 'História da condição atual',
              type: 'long_text',
              required: true,
            },
            {
              key: 'bmf_antecedentes_cirurgicos',
              label: 'Antecedentes cirúrgicos',
              type: 'yes_no_unknown',
              required: true,
            },
          ],
        },
        {
          title: 'Exame Físico e Funcional Bucomaxilofacial',
          fields: [
            {
              key: 'bmf_avaliacao_facial',
              label: 'Avaliação facial',
              type: 'long_text',
            },
            {
              key: 'bmf_avaliacao_assimetrias',
              label: 'Avaliação de assimetrias',
              type: 'long_text',
            },
            {
              key: 'bmf_abertura_bucal',
              label: 'Abertura bucal (mm ou descrição clínica)',
              type: 'short_text',
              placeholder: 'Ex.: 42 mm, sem desvios',
            },
            {
              key: 'bmf_avaliacao_funcional',
              label: 'Avaliação funcional',
              type: 'long_text',
            },
            {
              key: 'bmf_neurossensorial',
              label: 'Avaliação neurossensorial',
              type: 'single_select',
              options: [
                'Preservada bilateralmente',
                'Parestesia relatada (detalhar)',
                'Hipoestesia relatada (detalhar)',
                'Disestesia relatada',
                'Não avaliado nesta sessão',
              ],
            },
            {
              key: 'bmf_avaliacao_intraoral',
              label: 'Avaliação intraoral',
              type: 'long_text',
            },
          ],
        },
        {
          title: 'Exames, Planejamento Cirúrgico e Conduta',
          fields: [
            {
              key: 'bmf_exames_complementares',
              label: 'Exames complementares',
              type: 'multi_select',
              options: [
                'Radiografia panorâmica',
                'Tomografia computadorizada (TCFC)',
                'Exames laboratoriais pré-operatórios',
                'Avaliação cardiológica / risco cirúrgico',
                'Nenhum exame apresentado ainda',
              ],
            },
            {
              key: 'bmf_achados_imagem',
              label: 'Descrição dos achados de imagem (registrada pelo profissional)',
              type: 'long_text',
            },
            {
              key: 'bmf_hipoteses_diagnosticas',
              label: 'Hipóteses diagnósticas',
              type: 'long_text',
            },
            {
              key: 'bmf_planejamento_cirurgico',
              label: 'Planejamento cirúrgico',
              type: 'long_text',
              required: true,
            },
            {
              key: 'bmf_conduta',
              label: 'Conduta',
              type: 'long_text',
            },
            {
              key: 'bmf_orientacoes',
              label: 'Orientações',
              type: 'observations',
            },
          ],
        },
      ],
    },
    {
      code: 'ANAM-IMPLANT',
      name: 'Ficha de Implantodontia',
      category: 'implantodontia',
      targetKind: 'exame_clinico',
      specialtyHint: 'Implantodontia',
      description:
        'Avaliação clínica, análise de sítio implantar, planejamento protético-cirúrgico e preparação estrutural para futura rastreabilidade de implantes.',
      professionalResponsibilityNotice:
        'Avaliação óssea, leitura de exames de imagem e planejamento protético são registros descritivos exclusivos do profissional, sem análise automática.',
      sections: [
        {
          title: 'Região e Condições Locais',
          fields: [
            {
              key: 'imp_regiao_interesse',
              label: 'Região de interesse',
              type: 'short_text',
              required: true,
              placeholder: 'Ex.: Região posterior mandibular esquerda',
            },
            {
              key: 'imp_dentes_ausentes',
              label: 'Dentes ausentes (notação FDI)',
              type: 'short_text',
              required: true,
              placeholder: 'Ex.: 36, 37',
            },
            {
              key: 'imp_historico_perda',
              label: 'Histórico de perda dentária',
              type: 'long_text',
            },
            {
              key: 'imp_condicoes_locais',
              label: 'Condições locais',
              type: 'long_text',
            },
            {
              key: 'imp_tecidos_moles',
              label: 'Avaliação de tecidos moles',
              type: 'long_text',
            },
            {
              key: 'imp_avaliacao_ossea',
              label: 'Avaliação óssea registrada pelo profissional',
              type: 'long_text',
            },
          ],
        },
        {
          title: 'Planejamento Protético e Cirúrgico',
          fields: [
            {
              key: 'imp_exames_imagem',
              label: 'Exames de imagem',
              type: 'multi_select',
              options: [
                'Radiografia panorâmica',
                'Tomografia computadorizada de feixe cônico',
                'Radiografia periapical',
                'Escaneamento intraoral',
                'Ainda não apresentado',
              ],
            },
            {
              key: 'imp_planejamento_protetico',
              label: 'Planejamento protético',
              type: 'long_text',
            },
            {
              key: 'imp_planejamento_implantes',
              label: 'Planejamento de implantes',
              type: 'long_text',
            },
            {
              key: 'imp_procedimentos_complementares',
              label: 'Necessidade de procedimentos complementares quando registrada',
              type: 'yes_no_unknown',
            },
            {
              key: 'imp_observacoes',
              label: 'Observações clínicas',
              type: 'observations',
            },
          ],
        },
      ],
    },
    {
      code: 'ANAM-MEDICA',
      name: 'Anamnese e Consulta Médica',
      category: 'medica',
      targetKind: 'anamnese',
      specialtyHint: 'Clínica Médica',
      description:
        'Roteiro clínico médico completo com história, revisão de sistemas, exame físico, hipóteses diagnósticas, conduta e programação de retorno.',
      professionalResponsibilityNotice:
        'Hipóteses diagnósticas, diagnósticos, conduta e retorno são registros exclusivos do médico responsável, sem sugestão automática neste ambiente.',
      sections: [
        {
          title: 'Queixa e História Clínica',
          fields: [
            {
              key: 'med_queixa_principal',
              label: 'Queixa principal',
              type: 'long_text',
              required: true,
            },
            {
              key: 'med_hda',
              label: 'História da doença atual (HDA)',
              type: 'long_text',
              required: true,
            },
            {
              key: 'med_antecedentes_pessoais',
              label: 'Antecedentes pessoais',
              type: 'long_text',
            },
            {
              key: 'med_antecedentes_familiares',
              label: 'Antecedentes familiares',
              type: 'long_text',
            },
            {
              key: 'med_historia_social',
              label: 'História social e hábitos de vida',
              type: 'long_text',
            },
          ],
        },
        {
          title: 'Medicações, Alergias e Exame',
          fields: [
            {
              key: 'med_medicamentos',
              label: 'Medicamentos em uso contínuo',
              type: 'yes_no_unknown',
              required: true,
            },
            {
              key: 'med_alergias',
              label: 'Alergias medicamentosas, alimentares ou ambientais',
              type: 'yes_no_unknown',
              required: true,
            },
            {
              key: 'med_revisao_sistemas',
              label: 'Revisão de sistemas',
              type: 'long_text',
            },
            {
              key: 'med_exame_fisico',
              label: 'Exame físico geral e segmentar',
              type: 'long_text',
            },
            {
              key: 'med_exames_complementares',
              label: 'Exames complementares apresentados ou solicitados',
              type: 'long_text',
            },
          ],
        },
        {
          title: 'Hipóteses, Conduta e Retorno',
          fields: [
            {
              key: 'med_hipoteses_diagnosticas',
              label: 'Hipóteses diagnósticas (registro do profissional)',
              type: 'long_text',
            },
            {
              key: 'med_diagnosticos',
              label: 'Diagnósticos registrados pelo profissional',
              type: 'long_text',
            },
            {
              key: 'med_conduta',
              label: 'Conduta adotada',
              type: 'long_text',
              required: true,
            },
            {
              key: 'med_orientacoes',
              label: 'Orientações ao paciente',
              type: 'observations',
            },
            {
              key: 'med_programacao_retorno',
              label: 'Programação de retorno',
              type: 'short_text',
              placeholder: 'Ex.: Retorno em 30 dias com resultados de exames',
            },
          ],
        },
      ],
    },
    {
      code: 'ANAM-PEDIATRIA',
      name: 'Anamnese e Consulta Pediátrica',
      category: 'pediatria',
      targetKind: 'anamnese',
      specialtyHint: 'Pediatria',
      description:
        'Roteiro pediátrico abrangente com responsáveis legais, informante da consulta, histórico gestacional/neonatal, alimentação, vacinação, desenvolvimento e exame físico.',
      professionalResponsibilityNotice:
        'Os dados de responsáveis legais e informante ficam preservados no registro. Campos marcados como opcionais por faixa etária adaptam-se a lactentes, crianças ou adolescentes.',
      sections: [
        {
          title: 'Responsáveis Legais e Motivo da Consulta',
          fields: [
            {
              key: 'ped_responsaveis_legais',
              label: 'Responsáveis legais identificados na consulta',
              type: 'short_text',
              placeholder: 'Ex.: Mãe / Pai / Responsável legal cadastrado',
            },
            {
              key: 'ped_informante',
              label: 'Informante da consulta',
              type: 'short_text',
              required: true,
              placeholder: 'Ex.: Genitora / Pai / Avó (demo)',
            },
            {
              key: 'ped_queixa_motivo',
              label: 'Queixa principal / motivo da consulta',
              type: 'long_text',
              required: true,
            },
          ],
        },
        {
          title: 'História Gestacional, Nascimento e Neonatal',
          fields: [
            {
              key: 'ped_historia_gestacional',
              label: 'História gestacional',
              type: 'long_text',
              optionalByAgeGroup: true,
            },
            {
              key: 'ped_historia_nascimento',
              label: 'História do nascimento (tipo de parto e condições)',
              type: 'long_text',
              optionalByAgeGroup: true,
            },
            {
              key: 'ped_idade_gestacional',
              label: 'Idade gestacional ao nascimento (semanas)',
              type: 'number',
              placeholder: 'Ex.: 39',
              optionalByAgeGroup: true,
            },
            {
              key: 'ped_peso_nascer',
              label: 'Peso ao nascer (gramas)',
              type: 'number',
              placeholder: 'Ex.: 3250',
              optionalByAgeGroup: true,
            },
            {
              key: 'ped_intercorrencias_neonatais',
              label: 'Intercorrências neonatais',
              type: 'yes_no_unknown',
              optionalByAgeGroup: true,
            },
          ],
        },
        {
          title: 'Alimentação, Vacinação, Desenvolvimento e Antecedentes',
          fields: [
            {
              key: 'ped_alimentacao',
              label: 'Alimentação atual',
              type: 'long_text',
            },
            {
              key: 'ped_aleitamento',
              label: 'Aleitamento materno / fórmula (quando aplicável à faixa etária)',
              type: 'short_text',
              optionalByAgeGroup: true,
            },
            {
              key: 'ped_vacinal',
              label: 'História vacinal informada',
              type: 'single_select',
              options: [
                'Em dia conforme relato do responsável',
                'Pendente / Em atualização',
                'Desconhecida',
                'Caderneta não apresentada na consulta',
              ],
            },
            {
              key: 'ped_desenvolvimento',
              label: 'Desenvolvimento neuropsicomotor',
              type: 'long_text',
            },
            {
              key: 'ped_sono',
              label: 'Padrão de sono',
              type: 'short_text',
            },
            {
              key: 'ped_eliminacoes',
              label: 'Eliminações (diurese e hábito intestinal)',
              type: 'short_text',
            },
            {
              key: 'ped_antecedentes_pessoais',
              label: 'Antecedentes pessoais',
              type: 'long_text',
            },
            {
              key: 'ped_antecedentes_familiares',
              label: 'Antecedentes familiares',
              type: 'long_text',
            },
            {
              key: 'ped_escolar',
              label: 'História escolar / creche (opcional conforme faixa etária)',
              type: 'short_text',
              optionalByAgeGroup: true,
            },
          ],
        },
        {
          title: 'Exame Físico, Antropometria e Orientações',
          fields: [
            {
              key: 'ped_exame_fisico',
              label: 'Exame físico pediátrico',
              type: 'long_text',
            },
            {
              key: 'ped_antropometria',
              label: 'Resumo antropométrico da consulta (peso, estatura, perímetro cefálico)',
              type: 'short_text',
              placeholder: 'Consulte também a aba Sinais vitais e antropometria',
            },
            {
              key: 'ped_conduta',
              label: 'Conduta clínica',
              type: 'long_text',
            },
            {
              key: 'ped_orientacoes_responsaveis',
              label: 'Orientações aos responsáveis',
              type: 'observations',
            },
          ],
        },
      ],
    },
    {
      code: 'ANAM-DTM',
      name: 'Anamnese de DTM e Dor Orofacial',
      category: 'dtm',
      targetKind: 'anamnese',
      specialtyHint: 'DTM e Dor Orofacial',
      description:
        'Modelo estruturado para avaliação de disfunções temporomandibulares e dor orofacial, preservando registro neutro e decisão exclusiva do profissional.',
      professionalResponsibilityNotice:
        'Este modelo organiza queixas e antecedentes relatados pelo paciente. O sistema não calcula escores automáticos, não sugere diagnósticos e não recomenda condutas.',
      sections: [
        {
          title: 'Queixa Orofacial e Sintomas Articulares',
          fields: [
            {
              key: 'dtm_queixa_principal',
              label: 'Queixa principal relacionada à dor ou articulação',
              type: 'long_text',
              required: true,
              placeholder: 'Localização, duração e características relatadas pelo paciente...',
            },
            {
              key: 'dtm_localizacao_dor',
              label: 'Regiões referidas pelo paciente',
              type: 'multi_select',
              options: [
                'Nenhuma informada',
                'Região pré-auricular / ATM',
                'Musculatura mastigatória (masseter / temporal)',
                'Cefaleia associada',
                'Região cervical',
                'Dor odontogênica referida',
              ],
            },
            {
              key: 'dtm_ruidos_articulares',
              label: 'Relato de estalos, crepitação ou ruídos na ATM',
              type: 'yes_no_unknown',
            },
            {
              key: 'dtm_limitacao_abertura',
              label: 'Relato de travamento ou limitação de abertura bucal',
              type: 'yes_no_unknown',
            },
            {
              key: 'dtm_habitos_parafuncionais',
              label: 'Hábitos parafuncionais relatados (apertamento, bruxismo, roer unhas)',
              type: 'yes_no_unknown',
            },
            {
              key: 'dtm_qualidade_sono',
              label: 'Relato sobre padrão de sono e fadiga matinal',
              type: 'short_text',
            },
          ],
        },
        {
          title: 'Segurança Clínica e Condições Sistêmicas',
          fields: [
            {
              key: 'dtm_alergias',
              label: 'Alergias conhecidas (fármacos, anestésicos, materiais)',
              type: 'yes_no_unknown',
              required: true,
            },
            {
              key: 'dtm_medicamentos',
              label: 'Medicamentos em uso atual (analgésicos, relaxantes, contínuos)',
              type: 'yes_no_unknown',
              required: true,
            },
            {
              key: 'dtm_condicoes_sistemicas',
              label: 'Condições sistêmicas preexistentes relevantes',
              type: 'yes_no_unknown',
              required: true,
            },
            {
              key: 'dtm_observacoes',
              label: 'Observações clínicas do profissional',
              type: 'observations',
            },
          ],
        },
      ],
    },
  ];

  return blueprints.map((bp) => ({
    id: generateUuid(),
    organizationId,
    clinicId,
    code: bp.code,
    name: bp.name,
    category: bp.category,
    targetKind: bp.targetKind,
    specialtyHint: bp.specialtyHint,
    description: bp.description,
    professionalResponsibilityNotice: bp.professionalResponsibilityNotice,
    version: 1,
    active: true,
    isSystemDefault: true,
    sections: buildSections(bp.sections),
    createdAt: nowIso,
    updatedAt: nowIso,
  }));
}
