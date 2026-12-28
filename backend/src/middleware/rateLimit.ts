import rateLimit from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { AUTH_COOKIE_NAME } from './auth';

export const loginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutos
  max: 10, // máximo de 10 tentativas por IP na janela
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error:
      'Muitas tentativas de login detectadas. Aguarde 15 minutos antes de tentar novamente.',
  },
});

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
    return req.ip || 'unknown';
  },
  message: {
    error: 'Limite de requisições excedido. Tente novamente em instantes.',
  },
});
