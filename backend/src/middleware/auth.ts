import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { Perfil } from '@prisma/client';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';

export interface AuthUser {
  id: string;
  nome: string;
  email: string;
  perfil: Perfil;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

interface JwtPayload {
  sub: string;
  perfil: Perfil;
}

export const AUTH_COOKIE_NAME = 'flowsync_session';

// Tokens encerrados no logout, até expirarem (token -> expiração em ms).
// shortcut: em memória, some ao reiniciar a API e não é compartilhada entre instâncias; com mais de uma instância, mover para Redis ou para uma coluna no banco.
const tokensRevogados = new Map<string, number>();

/** Devolve o id do dono do token, ou null se o token não for válido. */
export function revogarToken(token: string): string | null {
  let payload: { sub: string; exp?: number };
  try {
    // Só tokens válidos entram: um token forjado não pode encher a memória
    payload = jwt.verify(token, env.JWT_SECRET) as typeof payload;
  } catch {
    return null;
  }
  if (!payload.exp) return payload.sub;
  const agora = Date.now();
  for (const [t, expiraEm] of tokensRevogados) {
    if (expiraEm <= agora) tokensRevogados.delete(t);
  }
  tokensRevogados.set(token, payload.exp * 1000);
  return payload.sub;
}

export function signAuthToken(user: Pick<AuthUser, 'id' | 'perfil'>): string {
  return jwt.sign(
    { sub: user.id, perfil: user.perfil },
    env.JWT_SECRET,
    { expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'] }
  );
}

export async function authenticate(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    // Só o cookie HttpOnly: o front não usa Bearer, e aceitar o cabeçalho deixava um token copiado valer fora do navegador
    const token = req.cookies?.[AUTH_COOKIE_NAME] as string | undefined;

    if (!token) {
      res.status(401).json({ error: 'Não autenticado. Faça login para continuar.' });
      return;
    }

    const decoded = jwt.verify(token, env.JWT_SECRET) as JwtPayload;

    if (tokensRevogados.has(token)) {
      res.status(401).json({ error: 'Sessão encerrada. Faça login novamente.' });
      return;
    }

    const usuario = await prisma.usuario.findUnique({
      where: { id: decoded.sub },
      select: {
        id: true,
        nome: true,
        email: true,
        perfil: true,
        ativo: true,
      },
    });

    if (!usuario || !usuario.ativo) {
      res.status(401).json({ error: 'Sessão inválida ou usuário inativo.' });
      return;
    }

    req.user = {
      id: usuario.id,
      nome: usuario.nome,
      email: usuario.email,
      perfil: usuario.perfil,
    };

    next();
  } catch {
    res.status(401).json({ error: 'Token inválido ou expirado.' });
  }
}

export function requireRole(...allowedRoles: Perfil[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Não autenticado.' });
      return;
    }

    if (!allowedRoles.includes(req.user.perfil)) {
      res.status(403).json({
        error: 'Acesso negado. Você não possui permissão para esta operação.',
      });
      return;
    }

    next();
  };
}
