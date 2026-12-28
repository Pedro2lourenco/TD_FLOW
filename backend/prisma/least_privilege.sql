-- ============================================================================
-- FlowSync - Script de Princípio do Menor Privilégio (PostgreSQL)
-- Execute como administrador do banco após aplicar as migrations do Prisma.
-- ============================================================================

-- 1. Crie uma role dedicada para a aplicação (substitua a senha antes de executar)
-- CREATE ROLE flowsync_app LOGIN PASSWORD 'SUBSTITUA_POR_SENHA_FORTE';

-- 2. Revogue permissões amplas do schema public
REVOKE CREATE ON SCHEMA public FROM PUBLIC;

-- 3. Conceda apenas acesso ao schema e operações DML estritamente necessárias
GRANT USAGE ON SCHEMA public TO flowsync_app;

-- Tabelas mutáveis: usuarios, atividades e participantes alocados
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.usuarios TO flowsync_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.atividades TO flowsync_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.atividade_participantes TO flowsync_app;
-- Códigos de cadastro (criados, marcados como usados e com tentativas incrementadas)
GRANT SELECT, INSERT, UPDATE ON TABLE public.tokens_cadastro TO flowsync_app;
-- Apontamentos de horas (criados e atualizados com o estado de sincronização com o Artia)
GRANT SELECT, INSERT, UPDATE ON TABLE public.apontamentos_horas TO flowsync_app;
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
