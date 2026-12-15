import rateLimit from 'express-rate-limit';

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
  message: {
    error: 'Limite de requisições excedido. Tente novamente em instantes.',
  },
});
