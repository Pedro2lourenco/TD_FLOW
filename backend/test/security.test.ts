// Testes de defesa (RBAC, cadastro, rate limit, link do Artia).
// Não tocam no banco: o Prisma é substituído por dublês e a DATABASE_URL aponta para uma porta fechada.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';

process.env.DATABASE_URL = 'postgresql://teste:teste@127.0.0.1:1/inexistente?sslmode=require';
process.env.JWT_SECRET = 'segredo-de-teste-com-mais-de-32-caracteres-123456';
process.env.NODE_ENV = 'test';
process.env.TRUST_PROXY = '0';
process.env.ARTIA_ACCOUNT_ID = '123';
process.env.SMTP_HOST = '';
// Os testes do modo somente leitura ligam a trava só durante o próprio teste (env.ARTIA_READ_ONLY)
process.env.ARTIA_READ_ONLY = 'false';

const COLAB = { id: '11111111-1111-4111-8111-111111111111', perfil: 'COLABORADOR' };
const OUTRO = { id: '22222222-2222-4222-8222-222222222222', perfil: 'COLABORADOR' };
const TV = { id: '33333333-3333-4333-8333-333333333333', perfil: 'TV' };
const USUARIOS = [COLAB, OUTRO, TV];
const ATIVIDADE_DO_OUTRO = '44444444-4444-4444-8444-444444444444';

let server: Server;
let base: string;
let sign: (u: { id: string; perfil: any }) => string;
let validar: (raw: unknown) => { success: boolean };
const chamadas: Record<string, unknown[]> = {};
let proximoUpdateManyCount = 1;
let codigoAtivo: unknown = null;

