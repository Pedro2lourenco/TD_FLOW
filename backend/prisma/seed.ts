import path from 'path';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import { Perfil, PrismaClient } from '@prisma/client';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const prisma = new PrismaClient();

const DEMO_TITLES = [
  'API de Integração ERP v2',
  'Painel Executivo de SLA Operacional',
  'Automação de Onboarding de Fornecedores',
  'Ajuste de permissão de acesso VPN - Financeiro',
];

const DEMO_EMAILS = [
  'ana@flowsync.local',
  'bruno@flowsync.local',
];

/**
 * Script de preparação de ambiente limpo (sem atividades fictícias/mockadas).
 * - Remove dados de demonstração antigos se existirem.
 * - Opcionalmente cria/atualiza contas iniciais de TECH_LEAD e TV apenas quando
 *   explicitamente informadas via variáveis de ambiente.
 */
async function main() {
  console.log('Preparando banco do FlowSync para ambiente de teste real...');

  // 1. Remove atividades fictícias antigas de demonstração (logs em cascata)
  const deletedActivities = await prisma.atividade.deleteMany({
    where: { titulo: { in: DEMO_TITLES } },
  });
  if (deletedActivities.count > 0) {
    console.log(
      `Removidas ${deletedActivities.count} atividade(s) fictícia(s) de demonstração.`
    );
  }

  // Remove usuários fictícios antigos apenas se não possuírem atividades reais vinculadas
  for (const demoEmail of DEMO_EMAILS) {
    const user = await prisma.usuario.findUnique({ where: { email: demoEmail } });
    if (user) {
      const refs = await prisma.atividade.count({
        where: {
          OR: [{ responsavelId: user.id }, { ultimaAtualizacaoPorId: user.id }],
        },
      });
      if (refs === 0) {
        await prisma.atividadeLog.deleteMany({ where: { usuarioId: user.id } });
        await prisma.usuario.delete({ where: { id: user.id } });
        console.log(`Usuário fictício removido: ${demoEmail}`);
      }
    }
  }

  // 2. Bootstrap opcional de Tech Lead via variáveis de ambiente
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

  // 3. Bootstrap opcional da conta dedicada TV via variáveis de ambiente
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
