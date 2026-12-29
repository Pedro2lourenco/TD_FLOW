import dns from 'node:dns';
import fs from 'node:fs';
import https from 'node:https';
import { createApp } from './app';
import { env, origensHttpNaRede } from './config/env';
import { prisma } from './lib/prisma';

// Evita timeout de IPv6 ao conectar na API GraphQL do Artia em redes Windows
dns.setDefaultResultOrder('ipv4first');

const app = createApp();

const usaHttps = Boolean(env.TLS_CERT_PATH && env.TLS_KEY_PATH);
const servidor = usaHttps
  ? https.createServer(
      { cert: fs.readFileSync(env.TLS_CERT_PATH), key: fs.readFileSync(env.TLS_KEY_PATH) },
      app
    )
  : app;

// Sem HTTPS nem proxy reverso, só esta máquina acessa: na rede, senhas e sessões passariam sem criptografia
const host = usaHttps || env.TRUST_PROXY > 0 ? '0.0.0.0' : '127.0.0.1';

const server = servidor.listen(env.PORT, host, () => {
  console.log(
    `FlowSync API rodando em ${usaHttps ? 'https' : 'http'}://localhost:${env.PORT} (${env.NODE_ENV})`
  );
  const inseguras = origensHttpNaRede(env.CORS_ORIGIN);
  if (inseguras.length > 0) {
    console.warn(
      `[SEGURANÇA] ${inseguras.join(', ')} usa HTTP: senhas e sessões passam sem criptografia na rede. Veja "Uso em rede (HTTPS)" no README.`
    );
  }
});

async function shutdown() {
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
