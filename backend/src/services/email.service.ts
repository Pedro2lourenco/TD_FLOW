import nodemailer from 'nodemailer';
import { Perfil } from '@prisma/client';
import { env } from '../config/env';

export interface ApprovalTokenEmailInput {
  solicitanteNome: string;
  solicitanteEmail: string;
  perfilSolicitado: Perfil;
  codigo: string;
  expiraEm: Date;
  contaJaExiste: boolean;
}

export interface EmailDispatchResult {
  enviadoPorSmtp: boolean;
  destinoMascarado: string;
}

function maskEmail(email: string): string {
  const [user, domain] = email.split('@');
  if (!user || !domain) return '***';
  const visible = user.slice(0, Math.min(2, user.length));
  return `${visible}***@${domain}`;
}

/**
 * Envia o código temporário (validade estrita de 5 minutos) exclusivamente para o
 * e-mail do responsável/administrador configurado em ADMIN_APPROVAL_EMAIL.
 */
export async function enviarTokenAprovacaoCadastro(
  input: ApprovalTokenEmailInput
): Promise<EmailDispatchResult> {
  const destino = env.ADMIN_APPROVAL_EMAIL;
  const destinoMascarado = maskEmail(destino);

  const perfilLabel =
    input.perfilSolicitado === Perfil.TECH_LEAD
      ? 'TECH_LEAD (Liderança)'
      : 'COLABORADOR';

  const expiraFormatado = new Intl.DateTimeFormat('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(input.expiraEm);

  if (!env.SMTP_HOST || !env.SMTP_USER || !env.SMTP_PASS) {
    if (env.NODE_ENV === 'production') {
      throw new Error(
        'SMTP não configurado em produção para envio do código de aprovação.'
      );
    }
    // Apenas fora de produção: registra aviso local para testes sem servidor SMTP
    console.warn(
      input.contaJaExiste
        ? `[FlowSync Cadastro DEV] SMTP não configurado. ${input.solicitanteEmail} já tem conta: nenhum código válido foi gerado.`
        : `[FlowSync Cadastro DEV] SMTP não configurado. Código para ${input.solicitanteEmail} (${perfilLabel}) destinado a ${destino}: ${input.codigo} (expira às ${expiraFormatado})`
    );
    return {
      enviadoPorSmtp: false,
      destinoMascarado,
    };
  }

  const transporter = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    auth: {
      user: env.SMTP_USER,
      pass: env.SMTP_PASS,
    },
  });

  await transporter.sendMail({
    from: env.SMTP_FROM,
    to: destino,
    subject: input.contaJaExiste
      ? '[FlowSync] Pedido de cadastro para e-mail que já tem conta'
      : `[FlowSync] Código de aprovação de cadastro (${perfilLabel})`,
    text: [
      'Uma nova solicitação de criação de conta foi recebida no FlowSync.',
      '',
      `Solicitante: ${input.solicitanteNome}`,
      `E-mail: ${input.solicitanteEmail}`,
      `Perfil solicitado: ${perfilLabel}`,
      '',
      ...(input.contaJaExiste
        ? ['Este e-mail já tem uma conta, por isso nenhum código foi gerado. Oriente a pessoa a entrar com a conta existente.']
        : [
            `Código temporário de aprovação: ${input.codigo}`,
            `Validade: 5 minutos (expira às ${expiraFormatado}).`,
          ]),
      '',
      'Caso não reconheça esta solicitação, ignore este e-mail — o código expirará automaticamente.',
    ].join('\n'),
  });

  return {
    enviadoPorSmtp: true,
    destinoMascarado,
  };
}
