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
const LEAD = { id: '66666666-6666-4666-8666-666666666666', perfil: 'TECH_LEAD' };
const USUARIOS = [COLAB, OUTRO, TV, LEAD];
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
  };
  Object.assign(prisma, {
    $transaction: registra('$transaction', async (fn: (tx: typeof txMock) => Promise<unknown>) =>
      fn(txMock)
    ),
    usuario: {
      findUnique: registra('usuario.findUnique', ({ where }) => {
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

  const ok = apontamentoPayloadSchema.safeParse({
    dataApontamento: '2026-12-17',
    horaInicio: '08:30',
    horaFim: '11:00',
    descricao: 'Desenvolvimento do módulo de apontamentos',
    tipoApontamento: 'Período de Trabalho',
    autorizadoPor: 'Gestor Alpha',
  });
  assert.equal(ok.success, true);
  if (ok.success) {
    assert.equal(ok.data.horas, 2.5);
    assert.equal(ok.data.autorizadoPor, 'Gestor Alpha');
  }

  const inv = apontamentoPayloadSchema.safeParse({
    dataApontamento: '2026-12-17',
    horaInicio: '11:00',
    horaFim: '09:00',
    descricao: 'Horário invertido',
  });
  assert.equal(inv.success, false);
});

test('montarCamposPersonalizadosApontamento valida opções do Artia e define kindOfHours', async () => {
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

  const extra = montarCamposPersonalizadosApontamento(fields, {
    tipoApontamento: 'Hora Extra',
    autorizadoPor: 'Gestor Alpha',
    justificativa: 'Deploy emergencial',
  });
  assert.equal(extra.kindOfHours, 'extra');
  assert.equal(extra.customFields.length, 3);
  assert.deepEqual(extra.customFields[0], { hashField: 'hash-tipo', value: 'Hora Extra' });

  assert.throws(() =>
    montarCamposPersonalizadosApontamento(fields, {
      tipoApontamento: 'Período de Trabalho',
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
