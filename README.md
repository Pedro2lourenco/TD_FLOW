# FlowSync

Aplicação web full-stack para gestão de atividades técnicas de equipes de TI, centralizando regras dinâmicas por tipo de demanda, controle de acesso baseado em perfis (**RBAC**), auditoria imutável, **Modo TV / Telão** com rotação automática e integração com **Artia** e **GLPI**.

---

## Principais Funcionalidades

### 1. Controle de Acesso (RBAC) e Autenticação Segura
- Autenticação com **JWT em cookie `HttpOnly`**, senhas com **bcrypt (12 rounds)** e proteção contra força bruta via **rate limiting**.
- **`COLABORADOR`**: visualiza, cria, edita e aponta horas **apenas** nas suas próprias atividades (`responsavel_id == usuario_logado.id`), com isolamento garantido no backend.
- **`TECH_LEAD`**: visualiza todas as atividades da equipe, filtra por responsável, tipo, status, ambiente e pendências, revisa itens em validação, promove usuários, acessa o histórico completo de auditoria e controla livremente o Modo TV.
- **`TV` (Somente leitura)**: conta dedicada para exibição contínua em TV/monitor da equipe, bloqueada no backend (`403 Forbidden`) para qualquer operação de escrita ou acesso a dados sensíveis.

### 2. Cadastro com Token Temporário (5 Minutos) e Fluxo Restrito para `TECH_LEAD`
- Tela de **Criar Conta** em duas etapas com código de verificação de 6 dígitos (hash **SHA-256** no banco, uso único, limite de 5 tentativas e validade estrita de **5 minutos**) enviado para o e-mail do responsável (`ADMIN_APPROVAL_EMAIL`).
- Contas **`TECH_LEAD`** exigem o código secreto de liderança (`TECH_LEAD_INVITE_SECRET`, validado em tempo constante) **além** do token temporário de 5 minutos — ou promoção posterior por uma `TECH_LEAD` autenticada via `PATCH /api/usuarios/:id/perfil`.

### 3. Regras Dinâmicas por Tipo de Atividade
O formulário e as validações do backend se adaptam automaticamente ao campo `tipo`:
- **`PROJETO`**: exige ambiente (`Validação` / `Produção`), aceita links Artia, GLPI e Commit, e **bloqueia** a mudança de status para `Concluído` se o Link do Commit não estiver preenchido.
- **`PAINEL`**: exige ambiente (`Validação` / `Produção`) e acompanha a **sincronização dupla** (`sync_artia_atualizado` e `sync_glpi_atualizado`).
- **`TRANSFORMACAO_DIGITAL`**: fluxo enxuto focado nos links do Artia e GLPI.
- **`CONTATO_GLPI`**: demanda simples sem exigir ambiente, Artia ou commit.
- Todos os links informados são validados para exigir protocolo **`https://`**.

### 4. Integração Real com Artia, Apontamento de Horas e GLPI
- Sincronização automática com a API GraphQL do **Artia** ao criar/atualizar atividades com vínculo Artia, registrando estado (`SINCRONIZADO`, `PENDENTE`, `ERRO`), horário e botão de reenvio manual em caso de falha.
- **Apontamento de Horas no Artia** diretamente pelo painel, com histórico por atividade, proteção contra reenvio duplicado (`409 Conflict`) e registro automático na auditoria.
- Suporte à configuração do ambiente de teste/produção do **GLPI** via variáveis de ambiente no backend (`GET /api/integracoes/status` para `TECH_LEAD`).

### 5. Modo TV / Telão com Carrossel e Auto-Scroll Interno
- Visualização ampliada em largura total, ocultando status vazios e links não clicáveis para leitura confortável à distância.
- Carrossel automático contínuo (**5 minutos** na Visão Geral da equipe + **30 segundos** por colaborador) com polling silencioso a cada 15 segundos e **auto-scroll suave isolado** no contêiner interno da lista.
- A **Tech Lead** pode pausar o temporizador a qualquer momento para navegar livremente e retomar o ciclo quando desejar.

### 6. Auditoria Imutável e Foto de Perfil
- Cada atividade exibe quem realizou a última alteração e a data/hora exata.
- Tabela `atividade_logs` registra criação, mudanças de status/ambiente, vínculo de commit, sincronização Artia e apontamento de horas (com sanitização automática para nunca gravar senhas ou tokens).
- Foto de perfil opcional com recorte circular (`Zoom` + enquadramento via `<canvas>`, validação de *magic bytes* JPEG/PNG/WebP no backend) ou avatar com iniciais.

---

## Stack Tecnológica

| Camada | Tecnologias |
| :--- | :--- |
| **Backend** | Node.js 24, TypeScript, Express, Prisma ORM, PostgreSQL (SSL/TLS), Zod, bcryptjs, jsonwebtoken, Helmet, CORS, express-rate-limit, Nodemailer |
| **Frontend** | React 19, TypeScript, Vite, Tailwind CSS v4, Lucide React |

---

## Estrutura do Projeto

