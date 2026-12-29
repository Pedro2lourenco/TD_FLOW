-- ============================================================================
-- FlowSync - Script de Princípio do Menor Privilégio (PostgreSQL)
-- Execute como administrador do banco após aplicar as migrations do Prisma.
-- Depois, a DATABASE_URL da API usa flowsync_app. O usuário dono fica só para db:push e db:seed.
-- ============================================================================

-- 1. ANTES deste script, crie a role da aplicação, com uma senha forte só de letras e números:
--    CREATE ROLE flowsync_app LOGIN PASSWORD 'SUBSTITUA_POR_SENHA_FORTE';
--    No Neon, use o SQL Editor: uma role criada pela tela "Roles" entra em neon_superuser e ignora as restrições abaixo.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'flowsync_app') THEN
    RAISE EXCEPTION 'A role flowsync_app não existe. Execute primeiro o CREATE ROLE do passo 1.';
  END IF;
  IF pg_has_role('flowsync_app', 'pg_write_all_data', 'MEMBER') THEN
    RAISE EXCEPTION 'A role flowsync_app tem acesso de administrador. Apague-a e recrie com o CREATE ROLE do passo 1.';
  END IF;
END $$;

-- 2. Revogue permissões amplas do schema public
REVOKE CREATE ON SCHEMA public FROM PUBLIC;

-- 3. Conceda apenas acesso ao schema e operações DML estritamente necessárias
GRANT USAGE ON SCHEMA public TO flowsync_app;

-- Usuários e atividades: sem DELETE. O app não os apaga, e apagar uma atividade levaria junto
-- os logs de auditoria dela (ON DELETE CASCADE).
GRANT SELECT, INSERT, UPDATE ON TABLE public.usuarios TO flowsync_app;
GRANT SELECT, INSERT, UPDATE ON TABLE public.atividades TO flowsync_app;
REVOKE DELETE ON TABLE public.usuarios, public.atividades FROM flowsync_app;
-- Participantes alocados
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.atividade_participantes TO flowsync_app;
-- Códigos de cadastro (criados, marcados como usados e com tentativas incrementadas)
GRANT SELECT, INSERT, UPDATE ON TABLE public.tokens_cadastro TO flowsync_app;
-- Apontamentos de horas (criados, atualizados com o estado de sincronização com o Artia e apagados)
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.apontamentos_horas TO flowsync_app;
-- Painéis e chamados pendentes de validação/produção
GRANT SELECT, INSERT, UPDATE ON TABLE public.paineis TO flowsync_app;
GRANT SELECT, INSERT, UPDATE ON TABLE public.painel_pendencias TO flowsync_app;

-- Tabelas de auditoria e conectividade IMUTÁVEIS: apenas SELECT e INSERT (sem UPDATE nem DELETE)
GRANT SELECT, INSERT ON TABLE public.atividade_logs TO flowsync_app;
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.atividade_logs FROM flowsync_app;
GRANT SELECT, INSERT ON TABLE public.conectividade_logs TO flowsync_app;
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.conectividade_logs FROM flowsync_app;
GRANT SELECT, INSERT ON TABLE public.painel_logs TO flowsync_app;
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.painel_logs FROM flowsync_app;

-- Garante que futuras tabelas não recebam permissões indevidas automaticamente
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE ALL ON TABLES FROM flowsync_app;
