# FlowSync — Arquitetura, Modelagem de Dados e Segurança

Este documento consolida os entregáveis arquiteturais do **FlowSync**: stack tecnológica, modelagem completa do banco de dados, estrutura de pastas e controles de segurança aplicados ao MVP.

---

## 1. Stack Moderna, Segura e Simples de Manter

| Camada | Tecnologia | Justificativa |
| :--- | :--- | :--- |
| **Frontend** | React 19 + TypeScript + Vite + Tailwind CSS v4 + Lucide | Interface rápida, tipagem forte, formulário dinâmico reativo por tipo de atividade e build enxuto. |
| **Backend** | Node.js 24 + TypeScript + Express + Zod | API REST tipada, validação declarativa em runtime (regras de negócio e URLs `https://`), ecossistema maduro. |
| **ORM & Banco** | Prisma ORM + PostgreSQL Online (Neon, SSL/TLS obrigatório) | Queries 100% parametrizadas (proteção nativa contra SQL Injection), migrações versionadas e schema legível. |
| **Autenticação & Segurança** | JWT em cookie `HttpOnly` + `bcryptjs` (custo 12) + `helmet` + `cors` + `express-rate-limit` | Proteção contra XSS em tokens, proteção contra força bruta no login, CORS restrito e sanitização de logs. |

---

## 2. Modelagem Completa do Banco de Dados (PostgreSQL)

