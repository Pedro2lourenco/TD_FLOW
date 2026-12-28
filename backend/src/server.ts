import dns from 'node:dns';
import { createApp } from './app';
import { env } from './config/env';
import { prisma } from './lib/prisma';

// Evita timeout de IPv6 ao conectar na API GraphQL do Artia em redes Windows
dns.setDefaultResultOrder('ipv4first');

const app = createApp();

const server = app.listen(env.PORT, () => {
  console.log(
    `FlowSync API rodando em http://localhost:${env.PORT} (${env.NODE_ENV})`
  );
});

async function shutdown() {
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