```text
TD_FLOW/
├── .env.example             # Modelo de variáveis de ambiente
├── ARCHITECTURE.md          # Detalhamento técnico e diagrama ER
├── package.json             # Scripts unificados na raiz
├── backend/
│   ├── prisma/
│   │   ├── schema.prisma        # Tabelas, enums, FKs e índices
│   │   ├── seed.ts              # Preparação de ambiente limpo / bootstrap via .env
│   │   └── least_privilege.sql  # Script PostgreSQL de menor privilégio
│   └── src/
│       ├── config/env.ts        # Validação de env e exigência SSL/TLS no banco
│       ├── lib/                 # Prisma, asyncHandler, sanitização de logs
│       ├── middleware/          # Auth JWT, RBAC e rate limiters
│       ├── routes/              # auth, atividades, logs, usuarios
│       ├── services/            # artia, glpi, email, audit
│       └── validators/          # Regras dinâmicas por tipo de atividade
└── frontend/
    └── src/
        ├── api.ts               # Cliente HTTP com cookies HttpOnly
        ├── types.ts             # Tipos compartilhados e labels PT-BR
        ├── hooks/               # useTheme (Claro/Escuro), useTvAutoScroll
        └── components/          # LoginScreen, RegisterScreen, AtividadeCard,
                                 # AtividadeFormModal, ApontamentoHorasModal,
                                 # ProfilePhotoModal, AuditLogsPanel, UserAvatar
```

---

## Configuração e Execução Local

### Pré-requisitos
- **Node.js 22.24.0+**, ou 24.24.0+ na linha 24 (versões anteriores têm falhas de segurança conhecidas)
- Banco **PostgreSQL online** com SSL/TLS habilitado (ex.: Neon)

### 1. Instalar dependências
```bash
npm install --prefix backend
npm install --prefix frontend
```

### 2. Configurar variáveis de ambiente
Copie `.env.example` para `.env` na raiz do projeto e preencha os valores reais:
```bash
cp .env.example .env
```

Principais variáveis:
- `DATABASE_URL`: string PostgreSQL com `?sslmode=require&sslaccept=strict` (a API sempre exige certificado válido; os comandos `db:push` e `db:seed` só exigem com `sslaccept=strict` na URL)
- `JWT_SECRET`: chave secreta forte (mínimo 32 caracteres; obrigatória em produção)
- `CORS_ORIGIN`: origem autorizada do frontend (ex.: `http://localhost:5173`)
- `ADMIN_APPROVAL_EMAIL` e `SMTP_*`: envio do token temporário de 5 minutos na criação de conta
- `TECH_LEAD_INVITE_SECRET`: código secreto exigido para criar contas `TECH_LEAD`
- `ARTIA_API_URL`, `ARTIA_API_TOKEN`, `ARTIA_ACCOUNT_ID`: integração real com Artia
- `GLPI_API_URL`, `GLPI_APP_TOKEN`, `GLPI_USER_TOKEN`: integração real com GLPI

### 3. Sincronizar banco de dados
```bash
npm run db:generate
npm run db:push
```

*(Opcional)* Para criar contas iniciais (`BOOTSTRAP_TECH_LEAD_*` / `TV_ACCOUNT_*`) definidas no `.env`:
```bash
npm run db:seed
```

### 4. Iniciar aplicação em desenvolvimento
Em dois terminais na raiz do projeto:
```bash
# Terminal 1 — Backend API (porta 3333)
npm run dev:backend

# Terminal 2 — Frontend React (porta 5173)
npm run dev:frontend
```

Acesse `http://localhost:5173`. Este modo é só para uso na própria máquina: sem HTTPS nem `TRUST_PROXY`, a API recusa conexões da rede.

### 5. Uso em rede (HTTPS)
Se outras pessoas acessam o app, não exponha o servidor do Vite. Rode a API em produção: ela entrega também o frontend, na mesma porta.

1. Obtenha um certificado para o nome ou IP do servidor (o da empresa, ou um gerado com `mkcert`).
2. No `.env`: `NODE_ENV=production`, `TLS_CERT_PATH` e `TLS_KEY_PATH` com os caminhos do certificado e da chave, `CORS_ORIGIN=https://<servidor>:3333` e `SMTP_*` preenchido (sem SMTP o cadastro não funciona em produção).
3. Gere e inicie:
```bash
npm run build:frontend
npm run build:backend
npm run start --prefix backend
```

Acesse `https://<servidor>:3333`. Com um proxy reverso fazendo o HTTPS, deixe `TLS_*` vazio e use `TRUST_PROXY=1`.

---

## Scripts Disponíveis

- `npm run dev:backend` — inicia a API em modo watch
- `npm run dev:frontend` — inicia o frontend Vite
- `npm run build:backend` — compila o TypeScript do backend
- `npm run build:frontend` — valida tipos e gera o bundle de produção do frontend
- `npm run db:push` — aplica o schema Prisma no PostgreSQL
- `npm run db:seed` — executa o bootstrap/limpeza inicial do banco

---

## Segurança

- Conexão com o banco obrigatória via **SSL/TLS**.
- Credenciais gerenciadas exclusivamente via `.env` no backend (nunca expostas no frontend ou no Git).
- Script [least_privilege.sql](backend/prisma/least_privilege.sql) pronto para aplicar princípio do menor privilégio no PostgreSQL (incluindo tabela `atividade_logs` somente `SELECT`/`INSERT`). Depois de aplicado, a `DATABASE_URL` da API usa `flowsync_app`; o usuário dono fica só para `db:push` e `db:seed`.
- Consumo atômico de tokens de cadastro em transação, validação de *magic bytes* em uploads de foto, proteção contra SQL Injection (Prisma ORM) e sanitização automática de logs.
