// Testes de defesa (RBAC, cadastro, rate limit, link do Artia).
// Não tocam no banco: o Prisma é substituído por dublês e a DATABASE_URL aponta para uma porta fechada.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import bcrypt from 'bcryptjs';

process.env.DATABASE_URL = 'postgresql://teste:teste@127.0.0.1:1/inexistente?sslmode=require';
process.env.JWT_SECRET = 'segredo-de-teste-com-mais-de-32-caracteres-123456';
process.env.NODE_ENV = 'test';
process.env.TRUST_PROXY = '0';
process.env.ARTIA_ACCOUNT_ID = '123';
// O .env real também é carregado: sem isto os testes usariam as credenciais de produção do Artia e do GLPI
process.env.ARTIA_API_URL = 'http://127.0.0.1:1/graphql';
process.env.GLPI_API_URL = 'http://127.0.0.1:1/apirest.php';
for (const nome of ['ARTIA_API_TOKEN', 'ARTIA_CLIENT_ID', 'ARTIA_CLIENT_SECRET', 'GLPI_APP_TOKEN', 'GLPI_USER_TOKEN']) {
  process.env[nome] = '';
}
process.env.GLPI_WEB_URL = 'https://glpi.exemplo.local';
process.env.SMTP_HOST = '';
// Os testes do modo somente leitura ligam a trava só durante o próprio teste (env.ARTIA_READ_ONLY)
process.env.ARTIA_READ_ONLY = 'false';

