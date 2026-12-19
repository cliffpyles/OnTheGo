/**
 * Types shared by every OnTheGo file. At runtime the files talk to each
 * other only through `window.OnTheGo`; these types describe that contract.
 */

/** Configuration read from `otg.*` query parameters, with the prefix removed. */
export type Config = Record<string, string>;

export type Level = 'log' | 'info' | 'warn' | 'error' | 'debug';

interface RecordBase {
  /** Sequential id, assigned when the record is added. */
  id: number;
  /** Epoch milliseconds, assigned when the record is added. */
  time: number;
  level: Level;
}

export interface ConsoleRecord extends RecordBase {
  type: 'console';
  method: string;
  args: unknown[];
  stack?: string;
  /** Where it came from, when not the page itself, such as "worker: app.js". */
  source?: string;
}

export interface ErrorRecord extends RecordBase {
  type: 'error';
  message: string;
  filename?: string;
  lineno?: number;
  colno?: number;
  error?: unknown;
  /** Where it came from, when not the page itself. */
  source?: string;
}

export interface RejectionRecord extends RecordBase {
  type: 'rejection';
  reason: unknown;
  /** Where it came from, when not the page itself. */
  source?: string;
}

export interface ResourceErrorRecord extends RecordBase {
  type: 'resource-error';
  tag: string;
  url: string;
}

export interface InternalRecord extends RecordBase {
  type: 'onthego';
  message: string;
}

export interface ReplRecord extends RecordBase {
  type: 'repl';
  kind: 'input' | 'result' | 'error';
  code?: string;
  value?: unknown;
  label?: string;
}

export type CaptureRecord =
  | ConsoleRecord
  | ErrorRecord
  | RejectionRecord
  | ResourceErrorRecord
  | InternalRecord
  | ReplRecord;

/** A record before the capture layer assigns its id and time. */
export type NewRecord = CaptureRecord extends infer R
  ? R extends CaptureRecord
    ? Omit<R, 'id' | 'time'>
    : never
  : never;

export type Unsubscribe = () => void;

export interface Capture {
  all(): CaptureRecord[];
  add(record: NewRecord): CaptureRecord;
  subscribe(listener: (record: CaptureRecord) => void): Unsubscribe;
  cleanStack(stack: unknown): string;
}

/** A captured body: text when it is readable and textual, otherwise a note. */
export interface BodyPreview {
  /** The text, possibly truncated; null when not captured. */
  text: string | null;
  /** Size in bytes, when known. */
  size: number | null;
  truncated: boolean;
  /** Why there is no text, or what kind of body it is ("FormData", "Blob (image/png)"). */
  note?: string;
}

export type RequestState = 'pending' | 'done' | 'error' | 'aborted';

/** What the browser's Resource Timing API says about a load the page made itself. */
export interface ResourceTiming {
  /** How the load started: script, link, img, css, navigation, iframe, other… */
  initiator: string;
  /** The network protocol, such as "h2", when the server allows it to be read. */
  protocol: string;
  /** Bytes over the network (0 when served from the cache, or when hidden). */
  transferSize: number;
  /** Bytes of the body before and after decompression. */
  encodedSize: number;
  decodedSize: number;
  /** Time spent in each phase, in ms; null when the server doesn't allow it to be read. */
  phases: { redirect: number; dns: number; connect: number; tls: number; waiting: number; download: number } | null;
}

/** One message on a WebSocket or EventSource connection. */
export interface SocketMessage {
  dir: 'sent' | 'received';
  /** Epoch milliseconds. */
  time: number;
  /** The text, possibly truncated; null for binary data. */
  text: string | null;
  /** Size in bytes, when known. */
  size: number | null;
  truncated: boolean;
  /** What kind of binary data it was ("Blob", "ArrayBuffer"). */
  note?: string;
  /** For EventSource: the event type, when it isn't "message", and the event id. */
  event?: string;
  lastEventId?: string;
}

/** What a WebSocket or EventSource connection has done so far. */
export interface SocketInfo {
  /** The subprotocol the server chose (WebSocket only). */
  protocol: string;
  /** The most recent messages, oldest first. */
  messages: SocketMessage[];
  /** How many messages there have been, including ones no longer kept. */
  total: number;
  /** Set once the connection has closed. */
  closed?: { code?: number; reason?: string; clean?: boolean };
  /** Lets the panel act on the live connection while it is open. */
  controls?: { send?(text: string): void; close(): void };
}

/**
 * One request: a fetch or XMLHttpRequest (fields fill in as it progresses),
 * or a resource or the document, as reported by Resource Timing once loaded.
 */
export interface NetworkEntry {
  id: number;
  kind: 'fetch' | 'xhr' | 'resource' | 'document' | 'websocket' | 'eventsource';
  method: string;
  url: string;
  /** Epoch milliseconds when the request started. */
  time: number;
  /** performance.now() when the request started. */
  start: number;
  requestHeaders: Array<[string, string]>;
  requestBody: BodyPreview | null;
  state: RequestState;
  status?: number;
  statusText?: string;
  /** The final URL after redirects, when it differs. */
  responseUrl?: string;
  responseHeaders?: Array<[string, string]>;
  /** The response's Content-Type, without parameters. */
  contentType?: string;
  responseBody?: BodyPreview;
  /** performance.now() when the response headers arrived. */
  headersAt?: number;
  /** performance.now() when the request finished (the body was read, or it failed). */
  endAt?: number;
  error?: string;
  /** Resource and document loads only. */
  timing?: ResourceTiming;
  /** WebSocket and EventSource connections only. */
  socket?: SocketInfo;
}

