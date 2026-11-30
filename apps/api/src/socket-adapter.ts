import { IoAdapter } from '@nestjs/platform-socket.io';
import type { Server, ServerOptions } from 'socket.io';

export const UNKNOWN_NAMESPACE_MESSAGE = 'Unknown namespace';

export class NamespacedIoAdapter extends IoAdapter {
  override createIOServer(port: number, options?: Partial<ServerOptions>): Server {
    const server = super.createIOServer(port, options) as Server;
    server.of('/').use((_socket, next) => next(new Error(UNKNOWN_NAMESPACE_MESSAGE)));
    return server;
  }
}