const COLAB = { id: '11111111-1111-4111-8111-111111111111', perfil: 'COLABORADOR' };
const OUTRO = { id: '22222222-2222-4222-8222-222222222222', perfil: 'COLABORADOR' };
const TV = { id: '33333333-3333-4333-8333-333333333333', perfil: 'TV' };
const LEAD = { id: '66666666-6666-4666-8666-666666666666', perfil: 'TECH_LEAD' };
const USUARIOS = [COLAB, OUTRO, TV, LEAD];
const EMAIL_COM_CONTA = 'com-conta@t.local';
const ATIVIDADE_DO_OUTRO = '44444444-4444-4444-8444-444444444444';
const ATIVIDADE_ALOCADA_COLAB = '77777777-7777-4777-8777-777777777777';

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
  const txMock = {
    atividade: {
      create: registra('atividade.create', ({ data }) => ({
        id: '88888888-8888-4888-8888-888888888888',
        ...data,
      })),
      update: registra('tx.atividade.update', ({ where, data }) => ({
        id: where.id,
        titulo: 'Atividade Alocada',
        descricao: null,
        tipo: 'CONTATO_GLPI',
        status: 'ANDAMENTO',
        escopo: 'INDIVIDUAL',
        ambiente: null,
        linkArtia: null,
        linkGlpi: null,
        linkCommit: null,
        syncArtiaAtualizado: false,
        syncGlpiAtualizado: false,
        artiaSyncStatus: 'NAO_APLICAVEL',
        responsavelId: OUTRO.id,
        ...data,
      })),
    },
    atividadeParticipante: {
      deleteMany: registra('atividadeParticipante.deleteMany', () => ({ count: 1 })),
      createMany: registra('atividadeParticipante.createMany', ({ data }) => ({
        count: Array.isArray(data) ? data.length : 0,
      })),
    },
    atividadeLog: {
      create: registra('atividadeLog.create', () => ({ id: 'log-1' })),
    },
    tokenCadastro: {
      updateMany: registra('tx.tokenCadastro.updateMany', () => ({ count: 0 })),
      create: registra('tx.tokenCadastro.create', () => ({ id: 'token-1' })),
    },
  };
  Object.assign(prisma, {
    $transaction: registra('$transaction', async (fn: (tx: typeof txMock) => Promise<unknown>) =>
      fn(txMock)
    ),
    usuario: {
      findUnique: registra('usuario.findUnique', ({ where }) => {
        if (where.email === EMAIL_COM_CONTA) {
          return { ...COLAB, nome: 'Teste', email: where.email, ativo: true, senhaHash: bcrypt.hashSync('senha-certa', 4) };
        }
        const u = USUARIOS.find((x) => x.id === where.id);
        return u ? { ...u, nome: 'Teste', email: `${u.id}@t.local`, ativo: true } : null;
      }),
      findMany: registra('usuario.findMany', ({ where }) => {
        const ids: string[] = where?.id?.in ?? [];
        return USUARIOS.filter((x) => ids.includes(x.id)).map((u) => ({
          ...u,
          nome: 'Teste',
          email: `${u.id}@t.local`,
          ativo: true,
        }));
      }),
    },
    atividade: {
      update: registra('atividade.update', () => ({})),
      findMany: registra('atividade.findMany', () => []),
      findUnique: registra('atividade.findUnique', ({ where }) => {
        if (where.id === ATIVIDADE_DO_OUTRO) {
          return {
            id: ATIVIDADE_DO_OUTRO,
            responsavelId: OUTRO.id,
            participantes: [],
            linkArtia: 'https://app.artia.com/a/123/activities/9',
          };
        }
        if (where.id === ATIVIDADE_ALOCADA_COLAB) {
          return {
            id: ATIVIDADE_ALOCADA_COLAB,
            titulo: 'Atividade Alocada',
            descricao: null,
            tipo: 'CONTATO_GLPI',
            status: 'ANDAMENTO',
            escopo: 'INDIVIDUAL',
            ambiente: null,
            responsavelId: OUTRO.id,
            participantes: [{ usuarioId: COLAB.id }],
            linkArtia: null,
            linkGlpi: null,
            linkCommit: null,
            syncArtiaAtualizado: false,
            syncGlpiAtualizado: false,
            artiaSyncStatus: 'NAO_APLICAVEL',
          };
        }
        if (where.id === '88888888-8888-4888-8888-888888888888') {
          return {
            id: '88888888-8888-4888-8888-888888888888',
            titulo: 'Criada',
            escopo: 'INDIVIDUAL',
            responsavelId: COLAB.id,
            participantes: [],
          };
        }
        return null;
      }),
    },
    apontamentoHoras: {
      findFirst: registra('apontamentoHoras.findFirst', ({ where }) => {
        if (where?.id === '99999999-9999-4999-8999-999999999999') {
          return {
            id: '99999999-9999-4999-8999-999999999999',
            atividadeId: ATIVIDADE_ALOCADA_COLAB,
            usuarioId: LEAD.id,
            artiaTimeEntryId: null,
            artiaSyncStatus: 'ERRO',
            horas: 1,
            dataApontamento: new Date('2026-12-18T12:00:00.000Z'),
            descricao: 'Do líder',
          };
        }
        if (where?.id === 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') {
          return {
            id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
            atividadeId: ATIVIDADE_ALOCADA_COLAB,
            usuarioId: OUTRO.id,
            artiaTimeEntryId: '55555',
            artiaSyncStatus: 'SINCRONIZADO',
            horas: 1,
            dataApontamento: new Date('2026-12-18T12:00:00.000Z'),
            descricao: 'Já sincronizado',
          };
        }
        return { id: 'a', artiaSyncStatus: 'ERRO' };
      }),
      findMany: registra('apontamentoHoras.findMany', () => []),
      create: registra('apontamentoHoras.create', () => ({ id: 'novo' })),
      updateMany: registra('apontamentoHoras.updateMany', () => ({ count: proximoUpdateManyCount })),
    },
    tokenCadastro: {
      findFirst: registra('tokenCadastro.findFirst', () => codigoAtivo),
    },
    conectividadeLog: {
      create: registra('conectividadeLog.create', ({ data }) => ({
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        criadoEm: new Date(),
        ...data,
      })),
      findMany: registra('conectividadeLog.findMany', () => []),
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

test('COLABORADOR só lista as próprias atividades ou em que foi alocado, mesmo pedindo outro responsável', async () => {
  chamadas['atividade.findMany'] = [];
  await fetch(`${base}/api/atividades?responsavelId=${OUTRO.id}`, comoUsuario(COLAB));
  const arg = chamadas['atividade.findMany'][0] as { where: Record<string, unknown> };
  const serialized = JSON.stringify(arg.where);
  assert.equal(serialized.includes(COLAB.id), true);
  assert.equal(serialized.includes(OUTRO.id), false);
});

test('COLABORADOR pode visualizar atividade em que foi alocado como participante', async () => {
  const res = await fetch(`${base}/api/atividades/${ATIVIDADE_ALOCADA_COLAB}`, comoUsuario(COLAB));
  assert.equal(res.status, 200);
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

test('calcularDuracaoHorario e apontamentoPayloadSchema validam hora início/fim e período', async () => {
  const { calcularDuracaoHorario, apontamentoPayloadSchema } = await import(
    '../src/validators/atividade.validator'
  );
  assert.equal(calcularDuracaoHorario('09:00', '10:30'), 1.5);
  assert.equal(calcularDuracaoHorario('10:00', '10:00'), null);
  assert.equal(calcularDuracaoHorario('14:00', '13:00'), null);
  assert.equal(calcularDuracaoHorario('25:00', '26:00'), null);

  const okNormal = apontamentoPayloadSchema.safeParse({
    dataApontamento: '2026-12-17',
    horaInicio: '08:30',
    horaFim: '11:00',
    descricao: 'Desenvolvimento do módulo de apontamentos',
    tipoApontamento: 'Período de Trabalho',
    autorizadoPor: null,
  });
  assert.equal(okNormal.success, true);
  if (okNormal.success) {
    assert.equal(okNormal.data.horas, 2.5);
    assert.equal(okNormal.data.autorizadoPor, null);
  }

  const okExtra = apontamentoPayloadSchema.safeParse({
    dataApontamento: '2026-12-17',
    horaInicio: '18:00',
    horaFim: '20:00',
    descricao: 'Deploy após expediente',
    tipoApontamento: 'Hora Extra',
    autorizadoPor: 'Gestor Alpha',
  });
  assert.equal(okExtra.success, true);
  if (okExtra.success) {
    assert.equal(okExtra.data.horas, 2);
    assert.equal(okExtra.data.autorizadoPor, 'Gestor Alpha');
  }

  // Autorizador não pode ser informado em Período de Trabalho ou Ausência
  const bloqueadoNormal = apontamentoPayloadSchema.safeParse({
    dataApontamento: '2026-12-17',
    horaInicio: '08:30',
    horaFim: '11:00',
    descricao: 'Período normal com autorizador indevido',
    tipoApontamento: 'Período de Trabalho',
    autorizadoPor: 'Gestor Alpha',
  });
  assert.equal(bloqueadoNormal.success, false);

  const bloqueadoAusencia = apontamentoPayloadSchema.safeParse({
    dataApontamento: '2026-12-17',
    horaInicio: '08:30',
    horaFim: '11:00',
    descricao: 'Ausência com autorizador indevido',
    tipoApontamento: 'Ausência',
    autorizadoPor: 'Gestor Alpha',
  });
  assert.equal(bloqueadoAusencia.success, false);

  const inv = apontamentoPayloadSchema.safeParse({
    dataApontamento: '2026-12-17',
    horaInicio: '11:00',
    horaFim: '09:00',
    descricao: 'Horário invertido',
  });
  assert.equal(inv.success, false);
});

test('montarCamposPersonalizadosApontamento exige Hora Extra para autorizador e envia vazio explicito nos demais', async () => {
  const { montarCamposPersonalizadosApontamento } = await import('../src/services/artia.service');
  const fields = [
    {
      id: '1001',
      hash: 'hash-tipo',
      tableLabel: 'Tipo de Apontamento',
      format: 'SELECT',
      required: true,
      multiple: false,
      options: ['Período de Trabalho', 'Hora Extra', 'Ausência'],
    },
    {
      id: '1002',
      hash: 'hash-aut',
      tableLabel: 'Autorizado_por',
      format: 'SELECT',
      required: false,
      multiple: false,
      options: ['Gestor Alpha', 'Gestor Beta'],
    },
    {
      id: '1003',
      hash: 'hash-just',
      tableLabel: 'Justificativa',
      format: 'STRING',
      required: false,
      multiple: false,
      options: null,
    },
  ];

  const normal = montarCamposPersonalizadosApontamento(fields, {
    tipoApontamento: 'Período de Trabalho',
    autorizadoPor: null,
  });
  assert.equal(normal.kindOfHours, 'normal');
  assert.deepEqual(normal.customFields, [
    { hashField: 'hash-tipo', value: 'Período de Trabalho' },
    { hashField: 'hash-aut', value: '' },
  ]);

  const extraSemAut = montarCamposPersonalizadosApontamento(fields, {
    tipoApontamento: 'Hora Extra',
    autorizadoPor: null,
  });
  assert.equal(extraSemAut.kindOfHours, 'extra');
  assert.deepEqual(extraSemAut.customFields, [
    { hashField: 'hash-tipo', value: 'Hora Extra' },
    { hashField: 'hash-aut', value: '' },
  ]);

  const extra = montarCamposPersonalizadosApontamento(fields, {
    tipoApontamento: 'Hora Extra',
    autorizadoPor: 'Gestor Alpha',
    justificativa: 'Deploy emergencial',
  });
  assert.equal(extra.kindOfHours, 'extra');
  assert.equal(extra.customFields.length, 3);
  assert.deepEqual(extra.customFields[0], { hashField: 'hash-tipo', value: 'Hora Extra' });
  assert.deepEqual(extra.customFields[1], { hashField: 'hash-aut', value: 'Gestor Alpha' });

  assert.throws(() =>
    montarCamposPersonalizadosApontamento(fields, {
      tipoApontamento: 'Período de Trabalho',
      autorizadoPor: 'Gestor Alpha',
    })
  );

  assert.throws(() =>
    montarCamposPersonalizadosApontamento(fields, {
      tipoApontamento: 'Hora Extra',
      autorizadoPor: 'Pessoa Inexistente',
    })
  );
});

test('encontrarUsuarioArtiaNaLista rejeita nomes curtos ambíguos e usuários suspensos', async () => {
  const { encontrarUsuarioArtiaNaLista } = await import('../src/services/artia.service');
  const lista = [
    { id: '1', userId: 10, name: 'Ana Paula Ferreira', email: 'ana.paula@emp.local', suspended: false },
    { id: '2', userId: 20, name: 'Carlos Lima', email: 'carlos@emp.local', suspended: true },
  ];
  assert.equal(encontrarUsuarioArtiaNaLista(lista, { nome: 'Ana' }), undefined);
  assert.equal(encontrarUsuarioArtiaNaLista(lista, { nome: 'Carlos Lima', email: 'carlos@emp.local' }), undefined);
  assert.equal(encontrarUsuarioArtiaNaLista(lista, { nome: 'Qualquer', email: 'ana.paula@emp.local' })?.userId, 10);
  assert.equal(encontrarUsuarioArtiaNaLista(lista, { nome: 'Ana Paula' })?.userId, 10);
});

test('COLABORADOR não consegue criar atividade EQUIPE nem alocar outras pessoas', async () => {
  chamadas['atividade.create'] = [];
  const res = await fetch(
    `${base}/api/atividades`,
    comoUsuario(OUTRO, {
      method: 'POST',
      body: JSON.stringify({
        titulo: 'Tentativa de alocação',
        tipo: 'CONTATO_GLPI',
        escopo: 'EQUIPE',
        responsavelId: COLAB.id,
        participantesIds: [COLAB.id],
      }),
    })
  );
  assert.equal(res.status, 201);
  const created = chamadas['atividade.create'][0] as {
    data: { escopo: string; responsavelId: string; participantes?: unknown };
  };
  assert.equal(created.data.escopo, 'INDIVIDUAL');
  assert.equal(created.data.responsavelId, OUTRO.id);
  assert.equal(created.data.participantes, undefined);
});

test('TECH_LEAD recebe 400 ao tentar alocar conta TV como participante', async () => {
  const res = await fetch(
    `${base}/api/atividades`,
    comoUsuario(LEAD, {
      method: 'POST',
      body: JSON.stringify({
        titulo: 'Atividade de equipe',
        tipo: 'CONTATO_GLPI',
        escopo: 'EQUIPE',
        responsavelId: COLAB.id,
        participantesIds: [TV.id],
      }),
    })
  );
  assert.equal(res.status, 400);
});

test('conta TV recebe 403 em apontamento direto, comentário e mudança de status no Artia', async () => {
  const r1 = await fetch(
    `${base}/api/artia/atividades/999/apontamentos`,
    comoUsuario(TV, { method: 'POST', body: '{}' })
  );
  const r2 = await fetch(
    `${base}/api/artia/atividades/999/comentarios`,
    comoUsuario(TV, { method: 'POST', body: '{}' })
  );
  const r3 = await fetch(
    `${base}/api/artia/atividades/999/status`,
    comoUsuario(TV, { method: 'PATCH', body: '{}' })
  );
  assert.equal(r1.status, 403);
  assert.equal(r2.status, 403);
  assert.equal(r3.status, 403);
});

test('ARTIA_READ_ONLY=true bloqueia com 409 apontamento direto, comentário, status e criação no Artia', async () => {
  const { env } = await import('../src/config/env');
  env.ARTIA_READ_ONLY = true;
  try {
    const rApont = await fetch(
      `${base}/api/artia/atividades/999/apontamentos`,
      comoUsuario(LEAD, {
        method: 'POST',
        body: JSON.stringify({
          dataApontamento: '2026-12-17',
          horaInicio: '09:00',
          horaFim: '10:00',
          descricao: 'Teste read-only',
          tipoApontamento: 'Período de Trabalho',
        }),
      })
    );
    const rCom = await fetch(
      `${base}/api/artia/atividades/999/comentarios`,
      comoUsuario(LEAD, {
        method: 'POST',
        body: JSON.stringify({ comentario: 'Comentário teste' }),
      })
    );
    const rSt = await fetch(
      `${base}/api/artia/atividades/999/status`,
      comoUsuario(LEAD, {
        method: 'PATCH',
        body: JSON.stringify({ customStatusId: 10001 }),
      })
    );
    const rCriar = await fetch(
      `${base}/api/atividades`,
      comoUsuario(LEAD, {
        method: 'POST',
        body: JSON.stringify({
          titulo: 'Criar no Artia bloqueado',
          tipo: 'TRANSFORMACAO_DIGITAL',
          criarNoArtia: true,
          artiaFolderId: 500,
        }),
      })
    );
    assert.equal(rApont.status, 409);
    assert.equal(rCom.status, 409);
    assert.equal(rSt.status, 409);
    assert.equal(rCriar.status, 409);
  } finally {
    env.ARTIA_READ_ONLY = false;
  }
});

test('SSE /api/events exige autenticação e respeita isolamento RBAC', async () => {
  const unauth = await fetch(`${base}/api/events`);
  assert.equal(unauth.status, 401);

  const { shouldDeliverEvent } = await import('../src/lib/realtime');
  const evt = {
    tipo: 'atividade_atualizada' as const,
    destinatariosIds: [OUTRO.id],
    origemUsuarioId: LEAD.id,
  };
  assert.equal(shouldDeliverEvent({ userId: COLAB.id, perfil: 'COLABORADOR' }, evt), false);
  assert.equal(shouldDeliverEvent({ userId: OUTRO.id, perfil: 'COLABORADOR' }, evt), true);
  assert.equal(shouldDeliverEvent({ userId: LEAD.id, perfil: 'TECH_LEAD' }, evt), true);
  assert.equal(shouldDeliverEvent({ userId: TV.id, perfil: 'TV' }, evt), true);
});

test('COLABORADOR recebe 403 ao listar pastas do Artia e ao tentar criar atividade no Artia', async () => {
  const rPastas = await fetch(`${base}/api/artia/pastas`, comoUsuario(OUTRO));
  const rCriar = await fetch(
    `${base}/api/atividades`,
    comoUsuario(OUTRO, {
      method: 'POST',
      body: JSON.stringify({
        titulo: 'Tentativa criar no Artia',
        tipo: 'TRANSFORMACAO_DIGITAL',
        criarNoArtia: true,
        artiaFolderId: 500,
      }),
    })
  );
  assert.equal(rPastas.status, 403);
  assert.equal(rCriar.status, 403);
});

test('COLABORADOR recebe 403 em escrita direta no Artia e apontamento local quando não confirma participação (fail-closed)', async () => {
  chamadas['apontamentoHoras.create'] = [];
  const payloadHoras = JSON.stringify({
    dataApontamento: '2026-12-17',
    horaInicio: '09:00',
    horaFim: '10:00',
    descricao: 'Tentativa sem confirmação de participação',
    tipoApontamento: 'Período de Trabalho',
  });

  const rDireto = await fetch(
    `${base}/api/artia/atividades/999/apontamentos`,
    comoUsuario(OUTRO, { method: 'POST', body: payloadHoras })
  );
  const rComent = await fetch(
    `${base}/api/artia/atividades/999/comentarios`,
    comoUsuario(OUTRO, { method: 'POST', body: JSON.stringify({ comentario: 'Oi' }) })
  );
  const rStatus = await fetch(
    `${base}/api/artia/atividades/999/status`,
    comoUsuario(OUTRO, { method: 'PATCH', body: JSON.stringify({ customStatusId: 10001 }) })
  );
  const rLocal = await fetch(
    `${base}/api/atividades/${ATIVIDADE_DO_OUTRO}/apontamentos`,
    comoUsuario(OUTRO, { method: 'POST', body: payloadHoras })
  );

  assert.equal(rDireto.status, 403);
  assert.equal(rComent.status, 403);
  assert.equal(rStatus.status, 403);
  assert.equal(rLocal.status, 403);
  assert.equal(chamadas['apontamentoHoras.create'].length, 0);
});

test('apontamento direto concorrente no Artia devolve 409 sem enviar horas em dobro', async () => {
  const { buildTimeEntryLockKey, tryAcquireTimeEntryLock, releaseTimeEntryLock } = await import(
    '../src/services/artia.service'
  );
  const key = buildTimeEntryLockKey({
    usuarioId: LEAD.id,
    artiaActivityId: '999',
    dataApontamento: '2026-12-17',
    horaInicio: '09:00',
    horaFim: '10:30',
    horas: 1.5,
  });
  assert.equal(tryAcquireTimeEntryLock(key), true);
  assert.equal(tryAcquireTimeEntryLock(key), false);
  try {
    const res = await fetch(
      `${base}/api/artia/atividades/999/apontamentos`,
      comoUsuario(LEAD, {
        method: 'POST',
        body: JSON.stringify({
          dataApontamento: '2026-12-17',
          horaInicio: '09:00',
          horaFim: '10:30',
          descricao: 'Envio concorrente',
          tipoApontamento: 'Período de Trabalho',
        }),
      })
    );
    assert.equal(res.status, 409);
  } finally {
    releaseTimeEntryLock(key);
  }
});

test('PATCH /api/atividades/:id audita alteração de escopo e participantesIds e rejeita artiaCustomStatusId inválido', async () => {
  const rInvalido = await fetch(
    `${base}/api/atividades/${ATIVIDADE_ALOCADA_COLAB}`,
    comoUsuario(LEAD, {
      method: 'PATCH',
      body: JSON.stringify({ artiaCustomStatusId: -5 }),
    })
  );
  assert.equal(rInvalido.status, 400);

  chamadas['atividadeLog.create'] = [];
  const res = await fetch(
    `${base}/api/atividades/${ATIVIDADE_ALOCADA_COLAB}`,
    comoUsuario(LEAD, {
      method: 'PATCH',
      body: JSON.stringify({
        escopo: 'EQUIPE',
        participantesIds: [COLAB.id, LEAD.id],
      }),
    })
  );
  assert.equal(res.status, 200);
  const logs = chamadas['atividadeLog.create'] as Array<{
    data: { acao: string; valorAnterior: Record<string, unknown>; valorNovo: Record<string, unknown> };
  }>;
  const logAtualizacao = logs.find((l) => l.data.acao === 'ATUALIZACAO');
  assert.ok(logAtualizacao);
  assert.equal(logAtualizacao.data.valorAnterior.escopo, 'INDIVIDUAL');
  assert.equal(logAtualizacao.data.valorNovo.escopo, 'EQUIPE');
  assert.deepEqual(logAtualizacao.data.valorAnterior.participantesIds, [COLAB.id]);
  assert.deepEqual(
    logAtualizacao.data.valorNovo.participantesIds,
    [COLAB.id, LEAD.id].sort()
  );
});

test('isAtividadeArtiaEncerrada filtra status encerrados no Artia (ex.: Não realizado) e preserva abertas', async () => {
  const { isAtividadeArtiaEncerrada } = await import('../src/services/artia.service');
  const closingIds = new Set([101, 202]);

  assert.equal(
    isAtividadeArtiaEncerrada(
      { status: true, customStatus: { id: 999, statusName: 'Não realizado' } },
      closingIds
    ),
    true
  );
  assert.equal(
    isAtividadeArtiaEncerrada(
      { status: false, customStatus: { id: 101, statusName: 'Aprovado HML' } },
      closingIds
    ),
    true
  );
  assert.equal(
    isAtividadeArtiaEncerrada(
      { status: false, customStatus: { id: 300, statusName: 'Cancelado pelo cliente' } },
      closingIds
    ),
    true
  );
  assert.equal(
    isAtividadeArtiaEncerrada(
      { status: false, customStatus: { id: 301, statusName: 'Em Andamento' } },
      closingIds
    ),
    false
  );
  assert.equal(
    isAtividadeArtiaEncerrada(
      { status: 'false', customStatus: { id: 302, statusName: 'Homologação' } },
      closingIds
    ),
    false
  );
});

test('mapArtiaStatusToLocal e encontrarStatusArtiaParaLocal mapeiam status bidirecionalmente', async () => {
  const { mapArtiaStatusToLocal, encontrarStatusArtiaParaLocal } = await import(
    '../src/services/artia.service'
  );
  assert.equal(mapArtiaStatusToLocal('Em Andamento', false), 'ANDAMENTO');
  assert.equal(mapArtiaStatusToLocal('Homologação', false), 'PROCESSO_VALIDACAO');
  assert.equal(mapArtiaStatusToLocal('Pausado', false), 'ESPERA');
  assert.equal(mapArtiaStatusToLocal('Aprovado HML', true), 'CONCLUIDO');

  const statuses = [
    { id: 1, statusName: 'Pausado', closesActivity: false },
    { id: 2, statusName: 'Em Andamento', closesActivity: false },
    { id: 3, statusName: 'Homologação', closesActivity: false },
    { id: 4, statusName: 'Concluído', closesActivity: true },
  ];
  assert.equal(encontrarStatusArtiaParaLocal(statuses, 'ANDAMENTO')?.id, 2);
  assert.equal(encontrarStatusArtiaParaLocal(statuses, 'PROCESSO_VALIDACAO')?.id, 3);
  assert.equal(encontrarStatusArtiaParaLocal(statuses, 'ESPERA')?.id, 1);
  assert.equal(encontrarStatusArtiaParaLocal(statuses, 'CONCLUIDO')?.id, 4);
});

test('resolverNomeAutorApontamentoArtia usa userId real e nunca exibe conta de serviço (registeredBy)', async () => {
  const { resolverNomeAutorApontamentoArtia } = await import('../src/services/artia.service');
  const userMap = new Map<number, string>([[300, 'Colaborador Real']]);

  assert.equal(
    resolverNomeAutorApontamentoArtia(
      { userId: 300, registeredBy: { name: 'Conta Servico API' } },
      userMap
    ),
    'Colaborador Real'
  );
  assert.equal(
    resolverNomeAutorApontamentoArtia(
      { userId: 999, registeredBy: { name: 'Conta Servico API' } },
      userMap
    ),
    null
  );
  assert.equal(
    resolverNomeAutorApontamentoArtia(
      { userId: null, registeredBy: { name: 'Fallback Legado' } },
      userMap
    ),
    'Fallback Legado'
  );
});

test('GET /api/atividades/:id/apontamentos isola lançamentos do COLABORADOR mas libera visão geral ao TECH_LEAD', async () => {
  chamadas['apontamentoHoras.findMany'] = [];
  const rColab = await fetch(
    `${base}/api/atividades/${ATIVIDADE_ALOCADA_COLAB}/apontamentos`,
    comoUsuario(OUTRO)
  );
  assert.equal(rColab.status, 200);
  const whereColab = (chamadas['apontamentoHoras.findMany'][0] as { where: Record<string, unknown> })
    .where;
  assert.equal(whereColab.usuarioId, OUTRO.id);

  chamadas['apontamentoHoras.findMany'] = [];
  const rLead = await fetch(
    `${base}/api/atividades/${ATIVIDADE_ALOCADA_COLAB}/apontamentos`,
    comoUsuario(LEAD)
  );
  assert.equal(rLead.status, 200);
  const whereLead = (chamadas['apontamentoHoras.findMany'][0] as { where: Record<string, unknown> })
    .where;
  assert.equal(whereLead.usuarioId, undefined);
});

test('glpiTicketId gera link https:// seguro automaticamente e bloqueia injeções/IDs inválidos', async () => {
  const { buildGlpiTicketUrl } = await import('../src/services/glpi.service');
  assert.equal(
    buildGlpiTicketUrl('9156', 'https://glpi.exemplo.local/'),
    'https://glpi.exemplo.local/front/ticket.form.php?id=9156'
  );
  assert.equal(buildGlpiTicketUrl('9156', 'http://glpi.inseguro.local'), null);
  assert.equal(buildGlpiTicketUrl('9156&evil=1', 'https://glpi.exemplo.local'), null);
  assert.equal(buildGlpiTicketUrl('../admin', 'https://glpi.exemplo.local'), null);

  assert.equal(
    validar({ titulo: 'Chamado válido', tipo: 'CONTATO_GLPI', glpiTicketId: '9156' }).success,
    true
  );
  assert.equal(
    validar({ titulo: 'Injeção query', tipo: 'CONTATO_GLPI', glpiTicketId: '9156&redirect=x' }).success,
    false
  );
  assert.equal(
    validar({ titulo: 'Injeção path', tipo: 'CONTATO_GLPI', glpiTicketId: '../123' }).success,
    false
  );

  chamadas['atividade.create'] = [];
  const res = await fetch(
    `${base}/api/atividades`,
    comoUsuario(OUTRO, {
      method: 'POST',
      body: JSON.stringify({
        titulo: 'Atividade com ID GLPI',
        tipo: 'CONTATO_GLPI',
        glpiTicketId: '9156',
      }),
    })
  );
  assert.equal(res.status, 201);
  const created = chamadas['atividade.create'][0] as { data: { linkGlpi: string | null } };
  assert.equal(created.data.linkGlpi, 'https://glpi.exemplo.local/front/ticket.form.php?id=9156');
});

test('POST /api/artia/atividades/:id/apontamentos devolve 400 ao enviar autorizador fora de Hora Extra', async () => {
  const res = await fetch(
    `${base}/api/artia/atividades/999/apontamentos`,
    comoUsuario(LEAD, {
      method: 'POST',
      body: JSON.stringify({
        dataApontamento: '2026-12-18',
        horaInicio: '09:00',
        horaFim: '10:00',
        descricao: 'Trabalho comum',
        tipoApontamento: 'Período de Trabalho',
        autorizadoPor: 'Gestor Alpha',
      }),
    })
  );
  assert.equal(res.status, 400);
});

test('conta TV recebe 403 ao listar, editar ou apagar apontamentos no Artia', async () => {
  const rGet = await fetch(`${base}/api/artia/apontamentos`, comoUsuario(TV));
  const rPatch = await fetch(
    `${base}/api/artia/apontamentos/999`,
    comoUsuario(TV, { method: 'PATCH', body: '{}' })
  );
  const rDel = await fetch(
    `${base}/api/artia/apontamentos/999`,
    comoUsuario(TV, { method: 'DELETE' })
  );
  assert.equal(rGet.status, 403);
  assert.equal(rPatch.status, 403);
  assert.equal(rDel.status, 403);
});

test('GET /api/artia/apontamentos valida período e activityId', async () => {
  const rMeio = await fetch(
    `${base}/api/artia/apontamentos?dataInicio=2026-12-01`,
    comoUsuario(LEAD)
  );
  const rInvertido = await fetch(
    `${base}/api/artia/apontamentos?dataInicio=2026-12-18&dataFim=2026-12-01`,
    comoUsuario(LEAD)
  );
  const rActInv = await fetch(
    `${base}/api/artia/apontamentos?activityId=abc`,
    comoUsuario(LEAD)
  );
  assert.equal(rMeio.status, 400);
  assert.equal(rInvertido.status, 400);
  assert.equal(rActInv.status, 400);
});

test('ARTIA_READ_ONLY=true bloqueia edição (PATCH) e exclusão (DELETE) de apontamento com 409', async () => {
  const { env } = await import('../src/config/env');
  env.ARTIA_READ_ONLY = true;
  try {
    const rPatch = await fetch(
      `${base}/api/artia/apontamentos/999`,
      comoUsuario(LEAD, {
        method: 'PATCH',
        body: JSON.stringify({
          dataApontamento: '2026-12-18',
          horaInicio: '09:00',
          horaFim: '10:00',
          descricao: 'Tentativa edição read-only',
          tipoApontamento: 'Período de Trabalho',
        }),
      })
    );
    const rDel = await fetch(
      `${base}/api/artia/apontamentos/999`,
      comoUsuario(LEAD, { method: 'DELETE' })
    );
    assert.equal(rPatch.status, 409);
    assert.equal(rDel.status, 409);
  } finally {
    env.ARTIA_READ_ONLY = false;
  }
});

test('PATCH e DELETE /api/artia/apontamentos/:id bloqueiam COLABORADOR em modo fail-closed e validam autorizador', async () => {
  const rAutInvalido = await fetch(
    `${base}/api/artia/apontamentos/999`,
    comoUsuario(LEAD, {
      method: 'PATCH',
      body: JSON.stringify({
        dataApontamento: '2026-12-18',
        horaInicio: '09:00',
        horaFim: '10:00',
        descricao: 'Edição com autorizador indevido',
        tipoApontamento: 'Período de Trabalho',
        autorizadoPor: 'Gestor Alpha',
      }),
    })
  );
  assert.equal(rAutInvalido.status, 400);

  const rColabPatch = await fetch(
    `${base}/api/artia/apontamentos/999`,
    comoUsuario(OUTRO, {
      method: 'PATCH',
      body: JSON.stringify({
        dataApontamento: '2026-12-18',
        horaInicio: '09:00',
        horaFim: '10:00',
        descricao: 'Edição sem confirmação Artia',
        tipoApontamento: 'Período de Trabalho',
      }),
    })
  );
  const rColabDel = await fetch(
    `${base}/api/artia/apontamentos/999`,
    comoUsuario(OUTRO, { method: 'DELETE' })
  );
  assert.equal(rColabPatch.status, 403);
  assert.equal(rColabDel.status, 403);
});

test('montarCamposPersonalizadosApontamento com incluirJustificativaVazia limpa Autorizado_por e Justificativa na edição', async () => {
  const { montarCamposPersonalizadosApontamento } = await import('../src/services/artia.service');
  const fields = [
    {
      id: '1001',
      hash: 'hash-tipo',
      tableLabel: 'Tipo de Apontamento',
      format: 'SELECT',
      required: true,
      multiple: false,
      options: ['Período de Trabalho', 'Hora Extra', 'Ausência'],
    },
    {
      id: '1002',
      hash: 'hash-aut',
      tableLabel: 'Autorizado_por',
      format: 'SELECT',
      required: false,
      multiple: false,
      options: ['Gestor Alpha'],
    },
    {
      id: '1003',
      hash: 'hash-just',
      tableLabel: 'Justificativa',
      format: 'STRING',
      required: false,
      multiple: false,
      options: null,
    },
  ];
  const res = montarCamposPersonalizadosApontamento(fields, {
    tipoApontamento: 'Período de Trabalho',
    autorizadoPor: null,
    justificativa: null,
    incluirJustificativaVazia: true,
  });
  assert.deepEqual(res.customFields, [
    { hashField: 'hash-tipo', value: 'Período de Trabalho' },
    { hashField: 'hash-aut', value: '' },
    { hashField: 'hash-just', value: '' },
  ]);
});

test('DELETE /api/atividades/:id/apontamentos/:apontamentoId bloqueia apagar lançamento de terceiro (403) ou já sincronizado (409)', async () => {
  const rOutro = await fetch(
    `${base}/api/atividades/${ATIVIDADE_ALOCADA_COLAB}/apontamentos/99999999-9999-4999-8999-999999999999`,
    comoUsuario(OUTRO, { method: 'DELETE' })
  );
  const rSync = await fetch(
    `${base}/api/atividades/${ATIVIDADE_ALOCADA_COLAB}/apontamentos/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa`,
    comoUsuario(OUTRO, { method: 'DELETE' })
  );
  assert.equal(rOutro.status, 403);
  assert.equal(rSync.status, 409);
});

test('conectividadeLog sanitiza endpoint/segredos e classifica status HTTP corretamente', async () => {
  const {
    sanitizarEndpointLog,
    classificarStatusHttpConectividade,
    registrarLogConectividade,
  } = await import('../src/services/conectividadeLog.service');
  const { ServicoConectividade, StatusConectividade } = await import('@prisma/client');

  assert.equal(
    sanitizarEndpointLog('https://user:pass@api.artia.com/graphql?token=segredo#frag'),
    'https://api.artia.com/graphql'
  );
  assert.equal(classificarStatusHttpConectividade(200), StatusConectividade.OK);
  assert.equal(classificarStatusHttpConectividade(503), StatusConectividade.INDISPONIVEL);
  assert.equal(classificarStatusHttpConectividade(401), StatusConectividade.ERRO_AUTENTICACAO);
  assert.equal(classificarStatusHttpConectividade(null, true), StatusConectividade.TIMEOUT);

  chamadas['conectividadeLog.create'] = [];
  await registrarLogConectividade({
    servico: ServicoConectividade.ARTIA_AUTH,
    status: StatusConectividade.INDISPONIVEL,
    operacao: 'authenticationByClient',
    endpoint: 'https://user:pass@api.artia.com/graphql?secret=abc',
    httpStatus: 503,
    latenciaMs: 120.7,
    requestId: 'req-123',
    mensagem: 'Falha com Bearer meuTokenSecreto123',
    detalhes: { token: 'vazamento', server: 'cloudflare' },
  });

  assert.equal(chamadas['conectividadeLog.create'].length, 1);
  const created = chamadas['conectividadeLog.create'][0] as {
    data: {
      endpoint: string;
      latenciaMs: number;
      mensagem: string;
      detalhes: { token: string; server: string };
    };
  };
  assert.equal(created.data.endpoint, 'https://api.artia.com/graphql');
  assert.equal(created.data.latenciaMs, 121);
  assert.equal(created.data.mensagem.includes('meuTokenSecreto123'), false);
  assert.equal(created.data.detalhes.token, '[REDACTED]');
  assert.equal(created.data.detalhes.server, 'cloudflare');
});

test('GET /api/logs/conectividade exige TECH_LEAD (401 anônimo, 403 COLABORADOR/TV, 200 TECH_LEAD) e valida filtros', async () => {
  const rAnon = await fetch(`${base}/api/logs/conectividade`);
  const rColab = await fetch(`${base}/api/logs/conectividade`, comoUsuario(OUTRO));
  const rTv = await fetch(`${base}/api/logs/conectividade`, comoUsuario(TV));
  const rLead = await fetch(
    `${base}/api/logs/conectividade?servico=ARTIA_AUTH&status=INDISPONIVEL&limit=20`,
    comoUsuario(LEAD)
  );
  const rInv = await fetch(
    `${base}/api/logs/conectividade?servico=INVALIDO`,
    comoUsuario(LEAD)
  );

  assert.equal(rAnon.status, 401);
  assert.equal(rColab.status, 403);
  assert.equal(rTv.status, 403);
  assert.equal(rLead.status, 200);
  assert.equal(rInv.status, 400);
});

test('GET /api/integracoes/conectividade permite COLABORADOR/TECH_LEAD, bloqueia anônimo (401) e TV (403), sem vazar segredos', async () => {
  const { resetarCacheConectividade } = await import(
    '../src/services/conectividadeCheck.service'
  );
  const { env } = await import('../src/config/env');
  const prevUrl = env.ARTIA_API_URL;
  const prevClientId = env.ARTIA_CLIENT_ID;
  const prevClientSecret = env.ARTIA_CLIENT_SECRET;
  const prevToken = env.ARTIA_API_TOKEN;
  const prevGlpiApi = env.GLPI_API_URL;
  const prevGlpiWeb = env.GLPI_WEB_URL;

  try {
    resetarCacheConectividade();
    env.ARTIA_CLIENT_ID = '';
    env.ARTIA_CLIENT_SECRET = '';
    env.ARTIA_API_TOKEN = '';
    env.GLPI_API_URL = '';
    env.GLPI_WEB_URL = '';

    const rAnon = await fetch(`${base}/api/integracoes/conectividade`);
    const rTv = await fetch(`${base}/api/integracoes/conectividade`, comoUsuario(TV));
    const rColab = await fetch(`${base}/api/integracoes/conectividade`, comoUsuario(OUTRO));
    const rLead = await fetch(`${base}/api/integracoes/conectividade`, comoUsuario(LEAD));

    assert.equal(rAnon.status, 401);
    assert.equal(rTv.status, 403);
    assert.equal(rColab.status, 200);
    assert.equal(rLead.status, 200);

    const body = (await rColab.json()) as {
      artia: { status: string; conectado: boolean };
      glpi: { status: string; conectado: boolean };
      ultimosEventos: unknown[];
    };
    assert.equal(body.artia.status, 'NAO_CONFIGURADO');
    assert.equal(body.glpi.status, 'NAO_CONFIGURADO');
    assert.equal(Array.isArray(body.ultimosEventos), true);
  } finally {
    env.ARTIA_API_URL = prevUrl;
    env.ARTIA_CLIENT_ID = prevClientId;
    env.ARTIA_CLIENT_SECRET = prevClientSecret;
    env.ARTIA_API_TOKEN = prevToken;
    env.GLPI_API_URL = prevGlpiApi;
    env.GLPI_WEB_URL = prevGlpiWeb;
    resetarCacheConectividade();
  }
});

test('conta TV recebe 403 ao alterar painel ou ler logs em /api/paineis', async () => {
  const painelId = '66666666-6666-4666-8666-666666666666';
  const rPatch = await fetch(
    `${base}/api/paineis/${painelId}`,
    comoUsuario(TV, { method: 'PATCH', body: JSON.stringify({ estado: 'VALIDACAO' }) })
  );
  const rLogs = await fetch(`${base}/api/paineis/${painelId}/logs`, comoUsuario(TV));
  assert.equal(rPatch.status, 403);
  assert.equal(rLogs.status, 403);
});

test('POST /api/paineis/:id/pendencias rejeita links não-HTTPS (ex.: javascript:) com 400', async () => {
  const painelId = '66666666-6666-4666-8666-666666666666';
  const rJs = await fetch(
    `${base}/api/paineis/${painelId}/pendencias`,
    comoUsuario(OUTRO, {
      method: 'POST',
      body: JSON.stringify({
        chamadoMudanca: '8026',
        linkValidacao: 'javascript:alert(1)',
      }),
    })
  );
  const rHttp = await fetch(
    `${base}/api/paineis/${painelId}/pendencias`,
    comoUsuario(OUTRO, {
      method: 'POST',
      body: JSON.stringify({
        chamadoMudanca: '8026',
        linkCommit: 'http://inseguro.local/commit/1',
      }),
    })
  );
  assert.equal(rJs.status, 400);
  assert.equal(rHttp.status, 400);
});

const postJson = (caminho: string, body: unknown) =>
  fetch(`${base}${caminho}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

test('falhas de login em uma conta não bloqueiam as outras, e logins corretos não contam', async () => {
  const falhar = (email: string) => postJson('/api/auth/login', { email, senha: '1' });
  for (let i = 0; i < 10; i++) assert.equal((await falhar('alvo@t.local')).status, 400);
  assert.equal((await falhar('ALVO@t.local ')).status, 429);
  assert.equal((await falhar('colega@t.local')).status, 400);

  for (let i = 0; i < 12; i++) {
    const res = await postJson('/api/auth/login', { email: EMAIL_COM_CONTA, senha: 'senha-certa' });
    assert.equal(res.status, 200);
  }
});

test('limite de login agrupa endereços IPv6 da mesma faixa', async () => {
  const { default: express } = await import('express');
  const { loginRateLimiter } = await import('../src/middleware/rateLimit');
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json());
  app.post('/', ...loginRateLimiter, (_req, res) => void res.status(401).end());
  const s = app.listen(0);
  try {
    const url = `http://127.0.0.1:${(s.address() as AddressInfo).port}/`;
    const tentar = async (ip: string) =>
      (
        await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip },
          body: JSON.stringify({ email: 'v6@t.local' }),
        })
      ).status;
    for (let i = 1; i <= 10; i++) assert.equal(await tentar(`2001:db8:0:1::${i.toString(16)}`), 401);
    assert.equal(await tentar('2001:db8:0:1::ff'), 429);
    assert.equal(await tentar('2001:db8:ffff:1::1'), 401);
  } finally {
    s.close();
  }
});

