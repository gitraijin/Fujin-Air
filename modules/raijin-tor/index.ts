import { NativeModule, requireOptionalNativeModule } from 'expo';

export type TorState = 'off' | 'starting' | 'on' | 'error';

export type TorStatus = {
  state: TorState;
  /** Bootstrap progress, 0-100. */
  progress: number;
  socksPort: number;
  error: string | null;
};

export type NativeHttpRequest = {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
  timeoutMs: number;
  viaTor: boolean;
  certBase64?: string;
  trustAllCerts: boolean;
  firstLineOnly: boolean;
  /** Binary request body (base64), sent with the Content-Type header. */
  bodyBase64?: string;
  /** Return the body as base64 (images, binary). */
  responseBase64?: boolean;
};

export type NativeHttpResponse = { status: number; body: string; contentType?: string };

/** Electrum sockets: one line of JSON per "data" event. */
export type NativeSocketEvent = { id: string; type: 'data' | 'close'; data?: string; reason?: string };

export type NativeWebSocketEvent = {
  id: string;
  type: 'open' | 'message' | 'close' | 'error';
  data?: string;
  code?: number;
  reason?: string;
};

type Events = {
  onStatus: (status: TorStatus) => void;
  onWebSocket: (event: NativeWebSocketEvent) => void;
  onSocket: (event: NativeSocketEvent) => void;
};

declare class RaijinTorModule extends NativeModule<Events> {
  getStatus(): TorStatus;
  start(): Promise<number>;
  stop(): void;
  request(request: NativeHttpRequest): Promise<NativeHttpResponse>;
  /** Streams a file of any size to `fileUri` (file://). `id`: for cancelDownload. */
  download(id: string, url: string, fileUri: string, viaTor: boolean, trustAll: boolean): Promise<{ status: number; contentType: string }>;
  cancelDownload(id: string): void;
  wsOpen(id: string, url: string, viaTor: boolean, trustAll: boolean): Promise<void>;
  wsSend(id: string, text: string): boolean;
  wsClose(id: string, code: number, reason: string | null): void;
  /** TCP/TLS for Electrum. `pin`: accepted certificate fingerprint, "*" for any, null for system trust only. */
  socketOpen(id: string, host: string, port: number, tls: boolean, viaTor: boolean, pin: string | null): Promise<string>;
  socketSend(id: string, line: string): boolean;
  socketClose(id: string): void;
}

/** Null where the native module is missing (iOS, web, Expo Go). */
export const RaijinTor = requireOptionalNativeModule<RaijinTorModule>('RaijinTor');
