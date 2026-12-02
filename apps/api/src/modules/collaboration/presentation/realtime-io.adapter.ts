import { REALTIME_MAX_MESSAGE_BYTES, REALTIME_PATH } from '@board/contracts';
import type { INestApplicationContext } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import type { Server, ServerOptions } from 'socket.io';

/**
 * Socket.IO server settings (ADR-008): path `/socket.io`, message size limit, and Origin validation (spec 29) — a
 * present `Origin` must be the web app's origin (same rule as the REST CSRF guard); clients without one still need
 * the session cookie.
 */
export class RealtimeIoAdapter extends IoAdapter {
  private readonly allowedOrigin: string;

  constructor(app: INestApplicationContext, webUrl: string) {
    super(app);
    this.allowedOrigin = new URL(webUrl).origin;
  }

  override createIOServer(port: number, options?: Partial<ServerOptions>): Server {
    const settings: Partial<ServerOptions> = {
      ...options,
      path: REALTIME_PATH,
      maxHttpBufferSize: REALTIME_MAX_MESSAGE_BYTES,
      serveClient: false,
      cors: { origin: this.allowedOrigin, credentials: true },
      allowRequest: (request, callback) => {
        const origin = request.headers.origin;
        callback(null, !origin || origin === this.allowedOrigin);
      },
    };
    return super.createIOServer(port, settings as ServerOptions);
  }
}