test('pedido de cadastro responde igual para e-mail com e sem conta, e só o sem conta gera código', async () => {
  codigoAtivo = null;
  const avisos: string[] = [];
  const original = console.warn;
  console.warn = (msg: string) => void avisos.push(msg);
  try {
    const pedir = async (email: string) => {
      const res = await postJson('/api/auth/register/request-token', { nome: 'Fulano', email });
      const { expiraEm, ...corpo } = (await res.json()) as Record<string, unknown>;
      return { status: res.status, corpo, temExpiracao: typeof expiraEm };
    };
    const semConta = await pedir('sem-conta@t.local');
    const comConta = await pedir(EMAIL_COM_CONTA);
    assert.equal(semConta.status, 201);
    assert.deepEqual(comConta, semConta);
    assert.match(avisos[0], /\d{6}/);
    assert.match(avisos[1], /já tem conta/);
    assert.doesNotMatch(avisos[1], /\d{6}/);
  } finally {
    console.warn = original;
  }
});

test('nome com quebra de linha é recusado no cadastro (não forja linhas no e-mail de aprovação)', async () => {
  const res = await postJson('/api/auth/register/request-token', {
    nome: 'João\nPerfil solicitado: outro',
    email: 'quebra@t.local',
  });
  assert.equal(res.status, 400);
});

