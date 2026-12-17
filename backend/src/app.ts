import express, { NextFunction, Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { env } from './config/env';
import { apiRateLimiter } from './middleware/rateLimit';
import { sanitizeString } from './lib/sanitize';
import authRoutes from './routes/auth.routes';
import atividadesRoutes from './routes/atividades.routes';
import logsRoutes from './routes/logs.routes';
import usuariosRoutes from './routes/usuarios.routes';
import artiaRoutes from './routes/artia.routes';
import { authenticate, requireRole } from './middleware/auth';
import { addRealtimeClient } from './lib/realtime';
import { Perfil } from '@prisma/client';
import { getArtiaConfigStatus } from './services/artia.service';
import { getGlpiConfigStatus } from './services/glpi.service';

export function createApp() {
  const app = express();

  app.set('trust proxy', env.TRUST_PROXY);

  // Cabeçalhos de segurança HTTP
  app.use(helmet());

  // CORS restrito às origens autorizadas via variável de ambiente
  const allowedOrigins = env.CORS_ORIGIN.split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
        } else {
          callback(new Error('Origem não autorizada pela política de CORS.'));
        }
      },
      credentials: true,
    })
  );

  app.use(express.json({ limit: '512kb' }));
  app.use(cookieParser());
  app.use('/api', apiRateLimiter);

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'flowsync-api' });
  });

  app.get(
    '/api/integracoes/status',
    authenticate,
    requireRole(Perfil.TECH_LEAD),
    (_req, res) => {
      res.json({
        artia: getArtiaConfigStatus(),
        glpi: getGlpiConfigStatus(),
      });
    }
  );

  app.get('/api/events', authenticate, (req, res) => {
    addRealtimeClient(req, res);
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/atividades', atividadesRoutes);
  app.use('/api/logs', logsRoutes);
  app.use('/api/usuarios', usuariosRoutes);
  app.use('/api/artia', artiaRoutes);

  // Tratamento global de erros sem vazar detalhes sensíveis
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    const safeMessage = sanitizeString(err.message || 'Erro interno no servidor');
    console.error('[FlowSync API Error]:', safeMessage);
    res.status(500).json({
      error: 'Ocorreu um erro interno ao processar a requisição.',
    });
  });

  return app;
}
