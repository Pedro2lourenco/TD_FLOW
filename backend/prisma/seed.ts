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
async function main() {
  console.log('Preparando banco do FlowSync para ambiente de teste real...');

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
