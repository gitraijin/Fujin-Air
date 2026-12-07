import { RaijinTor } from '../../modules/raijin-tor';

import { relayViaTor } from './tor';

/**
 * WebSocket for the relay pools: over Tor (native OkHttp + SOCKS in the
 * raijin-tor module) when the Tor mode or a .onion address asks for it, the
 * normal WebSocket otherwise. The choice is made per connection, so after a
 * mode change every reconnect takes the new route.
 */
const Original = globalThis.WebSocket;
let nextId = 1;
const sockets = new Map<string, TorWebSocket>();

RaijinTor?.addListener('onWebSocket', (event) => sockets.get(event.id)?.handle(event));

type WsEvent = { type: string; data?: string; code?: number; reason?: string };
type Handler = ((event: WsEvent & { target: unknown; wasClean: boolean }) => void) | null;

class TorWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  readonly CONNECTING = 0;
  readonly OPEN = 1;
  readonly CLOSING = 2;
  readonly CLOSED = 3;

  readonly url: string;
  readonly protocol = '';
  readonly extensions = '';
  binaryType: 'blob' | 'arraybuffer' = 'blob';
  readyState = 0;
  bufferedAmount = 0;
  onopen: Handler = null;
  onmessage: Handler = null;
  onerror: Handler = null;
  onclose: Handler = null;
  private readonly id = `fws${nextId++}`;
  private readonly listeners = new Map<string, Set<(e: unknown) => void>>();

  constructor(url: string) {
    this.url = url;
    sockets.set(this.id, this);
    // .onion relays authenticate by their address; their certificates are usually self-made.
    const onion = /\.onion(:\d+)?(\/|$)/i.test(url.replace(/^wss?:\/\//, ''));
    RaijinTor!.wsOpen(this.id, url, true, onion).catch((error: unknown) => {
      this.handle({ type: 'error', reason: error instanceof Error ? error.message : String(error) });
      this.handle({ type: 'close', code: 1006, reason: 'tor' });
    });
  }

  handle(event: WsEvent): void {
    if (this.readyState === 3) return;
    if (event.type === 'open') this.readyState = 1;
    if (event.type === 'close') {
      this.readyState = 3;
      sockets.delete(this.id);
    }
    const payload = { ...event, target: this, wasClean: event.code === 1000 };
    const handler = { open: this.onopen, message: this.onmessage, error: this.onerror, close: this.onclose }[event.type];
    handler?.call(this, payload);
    this.listeners.get(event.type)?.forEach((l) => l(payload));
  }

  send(data: string): void {
    if (this.readyState !== 1) throw new Error('WebSocket is not open');
    RaijinTor!.wsSend(this.id, String(data));
  }

  close(code = 1000, reason?: string): void {
    if (this.readyState >= 2) return;
    this.readyState = 2;
    RaijinTor!.wsClose(this.id, code, reason ?? null);
    // Some failures never report back; do not leave the pool waiting.
    setTimeout(() => this.handle({ type: 'close', code, reason: reason ?? '' }), 5000);
  }

  addEventListener(type: string, listener: (e: unknown) => void): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(listener);
  }

  removeEventListener(type: string, listener: (e: unknown) => void): void {
    this.listeners.get(type)?.delete(listener);
  }
}

/**
 * Screenshot builds only (scripts/demo): every relay connection goes to one
 * local demo relay with invented content. Unset in every real build.
 */
const DEMO_RELAY = process.env.EXPO_PUBLIC_DEMO_RELAY;

function RoutedWebSocket(this: unknown, url: string | URL, protocols?: string | string[]) {
  if (DEMO_RELAY) return new Original(DEMO_RELAY, protocols);
  const target = String(url);
  if (RaijinTor && relayViaTor(target)) return new TorWebSocket(target);
  return new Original(url, protocols);
}
// Static constants and instanceof checks keep working.
Object.assign(RoutedWebSocket, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 });
RoutedWebSocket.prototype = Original?.prototype;

/** Pass as `websocketImplementation` to every SimplePool. */
export const RelayWebSocket = RoutedWebSocket as unknown as typeof WebSocket;