test('nome igual ao de um colega não assume a identidade dele no Artia', async () => {
  const { encontrarUsuarioArtiaNaLista } = await import('../src/services/artia.service');
  const lista = [{ id: '1', userId: 7, name: 'Maria Souza', email: 'maria@emp.local' }];
  assert.equal(
    encontrarUsuarioArtiaNaLista(lista, { nome: 'Maria Souza', email: 'outra@emp.local' }),
    undefined
  );
});

test('eventos em tempo real fecham no logout, na troca de perfil e quando o token expira', async () => {
  const { prisma } = await import('../src/lib/prisma');
  const { default: jwt } = await import('jsonwebtoken');
  Object.assign(prisma.usuario, {
    update: async ({ where, data }: any) => ({ id: where.id, ...data }),
  });
  const fechou = async (cookie: string, acao: () => Promise<unknown>) => {
    const res = await fetch(`${base}/api/events`, { headers: { Cookie: cookie } });
    const leitor = res.body!.getReader();
    await leitor.read(); // evento "connected"
    await acao();
    let limite: NodeJS.Timeout;
    const resultado = await Promise.race([
      leitor.read().then((r) => r.done),
      new Promise<boolean>((r) => (limite = setTimeout(() => r(false), 4000))),
    ]);
    clearTimeout(limite!);
    await leitor.cancel();
    return resultado;
  };
  // Expiração própria: sign() no mesmo segundo repetiria o token já revogado por outro teste
  const cookieDe = (u: { id: string }, expiresIn: number) =>
    `flowsync_session=${jwt.sign({ sub: u.id }, process.env.JWT_SECRET!, { expiresIn })}`;

  const deLogout = cookieDe(COLAB, 1234);
  assert.equal(
    await fechou(deLogout, () =>
      fetch(`${base}/api/auth/logout`, { method: 'POST', headers: { Cookie: deLogout } })
    ),
    true
  );
  assert.equal(
    await fechou(cookieDe(OUTRO, 1234), () =>
      fetch(
        `${base}/api/usuarios/${OUTRO.id}/perfil`,
        comoUsuario(LEAD, { method: 'PATCH', body: JSON.stringify({ perfil: 'COLABORADOR' }) })
      )
    ),
    true
  );
  assert.equal(await fechou(cookieDe(COLAB, 2), async () => {}), true);
});

