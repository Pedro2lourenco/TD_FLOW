import crypto from 'crypto';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { Perfil } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { env } from '../config/env';
import { asyncHandler } from '../lib/asyncHandler';
import {
  AUTH_COOKIE_NAME,
  authenticate,
  requireRole,
  revogarToken,
  signAuthToken,
} from '../middleware/auth';
import {
  loginRateLimiter,
  registerTokenRateLimiter,
} from '../middleware/rateLimit';
import { encerrarConexoesUsuario } from '../lib/realtime';
import { enviarTokenAprovacaoCadastro } from '../services/email.service';

const router = Router();

const TOKEN_TTL_MS = 5 * 60 * 1000; // 5 minutos exatos
const MAX_TOKEN_ATTEMPTS = 5;

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

const loginSchema = z.object({
  email: z.string().trim().email('E-mail inválido').max(180).toLowerCase(),
  senha: z
    .string()
    .min(6, 'Senha deve ter pelo menos 6 caracteres')
    .max(128, 'Senha excede o tamanho máximo permitido'),
});

const requestRegisterTokenSchema = z.object({
  nome: z
    .string()
    .trim()
    .min(2, 'Informe seu nome completo')
    .max(120, 'Nome muito longo')
    // O nome entra no e-mail de aprovação: quebra de linha permitiria forjar outros campos
    .regex(/^[^\p{Cc}\p{Zl}\p{Zp}]*$/u, 'O nome contém caracteres inválidos'),
  email: z.string().trim().email('E-mail inválido').max(180).toLowerCase(),
  perfil: z.enum(['COLABORADOR', 'TECH_LEAD']).default('COLABORADOR'),
  techLeadInviteCode: z.string().trim().max(128).optional(),
});

const confirmRegisterSchema = z.object({
  email: z.string().trim().email('E-mail inválido').max(180).toLowerCase(),
  token: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'O código temporário deve conter 6 dígitos numéricos'),
  senha: z
    .string()
    .min(8, 'A senha deve ter pelo menos 8 caracteres')
    .max(128, 'Senha excede o tamanho máximo permitido'),
});

