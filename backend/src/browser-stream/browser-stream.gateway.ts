import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { IncomingMessage, Server } from 'node:http';
import { Socket } from 'node:net';
import { Subscription } from 'rxjs';
import { BrowserStreamMessage } from './browser-stream.model';
import { BrowserStreamService } from './browser-stream.service';

class BrowserStreamSocketClient {
  constructor(private readonly socket: Socket) {
    this.socket.on('data', (chunk: Buffer): void => {
      if (chunk.length > 0 && (chunk[0] & 0x0f) === 0x08) {
        this.close();
      }
    });
  }

  send(message: BrowserStreamMessage): void {
    if (this.socket.destroyed) {
      return;
    }

    const payload = Buffer.from(JSON.stringify(message), 'utf8');
    this.socket.write(this.encodeTextFrame(payload));
  }

  close(): void {
    if (this.socket.destroyed) {
      return;
    }

    this.socket.end(Buffer.from([0x88, 0x00]));
  }

  private encodeTextFrame(payload: Buffer): Buffer {
    const length = payload.length;

    if (length < 126) {
      return Buffer.concat([Buffer.from([0x81, length]), payload]);
    }

    if (length <= 65535) {
      const header = Buffer.allocUnsafe(4);
      header[0] = 0x81;
      header[1] = 126;
      header.writeUInt16BE(length, 2);
      return Buffer.concat([header, payload]);
    }

    const header = Buffer.allocUnsafe(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(length), 2);
    return Buffer.concat([header, payload]);
  }
}

@Injectable()
export class BrowserStreamGateway {
  private readonly streamPath = '/api/browser-stream/ws';
  private boundServer: Server | null = null;

  constructor(private readonly browserStreamService: BrowserStreamService) {}

  bind(server: Server): void {
    if (this.boundServer === server) {
      return;
    }

    this.boundServer = server;
    server.on('upgrade', (request: IncomingMessage, socket: Socket): void => {
      this.handleUpgrade(request, socket);
    });
  }

  private handleUpgrade(request: IncomingMessage, socket: Socket): void {
    if (!this.isStreamRequest(request)) {
      return;
    }

    const key = request.headers['sec-websocket-key'];

    if (typeof key !== 'string') {
      socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
      return;
    }

    socket.write(this.createHandshakeResponse(key));
    this.attachStream(socket);
  }

  private attachStream(socket: Socket): void {
    const client = new BrowserStreamSocketClient(socket);
    const subscription: Subscription = this.browserStreamService.streamFrames().subscribe({
      next: (message: BrowserStreamMessage): void => {
        client.send(message);
      },
      error: (error: Error): void => {
        client.send({
          type: 'error',
          message: error.message
        });
        client.close();
      },
      complete: (): void => {
        client.close();
      }
    });

    socket.on('close', (): void => {
      subscription.unsubscribe();
    });
    socket.on('error', (): void => {
      subscription.unsubscribe();
    });
  }

  private isStreamRequest(request: IncomingMessage): boolean {
    if (!request.url) {
      return false;
    }

    const url = new URL(request.url, 'http://localhost');
    return url.pathname === this.streamPath;
  }

  private createHandshakeResponse(key: string): string {
    const accept = createHash('sha1')
      .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64');

    return [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`,
      '\r\n'
    ].join('\r\n');
  }
}
