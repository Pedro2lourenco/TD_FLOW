import path from 'path';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import { Perfil, PrismaClient } from '@prisma/client';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const prisma = new PrismaClient();

/**
 * Cria/atualiza as contas iniciais de TECH_LEAD e TV, apenas quando informadas via
 * variáveis de ambiente. Não apaga nada: a antiga limpeza de "demonstração" por título
 * removia também atividades reais (e seus logs) com o mesmo nome.
 */
const PAINEIS_INICIAIS: Array<{ projeto: string; categoria: string; nome: string }> = [
  // São Lourenço — Equipes Multiprofissionais
  { projeto: 'São Lourenço', categoria: 'Equipes Multiprofissionais', nome: 'Ações interprofissionais' },
  { projeto: 'São Lourenço', categoria: 'Equipes Multiprofissionais', nome: 'Média de atendimento por eMulti' },
  // São Lourenço — Estratégia Saúde da Família
  { projeto: 'São Lourenço', categoria: 'Estratégia Saúde da Família', nome: 'Acesso à atenção primária à saúde' },
  { projeto: 'São Lourenço', categoria: 'Estratégia Saúde da Família', nome: 'Cuidado da gestante' },
  { projeto: 'São Lourenço', categoria: 'Estratégia Saúde da Família', nome: 'Cuidado da pessoa com diabetes' },
  { projeto: 'São Lourenço', categoria: 'Estratégia Saúde da Família', nome: 'Cuidado da pessoa com hipertensão' },
  { projeto: 'São Lourenço', categoria: 'Estratégia Saúde da Família', nome: 'Cuidado da pessoa idosa' },
  { projeto: 'São Lourenço', categoria: 'Estratégia Saúde da Família', nome: 'Cuidado da saúde da mulher' },
  { projeto: 'São Lourenço', categoria: 'Estratégia Saúde da Família', nome: 'Cuidado no desenvolvimento infantil' },
  // São Lourenço — Geral
  { projeto: 'São Lourenço', categoria: 'Geral', nome: 'Acesso - integralidade' },
  { projeto: 'São Lourenço', categoria: 'Geral', nome: 'Captação ponderada' },
  { projeto: 'São Lourenço', categoria: 'Geral', nome: 'Cidadãos' },
  { projeto: 'São Lourenço', categoria: 'Geral', nome: 'Duplicidade de cidadãos' },
  // São Lourenço — Produção
  { projeto: 'São Lourenço', categoria: 'Produção', nome: 'Condições por endereço' },
  { projeto: 'São Lourenço', categoria: 'Produção', nome: 'Condições por equipe' },
  { projeto: 'São Lourenço', categoria: 'Produção', nome: 'Consolidado' },
  { projeto: 'São Lourenço', categoria: 'Produção', nome: 'Informatiza APS' },
  { projeto: 'São Lourenço', categoria: 'Produção', nome: 'Procedimentos' },
  { projeto: 'São Lourenço', categoria: 'Produção', nome: 'Vacinas' },
  // São Lourenço — Saúde Bucal
  { projeto: 'São Lourenço', categoria: 'Saúde Bucal', nome: 'Escovação supervisionada' },
  { projeto: 'São Lourenço', categoria: 'Saúde Bucal', nome: 'Primeira consulta' },
  { projeto: 'São Lourenço', categoria: 'Saúde Bucal', nome: 'Procedimentos preventivos' },
  { projeto: 'São Lourenço', categoria: 'Saúde Bucal', nome: 'Taxa de exodontia' },
  { projeto: 'São Lourenço', categoria: 'Saúde Bucal', nome: 'Tratamento restaurador atraumático' },
  { projeto: 'São Lourenço', categoria: 'Saúde Bucal', nome: 'Tratamentos concluídos' },
  // São Lourenço — Vínculos e Acompanhamento
  { projeto: 'São Lourenço', categoria: 'Vínculos e Acompanhamento', nome: 'Acompanhamento' },
  { projeto: 'São Lourenço', categoria: 'Vínculos e Acompanhamento', nome: 'Atualização de cadastro' },
];

async function main() {
  console.log('Preparando banco do FlowSync para ambiente de teste real...');

  // Seed idempotente do catálogo de painéis (não sobrescreve estado nem histórico existente)
  for (const p of PAINEIS_INICIAIS) {
    await prisma.painel.upsert({
      where: {
        projeto_categoria_nome: {
          projeto: p.projeto,
          categoria: p.categoria,
          nome: p.nome,
        },
      },
      update: {},
      create: p,
    });
  }
  console.log(`Catálogo de painéis verificado (${PAINEIS_INICIAIS.length} painéis).`);

  // Bootstrap opcional de Tech Lead via variáveis de ambiente
  const leadEmail = process.env.BOOTSTRAP_TECH_LEAD_EMAIL?.trim().toLowerCase();
  const leadPass = process.env.BOOTSTRAP_TECH_LEAD_PASSWORD?.trim();
  const leadNome = process.env.BOOTSTRAP_TECH_LEAD_NOME?.trim() || 'Tech Lead';

  if (leadEmail && leadPass) {
    const senhaHash = await bcrypt.hash(leadPass, 12);
    await prisma.usuario.upsert({
      where: { email: leadEmail },
      update: { nome: leadNome, perfil: Perfil.TECH_LEAD, ativo: true, senhaHash },
      create: {
        nome: leadNome,
        email: leadEmail,
        senhaHash,
        perfil: Perfil.TECH_LEAD,
      },
    });
    console.log(`Conta TECH_LEAD configurada: ${leadEmail}`);
  }

  // Bootstrap opcional da conta dedicada TV via variáveis de ambiente
  const tvEmail = process.env.TV_ACCOUNT_EMAIL?.trim().toLowerCase();
  const tvPass = process.env.TV_ACCOUNT_PASSWORD?.trim();
  const tvNome = process.env.TV_ACCOUNT_NOME?.trim() || 'Telão da Equipe (TV)';

  if (tvEmail && tvPass) {
    const senhaHash = await bcrypt.hash(tvPass, 12);
    await prisma.usuario.upsert({
      where: { email: tvEmail },
      update: { nome: tvNome, perfil: Perfil.TV, ativo: true, senhaHash },
      create: {
        nome: tvNome,
        email: tvEmail,
        senhaHash,
        perfil: Perfil.TV,
      },
    });
    console.log(`Conta TV configurada: ${tvEmail}`);
  }

  console.log('Ambiente pronto para operação com dados reais (sem mocks).');
}

main()
  .catch((err) => {
    console.error('Erro ao preparar banco:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
