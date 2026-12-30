import { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { Perfil } from '@prisma/client';
import { AUTH_COOKIE_NAME } from '../middleware/auth';

export type RealtimeEventType =
  | 'atividade_atualizada'
  | 'apontamento_criado'
  | 'artia_atualizado'
  | 'calendario_atualizado';

export interface RealtimeEvent {
  tipo: RealtimeEventType;
  atividadeId?: string;
  artiaActivityId?: string;
  destinatariosIds?: string[];
  origemUsuarioId?: string;
  timestamp?: string;
}

interface RealtimeClient {
  res: Response;
  userId: string;
  perfil: Perfil;
}

const MAX_CONNECTIONS_PER_USER = 5;
const HEARTBEAT_MS = 25_000;
const MAX_TIMEOUT_MS = 2 ** 31 - 1;

// shortcut: SSE em memória só alcança clientes na mesma instância; com múltiplas instâncias, trocar por Redis Pub/Sub.
const clients = new Set<RealtimeClient>();

export function shouldDeliverEvent(
  client: Pick<RealtimeClient, 'userId' | 'perfil'>,
  event: RealtimeEvent
): boolean {
  if (event.tipo === 'calendario_atualizado') {
    return true;
  }
  if (client.perfil === Perfil.TECH_LEAD || client.perfil === Perfil.TV) {
    return true;
  }
  if (!event.destinatariosIds || event.destinatariosIds.length === 0) {
    return false;
  }
  return (
    event.origemUsuarioId === client.userId ||
    event.destinatariosIds.includes(client.userId)
  );
}

/**
 * Fecha os eventos abertos do usuário (logout, troca de perfil). Outras sessões ainda válidas
 * reconectam sozinhas pelo EventSource, já com o perfil atual.
 */
export function encerrarConexoesUsuario(userId: string): void {
  for (const client of Array.from(clients)) {
    if (client.userId !== userId) continue;
    clients.delete(client);
    client.res.end();
  }
}

export function addRealtimeClient(req: Request, res: Response): void {
  const user = req.user!;

  const userClients = Array.from(clients).filter((c) => c.userId === user.id);
  while (userClients.length >= MAX_CONNECTIONS_PER_USER) {
    const oldest = userClients.shift();
    if (!oldest) break;
    clients.delete(oldest);
    try {
      oldest.res.end();
    } catch {
      // Conexão já fechada
    }
  }

  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const client: RealtimeClient = {
    res,
    userId: user.id,
    perfil: user.perfil,
  };
  clients.add(client);

  res.write(
    `event: connected\ndata: ${JSON.stringify({ timestamp: new Date().toISOString() })}\n\n`
  );

  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(heartbeat);
      clients.delete(client);
    }
  }, HEARTBEAT_MS);
  heartbeat.unref?.();

  // authenticate só roda ao conectar: sem isto os eventos continuariam depois de o token expirar
  const { exp } = jwt.decode(req.cookies[AUTH_COOKIE_NAME]) as { exp: number };
  const expiracao = setTimeout(() => {
    clients.delete(client);
    res.end();
  }, Math.min(exp * 1000 - Date.now(), MAX_TIMEOUT_MS));
  expiracao.unref?.();

  req.on('close', () => {
    clearInterval(heartbeat);
    clearTimeout(expiracao);
    clients.delete(client);
  });
}

export function emitRealtimeEvent(event: RealtimeEvent): void {
  const payload = JSON.stringify({
    tipo: event.tipo,
    atividadeId: event.atividadeId,
    artiaActivityId: event.artiaActivityId,
    timestamp: event.timestamp ?? new Date().toISOString(),
  });
  const frame = `event: ${event.tipo}\ndata: ${payload}\n\n`;

  for (const client of Array.from(clients)) {
    if (!shouldDeliverEvent(client, event)) continue;
    try {
      client.res.write(frame);
    } catch {
      clients.delete(client);
    }
  }
}