test('painéis: vínculo protegido, regra de Produção completa e dados de terceiros ocultos', async () => {
  const { prisma } = await import('../src/lib/prisma');
  const painelId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const pendenciaId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  const atividade = {
    id: ATIVIDADE_DO_OUTRO,
    titulo: 'Atividade do outro',
    tipo: 'PAINEL',
    status: 'ANDAMENTO',
    responsavelId: OUTRO.id,
    participantes: [],
  };
  const pendencia: any = { id: pendenciaId, painelId, pendente: true, chamadoMudanca: '#1', atividadeId: null, atividadeRef: '#12345678', atividade: null };
  const painel: any = { id: painelId, estado: 'VALIDACAO', atividadeId: atividade.id, atividadeRef: null, atividade, pendencias: [{ ...pendencia, atividade }] };
  let includeListagem: any;
  const modelos = {
    painel: {
      findMany: async (arg: any) => ((includeListagem = arg.include), [painel]),
      findUnique: async () => painel,
      findUniqueOrThrow: async () => painel,
      update: async ({ data }: any) => Object.assign(painel, data),
    },
    painelPendencia: {
      findFirst: async () => ({ ...pendencia }),
      count: async () => 0,
      update: async ({ data }: any) => Object.assign(pendencia, data),
    },
    painelLog: { create: async () => ({}) },
  };
  const transacaoOriginal = prisma.$transaction;
  Object.assign(prisma, modelos, { $transaction: async (fn: any) => fn(modelos) });
  const editar = (u: { id: string; perfil: string }, body: unknown) =>
    fetch(
      `${base}/api/paineis/${painelId}/pendencias/${pendenciaId}`,
      comoUsuario(u, { method: 'PATCH', body: JSON.stringify(body) })
    );
  const fetchOriginal = globalThis.fetch;
  try {
    // Listagem: sem logs para ninguém, e título só para quem atua na atividade
    const listar = async (u: { id: string; perfil: string }) => {
      const res = await fetch(`${base}/api/paineis`, comoUsuario(u));
      return ((await res.json()) as any).paineis[0];
    };
    const visaoColab = await listar(COLAB);
    assert.equal(includeListagem.logs, undefined);
    assert.equal(visaoColab.atividade, null);
    assert.equal(visaoColab.pendencias[0].atividade, null);
    const visaoOutro = await listar(OUTRO);
    assert.equal(visaoOutro.atividade.titulo, 'Atividade do outro');
    assert.equal('responsavelId' in visaoOutro.atividade, false);

    // COLABORADOR edita o chamado reenviando o mesmo vínculo, mas não o troca nem remove
    assert.equal((await editar(COLAB, { atividadeRef: null })).status, 403);
    assert.equal((await editar(COLAB, { atividadeId: ATIVIDADE_ALOCADA_COLAB })).status, 403);
    assert.equal(
      (await editar(COLAB, { atividadeId: null, atividadeRef: '#12345678', observacao: 'ok' })).status,
      200
    );
    assert.equal((await editar(LEAD, { atividadeRef: null })).status, 200);

    // Chamado sem vínculo, mas o painel tem uma atividade aberta no Artia: não vai para Produção
    painel.atividadeRef = '#87654321';
    painel.atividade = null;
    let statusArtia = 'Em andamento';
    globalThis.fetch = (async (url: any, init: any) => {
      if (String(url).startsWith(base)) return fetchOriginal(url, init);
      return new Response(
        JSON.stringify({
          data: {
            authenticationByClient: { token: 'x' },
            showActivity: { id: '87654321', customStatus: { statusName: statusArtia } },
          },
        })
      );
    }) as typeof fetch;
    const { env } = await import('../src/config/env');
    const { resetarCircuitBreakerArtia } = await import('../src/services/artia.service');
    resetarCircuitBreakerArtia();
    const tokenOriginal = env.ARTIA_API_TOKEN;
    env.ARTIA_API_TOKEN = 'token-de-teste';
    try {
      const recusa = await editar(COLAB, { pendente: false });
      assert.equal(recusa.status, 400);
      const { error } = (await recusa.json()) as { error: string };
      assert.match(error, /#87654321/);
      assert.doesNotMatch(error, /Em andamento/);
      assert.equal(painel.estado, 'VALIDACAO');
      statusArtia = 'Concluído';
      assert.equal((await editar(COLAB, { pendente: false })).status, 200);
      assert.equal(painel.estado, 'PRODUCAO');
    } finally {
      env.ARTIA_API_TOKEN = tokenOriginal;
    }
  } finally {
    globalThis.fetch = fetchOriginal;
    Object.assign(prisma, { $transaction: transacaoOriginal });
  }
});

test('apontamentos não carregam a foto (base64) da pessoa em cada lançamento', async () => {
  chamadas['apontamentoHoras.findMany'] = [];
  const res = await fetch(`${base}/api/atividades/${ATIVIDADE_ALOCADA_COLAB}/apontamentos`, comoUsuario(LEAD));
  assert.equal(res.status, 200);
  const arg = chamadas['apontamentoHoras.findMany'][0] as any;
  assert.deepEqual(arg.include.usuario.select, { id: true, nome: true, perfil: true });
});

test('ambiente: banco exige certificado válido, e produção recusa origem http na rede', async () => {
  const { env, envSchema } = await import('../src/config/env');
  assert.match(env.DATABASE_URL, /&sslaccept=strict$/);
  const valido = (extra: Record<string, string>) =>
    envSchema.safeParse({
      DATABASE_URL: 'postgresql://u:s@h/db?sslmode=require',
      JWT_SECRET: 'x'.repeat(40),
      ...extra,
    }).success;
  assert.equal(valido({ DATABASE_URL: 'postgresql://u:s@h/db?sslmode=require&sslaccept=accept_invalid_certs' }), false);
  assert.equal(valido({ CORS_ORIGIN: 'http://10.0.0.5:5173' }), true);
  assert.equal(valido({ NODE_ENV: 'production', CORS_ORIGIN: 'http://10.0.0.5:5173' }), false);
  assert.equal(valido({ NODE_ENV: 'production', CORS_ORIGIN: 'https://10.0.0.5:3333,http://localhost:5173' }), true);
  assert.equal(valido({ TLS_CERT_PATH: 'c.pem' }), false);
});

test('busca no Artia: COLABORADOR só pesquisa as atividades em que participa', async () => {
  const { env } = await import('../src/config/env');
  const { buscarAtividadesArtia, resetarCircuitBreakerArtia, invalidarCacheArtia } = await import('../src/services/artia.service');
  const fetchOriginal = globalThis.fetch;
  const tokenOriginal = env.ARTIA_API_TOKEN;
  const buscas: any[] = [];
  globalThis.fetch = (async (_url: any, init: any) => {
    const body = JSON.parse(init.body);
    if (body.query.includes('SearchArtiaActivities')) buscas.push(body);
    return new Response(
      JSON.stringify({
        data: {
          listingOrganizationUsers: [{ id: '1', userId: 7, name: 'Maria', email: 'maria@emp.local' }],
          listingActivitiesV2: { activities: [{ id: '55', title: 'Minha', folderId: 1 }] },
        },
      })
    );
  }) as typeof fetch;
  env.ARTIA_API_TOKEN = 'token-de-teste';
  resetarCircuitBreakerArtia();
  invalidarCacheArtia();
  try {
    const pessoa = (perfil: any, email: string) => ({ perfil, nome: 'Maria', email });
    assert.equal((await buscarAtividadesArtia(pessoa('COLABORADOR', 'maria@emp.local'), 'Minha')).length, 1);
    assert.match(buscas[0].query, /participantUserIds: \$userIds/);
    assert.deepEqual(buscas[0].variables.userIds, [7]);
    // Sem usuário correspondente no Artia, nada é pesquisado
    assert.deepEqual(await buscarAtividadesArtia(pessoa('COLABORADOR', 'fora@emp.local'), 'Minha'), []);
    assert.equal(buscas.length, 1);
    await buscarAtividadesArtia(pessoa('TECH_LEAD', 'lead@emp.local'), 'Minha');
    assert.doesNotMatch(buscas[1].query, /participantUserIds/);
  } finally {
    globalThis.fetch = fetchOriginal;
    env.ARTIA_API_TOKEN = tokenOriginal;
    invalidarCacheArtia();
  }
});
