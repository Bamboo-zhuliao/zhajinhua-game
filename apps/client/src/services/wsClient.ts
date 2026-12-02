import { WsClientMessage, WsServerMessage } from '@zhajinhua/game-core';
import { getApiBase } from './api';

export type WsConnectionStatus = 'disconnected' | 'connecting' | 'connected';

type MessageListener = (msg: WsServerMessage) => void;
type StatusListener = (status: WsConnectionStatus) => void;

function resolveWsBase(): string {
  const apiBase = getApiBase();
  if (apiBase) {
    return apiBase.replace(/^http/i, 'ws');
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}`;
}

export class GameWsClient {
  private ws: WebSocket | null = null;
  private token: string | null = null;
  private manualClose = false;
  private reconnectAttempt = 0;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private status: WsConnectionStatus = 'disconnected';
  private messageListeners = new Set<MessageListener>();
  private statusListeners = new Set<StatusListener>();

  public getStatus(): WsConnectionStatus {
    return this.status;
  }

  public onMessage(listener: MessageListener): () => void {
    this.messageListeners.add(listener);
    return () => this.messageListeners.delete(listener);
  }

  public onStatus(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    listener(this.status);
    return () => this.statusListeners.delete(listener);
  }

  private setStatus(next: WsConnectionStatus): void {
    this.status = next;
    for (const fn of this.statusListeners) {
      fn(next);
    }
  }

  public connect(token: string): void {
    this.token = token;
    this.manualClose = false;
    this.openSocket();
  }

  public disconnect(): void {
    this.manualClose = true;
    this.token = null;
    this.clearTimers();
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.setStatus('disconnected');
  }

  public send(msg: WsClientMessage): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    this.ws.send(JSON.stringify(msg));
    return true;
  }

  private clearTimers(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private openSocket(): void {
    if (!this.token) return;
    this.clearTimers();
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }

    this.setStatus('connecting');
    const url = `${resolveWsBase()}/ws?token=${encodeURIComponent(this.token)}`;
    const socket = new WebSocket(url);
    this.ws = socket;

    socket.addEventListener('open', () => {
      this.reconnectAttempt = 0;
      this.setStatus('connected');
      this.pingTimer = window.setInterval(() => {
        this.send({ type: 'ping', ts: Date.now() });
      }, 15000);
    });

    socket.addEventListener('message', (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as WsServerMessage;
        for (const fn of this.messageListeners) {
          fn(msg);
        }
      } catch {
        // ignore malformed packets
      }
    });

    socket.addEventListener('close', () => {
      this.clearTimers();
      this.ws = null;
      this.setStatus('disconnected');
      if (!this.manualClose && this.token) {
        const delay = Math.min(8000, 800 * Math.pow(1.6, this.reconnectAttempt));
        this.reconnectAttempt += 1;
        this.reconnectTimer = window.setTimeout(() => this.openSocket(), delay);
      }
    });
  }
}

export const wsClient = new GameWsClient();