function hasValidImageMagicBytes(dataUrl: string): boolean {
  const match = dataUrl.match(/^data:image\/(jpeg|png|webp);base64,(.+)$/);
  if (!match) return false;
  const [, format, b64] = match;
  // Decodifica apenas o cabeçalho suficiente para inspecionar os magic bytes
  const head = Buffer.from(b64.slice(0, 24), 'base64');
  if (format === 'jpeg') {
    return head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  }
  if (format === 'png') {
    return (
      head.length >= 8 &&
      head[0] === 0x89 &&
      head[1] === 0x50 &&
      head[2] === 0x4e &&
      head[3] === 0x47 &&
      head[4] === 0x0d &&
      head[5] === 0x0a &&
      head[6] === 0x1a &&
      head[7] === 0x0a
    );
  }
  if (format === 'webp') {
    return (
      head.length >= 12 &&
      head.subarray(0, 4).toString('ascii') === 'RIFF' &&
      head.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

const fotoPerfilSchema = z.object({
  fotoPerfilUrl: z.union([
    z.null(),
    z
      .string()
      .max(280_000, 'Imagem muito grande (máximo ~200KB após recorte)')
      .regex(
        /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/,
        'Formato de imagem inválido. Use JPEG, PNG ou WebP.'
      )
      .refine(
        hasValidImageMagicBytes,
        'Conteúdo da imagem inválido ou corrompido.'
      ),
  ]),
});

router.post(
  '/login',
  loginRateLimiter,
  asyncHandler(async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Dados de login inválidos.',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const { email, senha } = parsed.data;

    const usuario = await prisma.usuario.findUnique({
      where: { email },
    });

    const fakeHash =
      '$2a$12$C6UzMDM.H6dfI/f/IKcEeO9u6Q7r8oW1yQ9vJ3m0M9l5lX7M3eE7a';
    const senhaValida = await bcrypt.compare(
      senha,
      usuario?.senhaHash ?? fakeHash
    );

    if (!usuario || !usuario.ativo || !senhaValida) {
      res.status(401).json({ error: 'E-mail ou senha inválidos.' });
      return;
    }

    const token = signAuthToken({ id: usuario.id, perfil: usuario.perfil });

    res.cookie(AUTH_COOKIE_NAME, token, {
      httpOnly: true,
      secure: env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 8 * 60 * 60 * 1000,
      path: '/',
    });

    res.json({
      usuario: {
        id: usuario.id,
        nome: usuario.nome,
        email: usuario.email,
        perfil: usuario.perfil,
        fotoPerfilUrl: usuario.fotoPerfilUrl,
      },
    });
  })
);

// ETAPA 1 DO CADASTRO: Gera token temporário (5 minutos) e envia ao e-mail do responsável
router.post(
  '/register/request-token',
  registerTokenRateLimiter,
  asyncHandler(async (req, res) => {
    const parsed = requestRegisterTokenSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Dados inválidos para solicitação de cadastro.',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const { nome, email, perfil, techLeadInviteCode } = parsed.data;

    // Fluxo restrito para TECH_LEAD: exige código de convite de liderança configurado no backend
    if (perfil === 'TECH_LEAD') {
      if (!env.TECH_LEAD_INVITE_SECRET) {
        res.status(403).json({
          error:
            'Criação direta de TECH_LEAD desabilitada. Solicite a criação como Colaborador e promoção por um Tech Lead ou configure TECH_LEAD_INVITE_SECRET no backend.',
        });
        return;
      }

      if (
        !techLeadInviteCode ||
        !constantTimeEquals(techLeadInviteCode, env.TECH_LEAD_INVITE_SECRET)
      ) {
        res.status(403).json({
          error:
            'Código de convite de liderança inválido. Contas TECH_LEAD exigem autorização específica.',
        });
        return;
      }
    }

    // Conta existente segue o mesmo fluxo e a mesma resposta, para não revelar quais e-mails têm
    // conta. Só o e-mail ao responsável muda: avisa da conta em vez de levar o código.
    const jaExiste = await prisma.usuario.findUnique({
      where: { email },
      select: { id: true },
    });

    // Não substitui um código ainda válido: senão qualquer um cancelaria o cadastro de outra
    // pessoa (e lotaria o e-mail do responsável) só pedindo códigos novos para o mesmo e-mail.
    const codigoAtivo = await prisma.tokenCadastro.findFirst({
      where: { email, usado: false, expiraEm: { gt: new Date() } },
      select: { id: true },
    });
    if (codigoAtivo) {
      res.status(429).json({
        error:
          'Já existe um código válido para este e-mail. Aguarde ele expirar (5 minutos) para pedir outro.',
      });
      return;
    }

    const codigo = String(crypto.randomInt(100000, 1000000));
    const tokenHash = sha256(codigo);
    const expiraEm = new Date(Date.now() + TOKEN_TTL_MS);

    await prisma.$transaction(async (tx) => {
      // Invalida tokens anteriores pendentes para o mesmo e-mail
      await tx.tokenCadastro.updateMany({
        where: { email, usado: false },
        data: { usado: true },
      });

      await tx.tokenCadastro.create({
        data: {
          nome,
          email,
          perfilSolicitado:
            perfil === 'TECH_LEAD' ? Perfil.TECH_LEAD : Perfil.COLABORADOR,
          tokenHash,
          expiraEm,
        },
      });
    });

    const dispatch = await enviarTokenAprovacaoCadastro({
      solicitanteNome: nome,
      solicitanteEmail: email,
      perfilSolicitado:
        perfil === 'TECH_LEAD' ? Perfil.TECH_LEAD : Perfil.COLABORADOR,
      codigo,
      expiraEm,
      contaJaExiste: Boolean(jaExiste),
    });

    res.status(201).json({
      message: `Código de verificação enviado ao responsável (${dispatch.destinoMascarado}). Válido por 5 minutos.`,
      expiraEm: expiraEm.toISOString(),
      destinoMascarado: dispatch.destinoMascarado,
      enviadoPorSmtp: dispatch.enviadoPorSmtp,
    });
  })
);

// ETAPA 2 DO CADASTRO: Valida token (uso único + janela estrita de 5 minutos) e cria conta
router.post(
  '/register/confirm',
  loginRateLimiter,
  asyncHandler(async (req, res) => {
    const parsed = confirmRegisterSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Dados de confirmação inválidos.',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const { email, token, senha } = parsed.data;
    const agora = new Date();

    const registro = await prisma.tokenCadastro.findFirst({
      where: { email, usado: false },
      orderBy: { criadoEm: 'desc' },
    });

    if (!registro) {
      res.status(400).json({
        error: 'Nenhum código ativo encontrado para este e-mail. Solicite um novo envio.',
      });
      return;
    }

    if (registro.expiraEm <= agora) {
      await prisma.tokenCadastro.update({
        where: { id: registro.id },
        data: { usado: true },
      });
      res.status(400).json({
        error: 'Código expirado (validade de 5 minutos). Solicite um novo código.',
      });
      return;
    }

    if (registro.tentativas >= MAX_TOKEN_ATTEMPTS) {
      await prisma.tokenCadastro.update({
        where: { id: registro.id },
        data: { usado: true },
      });
      res.status(400).json({
        error: 'Limite de tentativas excedido para este código. Solicite um novo envio.',
      });
      return;
    }

    const incomingHash = sha256(token);
    if (!constantTimeEquals(incomingHash, registro.tokenHash)) {
      const updated = await prisma.tokenCadastro.update({
        where: { id: registro.id },
        data: { tentativas: { increment: 1 } },
        select: { tentativas: true },
      });
      if (updated.tentativas >= MAX_TOKEN_ATTEMPTS) {
        await prisma.tokenCadastro.update({
          where: { id: registro.id },
          data: { usado: true },
        });
      }
      res.status(400).json({ error: 'Código de verificação inválido.' });
      return;
    }

    const senhaHash = await bcrypt.hash(senha, 12);

    // Consumo atômico do token (evita race condition TOCTOU em requisições paralelas)
    const novoUsuario = await prisma.$transaction(async (tx) => {
      const consumed = await tx.tokenCadastro.updateMany({
        where: {
          id: registro.id,
          usado: false,
          expiraEm: { gt: agora },
          tentativas: { lt: MAX_TOKEN_ATTEMPTS },
        },
        data: { usado: true },
      });

      if (consumed.count !== 1) {
        return null;
      }

      const jaExiste = await tx.usuario.findUnique({
        where: { email },
        select: { id: true },
      });
      if (jaExiste) {
        return 'CONFLICT' as const;
      }

      return tx.usuario.create({
        data: {
          nome: registro.nome,
          email: registro.email,
          senhaHash,
          perfil: registro.perfilSolicitado,
        },
        select: {
          id: true,
          nome: true,
          email: true,
          perfil: true,
          fotoPerfilUrl: true,
        },
      });
    });

    if (novoUsuario === null) {
      res.status(400).json({
        error: 'Código já utilizado ou expirado. Solicite um novo envio.',
      });
      return;
    }

    if (novoUsuario === 'CONFLICT') {
      res.status(409).json({
        error: 'Já existe uma conta cadastrada com este e-mail.',
      });
      return;
    }

    const jwtToken = signAuthToken({
      id: novoUsuario.id,
      perfil: novoUsuario.perfil,
    });

    res.cookie(AUTH_COOKIE_NAME, jwtToken, {
      httpOnly: true,
      secure: env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 8 * 60 * 60 * 1000,
      path: '/',
    });

    res.status(201).json({ usuario: novoUsuario });
  })
);

// Atualizar ou remover foto de perfil do usuário autenticado (bloqueado para TV)
router.patch(
  '/me/foto',
  authenticate,
  requireRole(Perfil.COLABORADOR, Perfil.TECH_LEAD),
  asyncHandler(async (req, res) => {
    const parsed = fotoPerfilSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error:
          parsed.error.issues[0]?.message || 'Foto de perfil inválida.',
      });
      return;
    }

    const atualizado = await prisma.usuario.update({
      where: { id: req.user!.id },
      data: { fotoPerfilUrl: parsed.data.fotoPerfilUrl },
      select: {
        id: true,
        nome: true,
        email: true,
        perfil: true,
        fotoPerfilUrl: true,
      },
    });

    res.json({ usuario: atualizado });
  })
);

router.post('/logout', (req, res) => {
  const token = req.cookies?.[AUTH_COOKIE_NAME] as string | undefined;
  const usuarioId = token ? revogarToken(token) : null;
  if (usuarioId) encerrarConexoesUsuario(usuarioId);
  res.clearCookie(AUTH_COOKIE_NAME, {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
  });
  res.json({ message: 'Logout realizado com sucesso.' });
});

router.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    // A foto (até ~200KB) só é lida aqui, não em todo pedido autenticado
    const foto = await prisma.usuario.findUnique({
      where: { id: req.user!.id },
      select: { fotoPerfilUrl: true },
    });
    res.json({ usuario: { ...req.user, fotoPerfilUrl: foto?.fotoPerfilUrl ?? null } });
  })
);

export default router;
