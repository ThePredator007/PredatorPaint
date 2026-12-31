import { WebSocketServer, WebSocket } from 'ws';
import { IncomingMessage } from 'node:http';
import { BridgeRequest, BridgeResponse } from '../src/shared/types/scene';
import { isTimingSafeEqualToken } from './security';

export interface SecureBridgeOptions {
  port: number;
  host?: string;
  expectedToken: string;
  maxPayloadBytes?: number;
  onClientCountChanged?: (count: number) => void;
  onAuthorizedRequest: (req: BridgeRequest, reply: (res: BridgeResponse) => void) => void;
}

export interface SecureBridgeHandle {
  wss: WebSocketServer;
  port: number;
  close: () => Promise<void>;
}

/**
 * Starts a localhost-only WebSocket bridge that:
 * 1. Rejects any browser connection carrying an Origin header (prevents drive-by localhost CSRF/RCE).
 * 2. Enforces maxPayload limits.
 * 3. Requires the very first message on each socket to be { type: 'auth', token: '<secret>' }.
 */
export async function startSecureBridgeServer(opts: SecureBridgeOptions): Promise<SecureBridgeHandle> {
  const maxPayload = opts.maxPayloadBytes ?? 64 * 1024 * 1024; // 64 MB

  const wss = new WebSocketServer({
    host: opts.host ?? '127.0.0.1',
    port: opts.port,
    maxPayload,
    verifyClient: (info: { origin?: string; req: IncomingMessage }) => {
      // Any connection initiated from a web browser includes an Origin header. Reject immediately!
      if (info.origin || info.req.headers.origin) {
        return false;
      }
      return true;
    },
  });

  await new Promise<void>((resolve, reject) => {
    wss.once('listening', () => resolve());
    wss.once('error', (err) => reject(err));
  });

  const addr = wss.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : opts.port;

  let authedCount = 0;
  const notifyCount = () => opts.onClientCountChanged?.(authedCount);

  wss.on('connection', (socket: WebSocket) => {
    let authenticated = false;

    // Require auth handshake within 4 seconds
    const authTimer = setTimeout(() => {
      if (!authenticated) {
        socket.close(1008, 'Authentication timeout');
      }
    }, 4000);

    socket.on('message', (raw) => {
      let parsed: any;
      try {
        parsed = JSON.parse(raw.toString());
      } catch {
        socket.send(JSON.stringify({ requestId: 'invalid', ok: false, error: 'Malformed JSON' }));
        if (!authenticated) socket.close(1008, 'Malformed auth packet');
        return;
      }

      if (!authenticated) {
        clearTimeout(authTimer);
        if (parsed?.type === 'auth' && isTimingSafeEqualToken(opts.expectedToken, parsed.token)) {
          authenticated = true;
          authedCount++;
          notifyCount();
          socket.send(JSON.stringify({ type: 'auth_ok' }));
        } else {
          socket.send(
            JSON.stringify({
              requestId: parsed?.requestId ?? 'unauthenticated',
              ok: false,
              error: 'Unauthorized: valid bridge token required in first message',
            })
          );
          socket.close(1008, 'Unauthorized');
        }
        return;
      }

      const req = parsed as BridgeRequest;
      if (!req || typeof req.requestId !== 'string' || typeof req.action !== 'string') {
        socket.send(JSON.stringify({ requestId: 'invalid', ok: false, error: 'Invalid BridgeRequest' }));
        return;
      }

      opts.onAuthorizedRequest(req, (res) => {
        if (socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify(res));
        }
      });
    });

    socket.on('close', () => {
      clearTimeout(authTimer);
      if (authenticated) {
        authedCount = Math.max(0, authedCount - 1);
        notifyCount();
      }
    });
  });

  return {
    wss,
    port: actualPort,
    close: () =>
      new Promise<void>((resolve) => {
        for (const client of wss.clients) {
          client.terminate();
        }
        wss.close(() => resolve());
      }),
  };
}
