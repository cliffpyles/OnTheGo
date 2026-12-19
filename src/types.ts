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
}

export interface ErrorRecord extends RecordBase {
  type: 'error';
  message: string;
  filename?: string;
  lineno?: number;
  colno?: number;
  error?: unknown;
}

export interface RejectionRecord extends RecordBase {
  type: 'rejection';
  reason: unknown;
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
  capture: Capture;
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
