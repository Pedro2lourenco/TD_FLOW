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
  fotoPerfilUrl: string | null;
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
    const cookieToken = req.cookies?.[AUTH_COOKIE_NAME] as string | undefined;
    const authHeader = req.headers.authorization;
    const bearerToken =
      authHeader && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : undefined;

    const token = cookieToken || bearerToken;

    if (!token) {
      res.status(401).json({ error: 'Não autenticado. Faça login para continuar.' });
      return;
    }

    const decoded = jwt.verify(token, env.JWT_SECRET) as JwtPayload;

    const usuario = await prisma.usuario.findUnique({
      where: { id: decoded.sub },
      select: {
        id: true,
        nome: true,
        email: true,
        perfil: true,
        fotoPerfilUrl: true,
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
      fotoPerfilUrl: usuario.fotoPerfilUrl,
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
