import path from 'path';
import dotenv from 'dotenv';
import { z } from 'zod';

// Carrega .env da raiz do workspace e, se existir, de backend/.env
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3333),
  DATABASE_URL: z
    .string()
    .min(1, 'DATABASE_URL é obrigatória')
    .refine(
      (url) =>
        url.includes('sslmode=require') ||
        url.includes('sslmode=verify-ca') ||
        url.includes('sslmode=verify-full'),
      'DATABASE_URL deve exigir conexão SSL/TLS (ex.: sslmode=require)'
    ),
  JWT_SECRET: z
    .string()
    .min(32, 'JWT_SECRET deve ter pelo menos 32 caracteres')
    // Sem valor padrão: uma chave conhecida permitiria forjar sessões de qualquer usuário
    .refine((v) => !v.startsWith('substitua-'), 'JWT_SECRET ainda está com o valor de exemplo do .env.example'),
  JWT_EXPIRES_IN: z.string().default('8h'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  // Nº de proxies reversos confiáveis na frente da API (0 = acesso direto). Valor errado permite falsificar o IP no rate limit.
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),

  // Aprovação de criação de conta (token de 5 min) e convite restrito TECH_LEAD
  ADMIN_APPROVAL_EMAIL: z
    .string()
    .email('ADMIN_APPROVAL_EMAIL deve ser um e-mail válido')
    .default('admin@flowsync.local'),
  TECH_LEAD_INVITE_SECRET: z.string().optional().default(''),

  // SMTP para envio de e-mail de aprovação
  SMTP_HOST: z.string().optional().default(''),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_SECURE: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  SMTP_FROM: z.string().optional().default('FlowSync <no-reply@flowsync.local>'),

  // Integração real com Artia (ambiente de teste/produção)
  ARTIA_API_URL: z.string().url().default('https://api.artia.com/graphql'),
  ARTIA_CLIENT_ID: z.string().optional().default(''),
  ARTIA_CLIENT_SECRET: z.string().optional().default(''),
  ARTIA_ORGANIZATION_ID: z.string().optional().default(''),
  ARTIA_ACCOUNT_ID: z.string().optional().default(''),
  ARTIA_TEAM_ID: z.string().optional().default(''),
  ARTIA_DEFAULT_USER: z.string().optional().default(''),
  ARTIA_TEAM_MEMBERS: z.string().optional().default(''),
  ARTIA_CLIENT_MONTHLY_HOURS: z.string().optional().default(''),
  ARTIA_READ_ONLY: z
    .string()
    .optional()
    .default('true')
    .transform((v) => v !== 'false'),
  ARTIA_API_TOKEN: z.string().optional().default(''),
  ARTIA_SYNC_TIMEOUT_MS: z.coerce.number().int().positive().default(15000),

  // Integração real com GLPI (ambiente de teste/produção)
  GLPI_WEB_URL: z.string().optional().default(''),
  GLPI_API_URL: z.string().optional().default(''),
  GLPI_APP_TOKEN: z.string().optional().default(''),
  GLPI_USER_TOKEN: z.string().optional().default(''),
  GLPI_SYNC_TIMEOUT_MS: z.coerce.number().int().positive().default(8000),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Erro na configuração das variáveis de ambiente:');
  for (const issue of parsed.error.issues) {
    console.error(` - ${issue.path.join('.')}: ${issue.message}`);
  }
  process.exit(1);
}

export const env = parsed.data;