/** The request log the bootstrap keeps when the network tool is requested. */
export interface NetworkLog {
  /** Every request still in the log, oldest first. */
  entries(): NetworkEntry[];
  /** Calls listener with an entry when it is added and each time it changes. */
  subscribe(listener: (entry: NetworkEntry) => void): Unsubscribe;
}

/** A message between the page and a worker. */
export interface WorkerMessage {
  dir: 'sent' | 'received';
  /** Epoch milliseconds. */
  time: number;
  /** The message as the receiving side got it (a structured clone). */
  data: unknown;
}

export interface WorkerError {
  time: number;
  message: string;
  filename?: string;
  lineno?: number;
  colno?: number;
}

/** A console call made inside a worker, kept on the worker's page. */
export interface WorkerConsoleRecord {
  /** Epoch milliseconds. */
  time: number;
  method: string;
  level: 'log' | 'info' | 'warn' | 'error' | 'debug';
  args: unknown[];
}

/**
 * A Worker or SharedWorker the page created, or (kind "service") the
 * messages between the page and one service worker script.
 */
export interface WorkerEntry {
  id: number;
  kind: 'dedicated' | 'shared' | 'service';
  /** The script URL, resolved against the page. */
  url: string;
  name: string;
  type: 'classic' | 'module';
  /** Epoch milliseconds. */
  time: number;
  /** "closed" when the worker called self.close(). */
  state: 'running' | 'terminated' | 'closed';
  /** Epoch milliseconds when it stopped. */
  endedAt?: number;
  errors: WorkerError[];
  /** The most recent messages, oldest first. */
  messages: WorkerMessage[];
  /** How many messages there have been, including ones no longer kept. */
  total: number;
  /** Whether its console output is captured (shown on its page and in the Console tool). */
  consoleForwarded: boolean;
  /** The most recent console calls made inside it, oldest first (only when captured). */
  logs: WorkerConsoleRecord[];
  /** How many console calls there have been, including ones no longer kept. */
  logTotal: number;
  /** Lets the panel act on the live worker. */
  controls?: {
    post(data: unknown): void;
    terminate?(): void;
    /** Resolves with the round trip in ms once the worker's event loop answers (captured workers only). */
    ping?(): Promise<number>;
  };
}

/** The workers the bootstrap has seen, when the workers tool is requested. */
export interface WorkerLog {
  entries(): WorkerEntry[];
  /** Calls listener with an entry when it is added and each time it changes. */
  subscribe(listener: (entry: WorkerEntry) => void): Unsubscribe;
}

export interface Settings {
  get<T>(key: string, fallback: T): T;
  set(key: string, value: unknown): void;
  remove(key: string): void;
}

export interface Events {
  on(name: string, handler: (data: unknown) => void): Unsubscribe;
  emit(name: string, data?: unknown): void;
}

export interface InspectOptions {
  /** Show a top-level string without quotes. */
  raw?: boolean;
  /** Start expanded. */
  expand?: boolean;
}

export type Child = Node | string | number | null | undefined | false;
export type Children = Child | Child[];
export type Attrs = Record<string, unknown>;

export interface UiApi {
  root: ShadowRoot;
  host: HTMLElement;
  h(tag: string, attrs?: Attrs | null, children?: Children): HTMLElement;
  inspect(value: unknown, options?: InspectOptions): HTMLElement;
  open(toolId?: string): void;
  close(): void;
  toggle(): void;
  select(toolId: string): void;
  isOpen(): boolean;
  addStyle(css: string, key?: string): void;
  isOwn(node: unknown): boolean;
  addLayer(): HTMLElement;
  visibleArea(): { top: number; bottom: number };
}

export interface ToolContext {
  id: string;
  config: Config;
  capture: Capture;
  events: Events;
  settings: Settings;
  /** Set once the wrapper has loaded. */
  readonly ui: UiApi | null;
}

/** The ToolContext a mounted tool receives: the wrapper is always present. */
export interface MountedContext extends ToolContext {
  readonly ui: UiApi;
}

export interface ToolDefinition {
  id: string;
  title?: string;
  /** Runs as soon as the tool registers. */
  install?(ctx: ToolContext): void;
  /** Runs the first time the tool's tab is shown. */
  mount?(container: HTMLElement, ctx: MountedContext): void;
  show?(container: HTMLElement, ctx: MountedContext): void;
  hide?(container: HTMLElement, ctx: MountedContext): void;
}

export interface Tool {
  id: string;
  title: string;
  definition: ToolDefinition;
  ctx: ToolContext;
}

export interface OnTheGoApi {
  __bootstrapped: true;
  version: string;
  config: Config;
  base: string | null;
  storagePrefix: string;
  nativeConsole: Partial<Record<string, (...args: unknown[]) => void>>;
  /** The page's fetch from before any capture was installed, for OnTheGo's own reads (not logged). */
  nativeFetch?: typeof fetch;
  capture: Capture;
  /** Requests captured since startup; null unless the network tool was requested. */
  network: NetworkLog | null;
  /** Workers created since startup; null unless the workers tool was requested. */
  workers: WorkerLog | null;
  events: Events;
  settings(namespace: string): Settings;
  register(definition: ToolDefinition): Tool | null;
  onRegister(listener: (tool: Tool) => void): void;
  tools(): Tool[];
  ui: UiApi | null;
}

declare global {
  interface Window {
    OnTheGo?: OnTheGoApi;
    $0?: Element;
  }
}
