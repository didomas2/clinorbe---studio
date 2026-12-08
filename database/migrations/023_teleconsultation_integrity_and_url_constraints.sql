-- ============================================================================
-- CLINORBE — MIGRAÇÃO 023: INTEGRIDADE DE TELECONSULTA E SEGURANÇA DE URL
-- Pacote: HT-DEV-CZ-EST-001 (v0.12.30) — HT-TEC-CZ-001 + HT-TEC-CZ-002
-- ============================================================================
-- Regras de governança:
-- - Nunca altera nem reescreve migrações históricas (001 a 022).
-- - Idempotente e segura para bases com registros históricos/cancelados legados.
-- - Constraints adicionadas com `NOT VALID` para preservar registros históricos
--   preexistentes sem interromper a aplicação da migração, enquanto TODOS os
--   novos INSERTs e UPDATEs passam a ser validados imediatamente pelo PostgreSQL.
-- - NÃO executada em infraestrutura remota neste ambiente.
--
-- COMPATIBILIDADE COM REGISTROS LEGADOS E PROCEDIMENTO OPCIONAL DE VALIDAÇÃO:
-- 1. Antes de validar registros legados em produção, execute consulta somente leitura:
--      SELECT id, organization_id, type, modality, status, teleconsultation_json
--      FROM appointments
--      WHERE (type = 'teleconsulta' AND modality = 'presencial')
--         OR (type = 'cirurgia' AND modality = 'teleconsulta')
--         OR (modality = 'presencial' AND teleconsultation_json IS NOT NULL)
--         OR (
--           modality = 'teleconsulta'
--           AND status IN ('agendado', 'confirmado', 'em_atendimento')
--           AND (
--             teleconsultation_json IS NULL
--             OR jsonb_typeof(teleconsultation_json) <> 'object'
--             OR COALESCE(teleconsultation_json->>'meetingUrl', '') = ''
--           )
--         );
-- 2. Após saneamento administrativo de eventuais linhas legadas apontadas acima,
--    pode-se executar fora de horário de pico (usa lock SHARE UPDATE EXCLUSIVE):
--      ALTER TABLE appointments VALIDATE CONSTRAINT chk_appointments_type_modality_consistency;
--      ALTER TABLE appointments VALIDATE CONSTRAINT chk_appointments_teleconsultation_integrity_v2;
--
-- RISCOS CONHECIDOS DA MIGRAÇÃO:
-- - `ADD CONSTRAINT ... NOT VALID` adquire lock breve `SHARE ROW EXCLUSIVE` em
--   `appointments` (sem varredura completa da tabela).
-- - Versões anteriores da aplicação que gravassem `type = 'teleconsulta'` com
--   `modality = 'presencial'`, ou `cirurgia` com `modality = 'teleconsulta'`, ou
--   URLs locais/IPs literais/credenciais serão rejeitadas com erro de constraint.
--
-- PROCEDIMENTO DE ROLLBACK (caso necessário reverter apenas esta migração):
--   BEGIN;
--   ALTER TABLE appointments
--     DROP CONSTRAINT IF EXISTS chk_appointments_teleconsultation_integrity_v2,
--     DROP CONSTRAINT IF EXISTS chk_appointments_type_modality_consistency;
--   COMMIT;
-- ============================================================================

BEGIN;

-- 1. Consistência estrita entre tipo, modalidade e presença de metadados de teleconsulta
ALTER TABLE appointments
  DROP CONSTRAINT IF EXISTS chk_appointments_type_modality_consistency;

ALTER TABLE appointments
  ADD CONSTRAINT chk_appointments_type_modality_consistency CHECK (
    NOT (type = 'teleconsulta' AND modality = 'presencial')
    AND NOT (type = 'cirurgia' AND modality = 'teleconsulta')
    AND NOT (modality = 'presencial' AND teleconsultation_json IS NOT NULL)
  ) NOT VALID;

-- 2. Integridade de metadados e segurança de URL HTTPS externa (HT-TEC-CZ-001 / HT-TEC-CZ-002)
-- - Teleconsultas ativas (agendado, confirmado, em_atendimento) exigem objeto JSON válido,
--   URL HTTPS externa (sem credenciais, espaços, barra invertida, IP literal, host local
--   ou Punycode xn--) e nome do responsável quando guardianParticipation = true.
-- - Registros históricos ou cancelados (concluido, cancelado, nao_compareceu) podem
--   preservar teleconsultation_json IS NULL; porém, se houver meetingUrl preenchida,
--   ela deve obedecer às mesmas regras de segurança HTTPS externa.
ALTER TABLE appointments
  DROP CONSTRAINT IF EXISTS chk_appointments_teleconsultation_integrity_v2;

ALTER TABLE appointments
  ADD CONSTRAINT chk_appointments_teleconsultation_integrity_v2 CHECK (
    (
      modality = 'presencial'
      AND teleconsultation_json IS NULL
    )
    OR (
      modality = 'teleconsulta'
      AND (
        (
          status IN ('concluido', 'cancelado', 'nao_compareceu')
          AND (
            teleconsultation_json IS NULL
            OR (
              jsonb_typeof(teleconsultation_json) = 'object'
              AND (
                trim(COALESCE(teleconsultation_json->>'meetingUrl', '')) = ''
                OR (
                  length(trim(teleconsultation_json->>'meetingUrl')) BETWEEN 12 AND 500
                  AND (teleconsultation_json->>'meetingUrl') !~ '[[:space:][:cntrl:]\\]'
                  AND (teleconsultation_json->>'meetingUrl') ~* '^https://[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z]{2,63}(?::[0-9]{1,5})?(?:[/?#].*)?$'
                  AND (teleconsultation_json->>'meetingUrl') !~* '^https://[^/?#]*\.(localhost|local|localdomain|internal|lan|home|arpa|corp|intranet|invalid)(?::[0-9]{1,5})?(?:[/?#]|$)'
                  AND (teleconsultation_json->>'meetingUrl') !~* '^https://(?:[^/?#]*\.)?xn--'
                )
              )
            )
          )
        )
        OR (
          status IN ('agendado', 'confirmado', 'em_atendimento')
          AND teleconsultation_json IS NOT NULL
          AND jsonb_typeof(teleconsultation_json) = 'object'
          AND teleconsultation_json ? 'meetingUrl'
          AND length(trim(COALESCE(teleconsultation_json->>'meetingUrl', ''))) BETWEEN 12 AND 500
          AND (teleconsultation_json->>'meetingUrl') !~ '[[:space:][:cntrl:]\\]'
          AND (teleconsultation_json->>'meetingUrl') ~* '^https://[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z]{2,63}(?::[0-9]{1,5})?(?:[/?#].*)?$'
          AND (teleconsultation_json->>'meetingUrl') !~* '^https://[^/?#]*\.(localhost|local|localdomain|internal|lan|home|arpa|corp|intranet|invalid)(?::[0-9]{1,5})?(?:[/?#]|$)'
          AND (teleconsultation_json->>'meetingUrl') !~* '^https://(?:[^/?#]*\.)?xn--'
          AND (
            COALESCE(teleconsultation_json->>'guardianParticipation', 'false') <> 'true'
            OR length(trim(COALESCE(teleconsultation_json->>'guardianName', ''))) > 0
          )
        )
      )
    )
  ) NOT VALID;

COMMIT;
