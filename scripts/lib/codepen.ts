/**
 * Writes a folder of files to a CodePen 2.0 Pen through the v2 REST API
 * (https://api.codepen.io). One PUT /v2/pens/{id}/files saves every change
 * as one version, which CodePen then builds.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

export const API_BASE = 'https://api.codepen.io';

export interface PenFile {
  path: string;
  content: string;
}

type FileChange = PenFile | { path: string; delete: true };

interface Build {
  id: string;
  status: 'Queued' | 'Running' | 'Success' | 'Failed' | 'Canceled';
  next_id: string | null;
  errors: Array<{ message: string; path: string | null }>;
}

export interface DeployResult {
  versionId: string;
  editorUrl: string | null;
  previewUrl: string | null;
  written: string[];
  deleted: string[];
}

export interface DeployOptions {
  apiKey: string;
  penId: string;
  files: PenFile[];
  /** Names the saved version, for example "OnTheGo v1.2.3". */
  label: string;
  fetch?: typeof fetch;
  log?: (message: string) => void;
  /** Seconds each request waits for the build (CodePen allows up to 75). */
  wait?: number;
  /** How many times to poll a build that is still running. */
  polls?: number;
}

export class CodePenError extends Error {
  readonly status: number;
  readonly code: string | null;

  constructor(message: string, status: number, code: string | null) {
    super(message);
    this.name = 'CodePenError';
    this.status = status;
    this.code = code;
  }
}

/** Every file under dir, with paths relative to it and "/" separators. Text files only. */
export function collectFiles(dir: string): PenFile[] {
  const files: PenFile[] = [];
  const walk = (current: string) => {
    for (const name of readdirSync(current).sort()) {
      const full = join(current, name);
      if (statSync(full).isDirectory()) walk(full);
      else files.push({ path: relative(dir, full).split(sep).join('/'), content: readFileSync(full, 'utf8') });
    }
  };
  walk(dir);
  return files;
}

/** Paths as CodePen returns them start with "/"; compare them without it. */
const normalize = (path: string) => path.replace(/^\/+/, '');

/**
 * The changes that make the Pen hold exactly `files`: writes for each, and
 * deletes for files the Pen has that `files` lacks. The Pen's own settings
 * under .codepen/ are left alone.
 */
export function planChanges(files: PenFile[], existing: string[]): { changes: FileChange[]; deleted: string[] } {
  const wanted = new Set(files.map((file) => normalize(file.path)));
  const deleted = existing.map(normalize).filter((path) => !wanted.has(path) && !path.startsWith('.codepen/'));
  return {
    changes: [...files.map((file) => ({ path: normalize(file.path), content: file.content })), ...deleted.map((path) => ({ path, delete: true as const }))],
    deleted
  };
}

export async function deployPen(options: DeployOptions): Promise<DeployResult> {
  const fetchFn = options.fetch ?? fetch;
  const log = options.log ?? (() => {});
  const wait = options.wait ?? 60;
  const pen = encodeURIComponent(options.penId);

  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const response = await fetchFn(API_BASE + path, {
      method,
      headers: {
        Authorization: `Bearer ${options.apiKey}`,
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' })
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const text = await response.text();
    let data: Record<string, unknown> | null = null;
    try {
      data = text ? (JSON.parse(text) as Record<string, unknown>) : null;
    } catch {
      data = null;
    }
    if (!response.ok) {
      const code = typeof data?.code === 'string' ? data.code : null;
      const message = typeof data?.message === 'string' ? data.message : text.slice(0, 200) || response.statusText;
      const retry = typeof data?.retry_after_seconds === 'number' ? ` Retry after ${data.retry_after_seconds} s.` : '';
      throw new CodePenError(`${method} ${path} failed with ${response.status}${code ? ' ' + code : ''}: ${message}.${retry}`, response.status, code);
    }
    return data as T;
  }

  const info = await call<{ editor: string; saved_version: { id: string } | null; urls: { editor: string; preview: string } | null }>(
    'GET', `/v2/pens/${pen}`
  );
  if (info.editor !== 'V2') {
    throw new CodePenError('The Pen was made in the classic editor; the API can only write CodePen 2.0 Pens.', 0, null);
  }
  const existing = await call<Array<{ path: string }>>('GET', `/v2/pens/${pen}/files`);
  const { changes, deleted } = planChanges(options.files, existing.map((file) => file.path));
  log(`Writing ${options.files.length} files` + (deleted.length ? ` and deleting ${deleted.join(', ')}` : '') + ` as "${options.label}".`);

  const written = await call<{ version: { id: string; preview_url: string | null } | null; build: Build | null }>(
    'PUT', `/v2/pens/${pen}/files`,
    {
      files: changes,
      label: options.label,
      wait,
      // Refuse to overwrite edits saved after the Pen was read.
      ...(info.saved_version ? { expected_version_id: info.saved_version.id } : {})
    }
  );

  let build = written.build;
  for (let poll = 0; build && poll < (options.polls ?? 4); poll++) {
    // Canceled means CodePen's compiler is applying changes of its own in a follow-up build.
    const next = build.status === 'Canceled' ? build.next_id : build.status === 'Queued' || build.status === 'Running' ? build.id : null;
    if (!next) break;
    log(`The build is ${build.status.toLowerCase()}; waiting for it.`);
    build = await call<Build>('GET', `/v2/builds/${encodeURIComponent(next)}?wait=${wait}`);
  }
  if (!build || build.status !== 'Success') {
    const errors = build?.errors.map((e) => (e.path ? `${e.path}: ` : '') + e.message).join('; ');
    throw new CodePenError(
      `The files were saved, but the build ${build ? 'ended as ' + build.status : 'did not report'}${errors ? ': ' + errors : ''}.`, 0, null
    );
  }
  return {
    versionId: build.id,
    editorUrl: info.urls?.editor ?? null,
    previewUrl: written.version?.preview_url ?? info.urls?.preview ?? null,
    written: options.files.map((file) => normalize(file.path)),
    deleted
  };
}