Definida em [schema.prisma](file:///c:/Users/samue/Downloads/TD_FLOW/backend/prisma/schema.prisma):

```mermaid
erDiagram
    usuarios ||--o{ atividades : "responsavel_id"
    usuarios ||--o{ atividades : "ultima_atualizacao_por_id"
    usuarios ||--o{ atividade_logs : "usuario_id"
    atividades ||--o{ atividade_logs : "atividade_id"

    usuarios {
        uuid id PK
        varchar nome
        varchar email UK
        varchar senha_hash
        enum perfil "COLABORADOR | TECH_LEAD"
        boolean ativo
        timestamp criado_em
        timestamp atualizado_em
    }

    atividades {
        uuid id PK
        varchar titulo
        text descricao
        enum tipo "PROJETO | PAINEL | TRANSFORMACAO_DIGITAL | CONTATO_GLPI"
        enum status "PROCESSO_VALIDACAO | ANDAMENTO | ESPERA | CONCLUIDO"
        enum ambiente "VALIDACAO | PRODUCAO | NULL"
        varchar link_artia
        varchar link_glpi
        varchar link_commit
        boolean sync_artia_atualizado
        boolean sync_glpi_atualizado
        enum artia_sync_status "NAO_APLICAVEL | PENDENTE | SINCRONIZADO | ERRO"
        timestamp artia_last_sync_at
        text artia_sync_error
        uuid responsavel_id FK
        uuid ultima_atualizacao_por_id FK
        timestamp ultima_atualizacao_em
        timestamp criado_em
        timestamp atualizado_em
    }

    atividade_logs {
        uuid id PK
        uuid atividade_id FK
        uuid usuario_id FK
        enum acao "CRIACAO | ATUALIZACAO | MUDANCA_STATUS | MUDANCA_AMBIENTE | VINCULO_COMMIT | SYNC_DUPLA_PAINEL | SYNC_ARTIA_SUCESSO | SYNC_ARTIA_ERRO"
        jsonb valor_anterior
        jsonb valor_novo
        timestamp criado_em
    }
```

### Índices Criados
- `usuarios`: índice único em `email` e índice em `perfil`.
- `atividades`: índices em `responsavel_id`, `tipo`, `status`, `ambiente`, `artia_sync_status` e `ultima_atualizacao_em DESC`.
- `atividade_logs`: índice composto `(atividade_id, criado_em DESC)` e índices em `usuario_id`, `acao` e `criado_em DESC`.

---

## 3. Estrutura de Pastas do Projeto

```text
TD_FLOW/
├── .env                         # Variáveis reais locais (ignorado no Git)
├── .env.example                 # Modelo seguro de variáveis de ambiente
├── .gitignore                   # Garante exclusão de .env e node_modules
├── ARCHITECTURE.md              # Documentação de arquitetura e banco
├── backend/
│   ├── package.json
│   ├── tsconfig.json
│   ├── prisma/
│   │   ├── schema.prisma        # Modelagem completa (tabelas, FKs, enums, índices)
│   │   ├── seed.ts              # Usuários iniciais (Tech Lead + Colaboradores) e exemplos
│   │   └── least_privilege.sql  # Script PostgreSQL de menor privilégio
│   └── src/
│       ├── config/env.ts        # Validação de env e exigência de SSL/TLS no banco
│       ├── lib/prisma.ts        # Instância singleton do PrismaClient
│       ├── lib/sanitize.ts      # Sanitização de logs (nunca grava senhas/tokens)
│       ├── middleware/
│       │   ├── auth.ts          # Autenticação JWT (HttpOnly cookie) e RBAC (requireRole)
│       │   └── rateLimit.ts     # Rate limit estrito no login e na API
│       ├── validators/
│       │   └── atividade.validator.ts  # Regras dinâmicas por tipo + validação https://
│       ├── services/
│       │   ├── audit.service.ts # Gravação imutável em AtividadeLog
│       │   └── artia.service.ts # Sincronização automática + reenvio manual Artia
│       ├── routes/
│       │   ├── auth.routes.ts
│       │   ├── atividades.routes.ts
│       │   ├── logs.routes.ts
│       │   └── usuarios.routes.ts
│       ├── app.ts               # Configuração Express, Helmet, CORS restrito
│       └── server.ts            # Inicialização e shutdown gracioso
└── frontend/
    ├── package.json
    ├── vite.config.ts           # Proxy /api -> backend local
    ├── index.html
    └── src/
        ├── types.ts             # Tipos compartilhados e labels PT-BR
        ├── api.ts               # Cliente HTTP autenticado via cookie HttpOnly
        ├── App.tsx              # Dashboard, KPIs, filtros RBAC e navegação
        └── components/
            ├── LoginScreen.tsx          # Tela de login segura
            ├── AtividadeFormModal.tsx   # Formulário dinâmico por tipo de atividade
            ├── AtividadeCard.tsx        # Card com ambiente, sync dupla, Artia e última atualização
            └── AuditLogsPanel.tsx       # Visualização de logs imutáveis (Tech Lead)
```

---

## 4. Checklist de Segurança Aplicado no MVP

1. **SSL/TLS obrigatório no banco**: `env.ts` rejeita inicialização caso `DATABASE_URL` não contenha `sslmode=require`, `verify-ca` ou `verify-full`.
2. **Segredos apenas no backend**: `DATABASE_URL`, `JWT_SECRET` e `ARTIA_API_TOKEN` existem apenas no backend via `.env` (nunca expostos no frontend nem versionados).
3. **Menor privilégio no PostgreSQL**: script pronto em [least_privilege.sql](file:///c:/Users/samue/Downloads/TD_FLOW/backend/prisma/least_privilege.sql) concedendo apenas `SELECT/INSERT/UPDATE/DELETE` em `usuarios`/`atividades` e apenas `SELECT/INSERT` na tabela imutável `atividade_logs`.
4. **Isolamento RBAC no backend**: rotas de `atividades` forçam `where.responsavelId = req.user.id` para `COLABORADOR`, retornando `403 Forbidden` em tentativas de acesso a registros de terceiros; `/api/logs` e `/api/usuarios` exigem `TECH_LEAD`.
5. **Senhas seguras**: hash `bcryptjs` com 12 rounds e comparação constante para mitigar timing attacks.
6. **Validação estrita de URLs**: links de Artia, GLPI e Commit aceitam exclusivamente URLs válidas iniciadas por `https://`.
7. **Rate limiting, Helmet, CORS restrito e sanitização de logs**: limite de 10 tentativas/15min no login, cabeçalhos de segurança `helmet`, CORS restrito a `CORS_ORIGIN` e redação automática de chaves sensíveis em `sanitize.ts`.

---

## 5. Como Executar Localmente

1. **Backend**:
   ```powershell
   npm run db:push --prefix backend
   npm run db:seed --prefix backend
   npm run dev --prefix backend
   ```
2. **Frontend** (em outro terminal):
   ```powershell
   npm run dev --prefix frontend
   ```
3. Acesse `http://localhost:5173`.
   - Configure `ADMIN_APPROVAL_EMAIL`, `TECH_LEAD_INVITE_SECRET`, `SMTP_*` e as credenciais de `ARTIA_*` e `GLPI_*` no `.env` (veja [.env.example](file:///c:/Users/samue/Downloads/TD_FLOW/.env.example)).
   - Crie contas pelo fluxo **Criar conta** (token temporário de 5 minutos) ou configure contas iniciais (`BOOTSTRAP_TECH_LEAD_*` / `TV_ACCOUNT_*`) via variáveis de ambiente antes de rodar `npm run db:seed`.