before(async () => {
  const { prisma } = await import('../src/lib/prisma');
  const registra = (nome: string, retorno: (arg: any) => unknown) => async (arg: any) => {
    (chamadas[nome] ??= []).push(arg);
    return retorno(arg);
  };
  // Dublês do Prisma: qualquer método não previsto cai na DATABASE_URL falsa e falha.
  Object.assign(prisma, {
    usuario: {
      findUnique: registra('usuario.findUnique', ({ where }) => {
        const u = USUARIOS.find((x) => x.id === where.id);
        return u ? { ...u, nome: 'Teste', email: `${u.id}@t.local`, ativo: true } : null;
      }),
    },
    atividade: {
      update: registra('atividade.update', () => ({})),
      findMany: registra('atividade.findMany', () => []),
      findUnique: registra('atividade.findUnique', ({ where }) =>
        where.id === ATIVIDADE_DO_OUTRO
          ? { id: ATIVIDADE_DO_OUTRO, responsavelId: OUTRO.id, linkArtia: 'https://app.artia.com/a/123/activities/9' }
          : null
      ),
    },
    apontamentoHoras: {
      findFirst: registra('apontamentoHoras.findFirst', () => ({ id: 'a', artiaSyncStatus: 'ERRO' })),
      create: registra('apontamentoHoras.create', () => ({ id: 'novo' })),
      updateMany: registra('apontamentoHoras.updateMany', () => ({ count: proximoUpdateManyCount })),
    },
    tokenCadastro: {
      findFirst: registra('tokenCadastro.findFirst', () => codigoAtivo),
    },
  });

  ({ signAuthToken: sign } = await import('../src/middleware/auth'));
  ({ validateAndNormalizeAtividade: validar } = await import('../src/validators/atividade.validator'));
  const { createApp } = await import('../src/app');
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => server.close());

const comoUsuario = (u: { id: string; perfil: string }, init: RequestInit = {}) => ({
  ...init,
  headers: { 'Content-Type': 'application/json', Cookie: `flowsync_session=${sign(u)}`, ...(init.headers ?? {}) },
});

test('COLABORADOR recebe 403 ao abrir atividade de outra pessoa', async () => {
  const res = await fetch(`${base}/api/atividades/${ATIVIDADE_DO_OUTRO}`, comoUsuario(COLAB));
  assert.equal(res.status, 403);
});

test('COLABORADOR só lista as próprias atividades, mesmo pedindo outro responsável', async () => {
  chamadas['atividade.findMany'] = [];
  await fetch(`${base}/api/atividades?responsavelId=${OUTRO.id}`, comoUsuario(COLAB));
  const arg = chamadas['atividade.findMany'][0] as { where: { responsavelId: string } };
  assert.equal(arg.where.responsavelId, COLAB.id);
});

test('conta TV recebe 403 ao tentar criar atividade', async () => {
  const res = await fetch(`${base}/api/atividades`, comoUsuario(TV, { method: 'POST', body: '{}' }));
  assert.equal(res.status, 403);
});

test('Link do Artia de outro host ou de outra conta é recusado', () => {
  const base = { titulo: 'Teste', tipo: 'TRANSFORMACAO_DIGITAL' };
  assert.equal(validar({ ...base, linkArtia: 'https://qualquer-site.com/999' }).success, false);
  assert.equal(validar({ ...base, linkArtia: 'https://app.artia.com/a/999/activities/1' }).success, false);
  assert.equal(validar({ ...base, linkArtia: 'https://app.artia.com/a/123/activities/1' }).success, true);
});

test('atividade sem descrição e sem links continua válida (regressão do zod 4)', () => {
  assert.equal(validar({ titulo: 'Teste', tipo: 'CONTATO_GLPI' }).success, true);
});

test('reenvio de apontamento já reservado por outro pedido devolve 409 (sem lançar horas em dobro)', async () => {
  proximoUpdateManyCount = 0;
  const res = await fetch(
    `${base}/api/atividades/${ATIVIDADE_DO_OUTRO}/apontamentos/55555555-5555-4555-8555-555555555555/sync-artia`,
    comoUsuario({ id: OUTRO.id, perfil: 'COLABORADOR' }, { method: 'POST' })
  );
  assert.equal(res.status, 409);
});

test('pedir código de cadastro com outro código ainda válido devolve 429', async () => {
  codigoAtivo = { id: 'x' };
  const res = await fetch(`${base}/api/auth/register/request-token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nome: 'Fulano', email: 'novo@t.local' }),
  });
  assert.equal(res.status, 429);
});

test('rate limit do login não é burlado com X-Forwarded-For falso', async () => {
  const statuses: number[] = [];
  for (let i = 0; i < 11; i++) {
    const res = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `10.0.0.${i}` },
      body: '{}',
    });
    statuses.push(res.status);
  }
  assert.equal(statuses.at(-1), 429);
});

test('extrairGlpiTicketId extrai o número do chamado do título do Artia', async () => {
  const { extrairGlpiTicketId } = await import('../src/services/artia.service');
  assert.equal(extrairGlpiTicketId('Formulário de Melhoria Operacional - TD (9156)'), '9156');
  assert.equal(extrairGlpiTicketId('CORREÇÃO - Painel C4 (9257)'), '9257');
  assert.equal(extrairGlpiTicketId('Criação de filtros nos painéis'), null);
});

test('ARTIA_READ_ONLY=true não envia nada, grava NAO_APLICAVEL e não finge sucesso', async () => {
  const { env } = await import('../src/config/env');
  const { sincronizarComArtia } = await import('../src/services/artia.service');
  env.ARTIA_READ_ONLY = true;
  chamadas['atividade.update'] = [];
  try {
    const res = await sincronizarComArtia(
      {
        id: 'id-teste',
        titulo: 'Teste',
        status: 'ANDAMENTO',
        ambiente: null,
        linkArtia: 'https://app.artia.com/a/123/activities/999',
        artiaSyncStatus: 'PENDENTE',
      } as any,
      COLAB.id,
      'REENVIO_MANUAL'
    );
    assert.equal(res.sucesso, false);
    assert.equal(res.status, 'NAO_APLICAVEL');
    const update = chamadas['atividade.update'][0] as { data: { artiaSyncStatus: string } };
    assert.equal(update.data.artiaSyncStatus, 'NAO_APLICAVEL');
  } finally {
    env.ARTIA_READ_ONLY = false;
  }
});

test('ARTIA_READ_ONLY=true recusa apontamento de horas sem criar registro local', async () => {
  const { env } = await import('../src/config/env');
  env.ARTIA_READ_ONLY = true;
  chamadas['apontamentoHoras.create'] = [];
  try {
    const res = await fetch(
      `${base}/api/atividades/${ATIVIDADE_DO_OUTRO}/apontamentos`,
      comoUsuario(OUTRO, {
        method: 'POST',
        body: JSON.stringify({ horas: 1, dataApontamento: '2026-12-10', descricao: 'Teste de horas' }),
      })
    );
    assert.equal(res.status, 409);
    assert.equal(chamadas['apontamentoHoras.create'].length, 0);
  } finally {
    env.ARTIA_READ_ONLY = false;
  }
});

test('conta TV recebe 403 ao tentar importar atividade do Artia', async () => {
  const res = await fetch(`${base}/api/artia/importar`, comoUsuario(TV, { method: 'POST', body: '{}' }));
  assert.equal(res.status, 403);
});

test('COLABORADOR recebe 403 ao tentar listar equipe do Artia', async () => {
  const res = await fetch(`${base}/api/artia/equipe`, comoUsuario(COLAB));
  assert.equal(res.status, 403);
});

test('COLABORADOR e TV recebem 403 em /api/artia/sprints-horas (exclusivo TECH_LEAD)', async () => {
  const rColab = await fetch(`${base}/api/artia/sprints-horas`, comoUsuario(COLAB));
  const rTv = await fetch(`${base}/api/artia/sprints-horas`, comoUsuario(TV));
  assert.equal(rColab.status, 403);
  assert.equal(rTv.status, 403);
});

test('extrairClienteDePathSprint extrai o nome do cliente antes de Sprints', async () => {
  const { extrairClienteDePathSprint } = await import('../src/services/artia.service');
  assert.equal(
    extrairClienteDePathSprint('Projetos - Conta > Cliente Alpha  - SP > Sprints  > Sprint 12/2026'),
    'Cliente Alpha - SP'
  );
  assert.equal(
    extrairClienteDePathSprint('Projetos - Conta > Cliente Beta > Sprints > Sprint 12/2026'),
    'Cliente Beta'
  );
  assert.equal(extrairClienteDePathSprint('Projetos - Conta > Outra Pasta'), null);
});

test('buscarCotaMensalCliente casa nomes do Artia com variações de prefixo/estado', async () => {
  const { buscarCotaMensalCliente } = await import('../src/services/artia.service');
  const cotas = new Map([
    ['cliente alpha', 80],
    ['hospital exemplo norte', 60],
    ['hospital gama', 40],
    ['cliente beta', 50],
  ]);
  assert.equal(buscarCotaMensalCliente('Cliente Alpha - SP', cotas), 80);
  assert.equal(buscarCotaMensalCliente('Exemplo Norte', cotas), 60);
  assert.equal(buscarCotaMensalCliente('Hospital Central de Gama', cotas), 40);
  assert.equal(buscarCotaMensalCliente('Cliente Beta', cotas), 50);
  assert.equal(buscarCotaMensalCliente('Cliente Desconhecido', cotas), null);
});

test('cota do cliente usa a chave mais específica e casa por palavra inteira', async () => {
  const { buscarCotaMensalCliente } = await import('../src/services/artia.service');
  const cotas = new Map([
    ['hospital sao lucas', 60],
    ['hospital sao lucas norte', 40],
    ['ana', 10],
    ['santa ana', 70],
  ]);
  assert.equal(buscarCotaMensalCliente('Sao Lucas Norte', cotas), 40);
  assert.equal(buscarCotaMensalCliente('Hospital Santa Ana', cotas), 70);
  assert.equal(buscarCotaMensalCliente('Hospital Mariana', cotas), null);
});

test('mês padrão das sprints segue o fuso de São Paulo, não o do servidor', async () => {
  const { mesAnoAtualSaoPaulo } = await import('../src/routes/artia.routes');
  // 01/12 01:30 em UTC ainda é 30/11 22:30 em São Paulo
  assert.equal(mesAnoAtualSaoPaulo(new Date('2026-12-01T01:30:00Z')), '11/2026');
  assert.equal(mesAnoAtualSaoPaulo(new Date('2026-12-01T03:30:00Z')), '12/2026');
});

test('logout encerra o token: o mesmo cookie deixa de valer', async () => {
  const opts = comoUsuario(COLAB);
  assert.equal((await fetch(`${base}/api/auth/me`, opts)).status, 200);
  await fetch(`${base}/api/auth/logout`, { ...opts, method: 'POST' });
  assert.equal((await fetch(`${base}/api/auth/me`, opts)).status, 401);
});

test('token enviado pelo cabeçalho Bearer não é mais aceito', async () => {
  const res = await fetch(`${base}/api/auth/me`, {
    headers: { Authorization: `Bearer ${sign(OUTRO)}` },
  });
  assert.equal(res.status, 401);
});
