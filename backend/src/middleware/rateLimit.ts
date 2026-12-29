import type { Request } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { AUTH_COOKIE_NAME } from './auth';

// Agrupa IPv6 por faixa: uma única conexão tem endereços de sobra para escapar de um limite por endereço
const chaveIp = (req: Request): string => (req.ip ? ipKeyGenerator(req.ip) : 'unknown');

const opcoesLogin = {
  windowMs: 15 * 60 * 1000, // 15 minutos
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error:
      'Muitas tentativas de login detectadas. Aguarde 15 minutos antes de tentar novamente.',
  },
};

// Conta só falhas. O limite baixo é por conta + IP: atrás de um proxy ou NAT todos têm o mesmo IP,
// e um limite baixo só por IP deixava uma pessoa bloquear o login de todas.
export const loginRateLimiter = [
  rateLimit({ ...opcoesLogin, max: 100, keyGenerator: chaveIp }),
  rateLimit({
    ...opcoesLogin,
    max: 10,
    keyGenerator: (req) => {
      const email = typeof req.body?.email === 'string' ? req.body.email : '';
      return `${chaveIp(req)}|${email.trim().toLowerCase().slice(0, 180)}`;
    },
  }),
];

export const registerTokenRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutos
  max: 5, // evita spam/email-bombing na caixa do responsável
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error:
      'Muitas solicitações de código de cadastro. Aguarde 15 minutos antes de tentar novamente.',
  },
});

export const apiRateLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minuto
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  // Separa cota por usuário autenticado para evitar bloqueio coletivo em NAT/IP único da empresa
  keyGenerator: (req) => {
    const token = req.cookies?.[AUTH_COOKIE_NAME];
    if (typeof token === 'string' && token.length > 0) {
      try {
        const decoded = jwt.verify(token, env.JWT_SECRET) as { sub?: string };
        if (decoded?.sub) return `user:${decoded.sub}`;
      } catch {
        // Token inválido cai no limite por IP
      }
    }
    return chaveIp(req);
  },
  message: {
    error: 'Limite de requisições excedido. Tente novamente em instantes.',
  },
});
