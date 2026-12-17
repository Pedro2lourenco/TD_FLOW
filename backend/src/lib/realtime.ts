import { Request, Response } from 'express';
import { Perfil } from '@prisma/client';

export type RealtimeEventType =
  | 'atividade_atualizada'
  | 'apontamento_criado'
  | 'artia_atualizado';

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

// shortcut: SSE em memória só alcança clientes na mesma instância; com múltiplas instâncias, trocar por Redis Pub/Sub.
const clients = new Set<RealtimeClient>();

export function shouldDeliverEvent(
  client: Pick<RealtimeClient, 'userId' | 'perfil'>,
  event: RealtimeEvent
): boolean {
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

  req.on('close', () => {
    clearInterval(heartbeat);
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
