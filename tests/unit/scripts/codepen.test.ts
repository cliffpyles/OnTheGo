// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { API_BASE, CodePenError, collectFiles, deployPen, planChanges, redact } from '../../../scripts/lib/codepen.ts';

interface Call {
  method: string;
  path: string;
  headers: Record<string, string>;
  body: Record<string, unknown> | null;
}

type Reply = { status?: number; json?: unknown; text?: string };

/** A fake API: answers each request from `routes` ("METHOD /path" → reply or list of replies), recording it. */
function fakeApi(routes: Record<string, Reply | Reply[]>) {
  const calls: Call[] = [];
  const fakeFetch = (async (url: string, init: RequestInit) => {
    const path = url.slice(API_BASE.length);
    calls.push({
      method: init.method as string,
      path,
      headers: init.headers as Record<string, string>,
      body: init.body ? JSON.parse(init.body as string) : null
    });
    const route = routes[`${init.method} ${path}`];
    const reply = Array.isArray(route) ? route.shift() : route;
    if (!reply) return new Response(JSON.stringify({ error: 'not found' }), { status: 404 });
    return new Response(reply.text ?? JSON.stringify(reply.json), { status: reply.status ?? 200 });
  }) as unknown as typeof globalThis.fetch;
  return { fetch: fakeFetch, calls };
}

const pen = { editor: 'V2', saved_version: { id: 'v1' }, urls: { editor: 'https://codepen.io/x/pen/abc', preview: 'https://p/abc' } };
const build = (status: string, extra: object = {}) => ({ id: 'v2', status, next_id: null, errors: [], ...extra });
const files = [{ path: 'index.html', content: '<h1>Hi</h1>' }, { path: 'data/menu.json', content: '{}' }];

function deploy(routes: Record<string, Reply | Reply[]>, extra: Partial<Parameters<typeof deployPen>[0]> = {}) {
  const api = fakeApi({
    'GET /v2/pens/abc': { json: pen },
    'GET /v2/pens/abc/files': { json: [{ path: '/index.html' }, { path: '/script.js' }, { path: '/.codepen/pen.config.json' }] },
    ...routes
  });
  const log: string[] = [];
  const result = deployPen({ apiKey: 'cp_user_test', penId: 'abc', files, label: 'OnTheGo v1.2.3', fetch: api.fetch, log: (m) => log.push(m), ...extra });
  return { api, log, result };
}

describe('collectFiles', () => {
  it('lists every file under a folder with forward-slash paths, sorted', () => {
    const dir = mkdtempSync(join(tmpdir(), 'otg-pen-'));
    try {
      mkdirSync(join(dir, 'data'));
      writeFileSync(join(dir, 'index.html'), '<p>x</p>');
      writeFileSync(join(dir, 'data', 'menu.json'), '{}');
      expect(collectFiles(dir)).toEqual([{ path: 'data/menu.json', content: '{}' }, { path: 'index.html', content: '<p>x</p>' }]);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
});

describe('planChanges', () => {
  it('writes every file and deletes the others, keeping .codepen settings and the Prettier config', () => {
    expect(planChanges([{ path: '/a.html', content: 'a' }], ['/a.html', '/old.js', '/.codepen/pen.config.json', '/prettier.config.json', 'src/x.css'])).toEqual({
      changes: [{ path: 'a.html', content: 'a' }, { path: 'old.js', delete: true }, { path: 'src/x.css', delete: true }],
      deleted: ['old.js', 'src/x.css']
    });
  });
});

describe('deployPen', () => {
  it('writes the files as one labelled version on top of the head it read, with the API key', async () => {
    const { api, log, result } = deploy({ 'PUT /v2/pens/abc/files': { json: { version: { id: 'v2', preview_url: 'https://p/v2' }, build: build('Success') } } });
    expect(await result).toEqual({ versionId: 'v2', written: ['index.html', 'data/menu.json'], deleted: ['script.js'] });
    expect(api.calls.map((c) => `${c.method} ${c.path}`)).toEqual(['GET /v2/pens/abc', 'GET /v2/pens/abc/files', 'PUT /v2/pens/abc/files']);
    expect(api.calls[0]?.headers).toEqual({ Authorization: 'Bearer cp_user_test', Accept: 'application/json' });
    expect(api.calls[2]?.headers['Content-Type']).toBe('application/json');
    expect(api.calls[2]?.body).toEqual({
      files: [{ path: 'index.html', content: '<h1>Hi</h1>' }, { path: 'data/menu.json', content: '{}' }, { path: 'script.js', delete: true }],
      label: 'OnTheGo v1.2.3',
      wait: 60,
      expected_version_id: 'v1'
    });
    expect(log).toEqual(['Writing 2 files and deleting script.js as "OnTheGo v1.2.3".']);
  });

  it('works on a Pen with no saved version yet, and without a log', async () => {
    const api = fakeApi({
      'GET /v2/pens/abc': { json: { editor: 'V2', saved_version: null, urls: null } },
      'GET /v2/pens/abc/files': { json: [] },
      'PUT /v2/pens/abc/files': { json: { version: null, build: build('Success') } }
    });
    const result = await deployPen({ apiKey: 'k', penId: 'abc', files, label: 'l', fetch: api.fetch, wait: 0 });
    expect(result).toMatchObject({ deleted: [] });
    expect(api.calls[2]?.body).not.toHaveProperty('expected_version_id');
    expect(api.calls[2]?.body?.wait).toBe(0);
  });

  it('polls a build that is still running, and follows the compiler’s follow-up build', async () => {
    const { api, log, result } = deploy({
      'PUT /v2/pens/abc/files': { json: { version: { id: 'v2' }, build: build('Running') } },
      'GET /v2/builds/v2?wait=60': { json: build('Canceled', { next_id: 'v3' }) },
      'GET /v2/builds/v3?wait=60': [{ json: build('Queued', { id: 'v3' }) }, { json: build('Success', { id: 'v3' }) }]
    });
    expect((await result).versionId).toBe('v3');
    expect(api.calls.slice(3).map((c) => c.path)).toEqual(['/v2/builds/v2?wait=60', '/v2/builds/v3?wait=60', '/v2/builds/v3?wait=60']);
    expect(log.slice(1)).toEqual(['The build is running; waiting for it.', 'The build is canceled; waiting for it.', 'The build is queued; waiting for it.']);
  });

  it('reports a failed build with its errors', async () => {
    const { result } = deploy({
      'PUT /v2/pens/abc/files': { json: { version: null, build: build('Failed', { errors: [{ message: 'bad markup', path: '/index.html' }, { message: 'oops', path: null }] }) } }
    });
    await expect(result).rejects.toThrow('The files were saved, but the build ended as Failed: /index.html: bad markup; oops.');
  });

  it('gives up on a build that keeps running, and on a missing build', async () => {
    const running = deploy({
      'PUT /v2/pens/abc/files': { json: { build: build('Running') } },
      'GET /v2/builds/v2?wait=60': { json: build('Running') }
    }, { polls: 2 });
    const stuck = deploy({
      'PUT /v2/pens/abc/files': { json: { build: build('Running') } },
      'GET /v2/builds/v2?wait=60': { status: 500, json: { message: 'oops', code: 'INTERNAL' } }
    });
    await expect(stuck.result).rejects.toThrow('Checking the build failed with 500 INTERNAL: oops.');
    await expect(deploy({ 'GET /v2/pens/abc/files': { status: 500, json: { message: 'x' } } }).result).rejects.toThrow('Listing the Pen’s files failed');
    await expect(running.result).rejects.toThrow('the build ended as Running.');
    const canceled = deploy({ 'PUT /v2/pens/abc/files': { json: { build: build('Canceled') } } });
    await expect(canceled.result).rejects.toThrow('the build ended as Canceled.');
    const none = deploy({ 'PUT /v2/pens/abc/files': { json: { version: null, build: null } } });
    await expect(none.result).rejects.toThrow('the build did not report.');
  });

  it('refuses a Pen made in the classic editor', async () => {
    const { result, api } = deploy({ 'GET /v2/pens/abc': { json: { ...pen, editor: 'Classic' } } });
    await expect(result).rejects.toThrow('classic editor');
    expect(api.calls).toHaveLength(1);
  });

  it('turns API errors into readable messages', async () => {
    const conflict = deploy({ 'PUT /v2/pens/abc/files': { status: 409, json: { message: 'the Pen’s head is v9, not v1; read it again and retry', code: 'CONFLICT' } } });
    const err = await conflict.result.catch((e: unknown) => e as CodePenError);
    expect(err).toBeInstanceOf(CodePenError);
    expect(err).toMatchObject({ status: 409, code: 'CONFLICT', name: 'CodePenError' });
    expect((err as Error).message).toBe('Writing the files failed with 409 CONFLICT: the Pen’s head is v9, not v1; read it again and retry.');

    const limited = deploy({ 'GET /v2/pens/abc': { status: 429, json: { message: 'hourly limit reached', code: 'RATE_LIMITED', retry_after_seconds: 120 } } });
    await expect(limited.result).rejects.toThrow('Reading the Pen failed with 429 RATE_LIMITED: hourly limit reached. Retry after 120 s.');

    const html = deploy({ 'GET /v2/pens/abc': { status: 502, text: '<html>Bad gateway</html>' } });
    await expect(html.result).rejects.toThrow('Reading the Pen failed with 502: <html>Bad gateway</html>.');

    const empty = deploy({ 'GET /v2/pens/abc': { status: 503, text: '' } });
    await expect(empty.result).rejects.toThrow(/failed with 503: /);

    const missing = deploy({ 'GET /v2/pens/abc': { status: 401, json: { message: 'invalid or missing API key' } } });
    await expect(missing.result).rejects.toMatchObject({ code: null, message: 'Reading the Pen failed with 401: invalid or missing API key.' });
  });

  it('escapes the Pen id in paths', async () => {
    const api = fakeApi({});
    await deployPen({ apiKey: 'k', penId: 'a/b', files, label: 'l', fetch: api.fetch }).catch(() => {});
    expect(api.calls[0]?.path).toBe('/v2/pens/a%2Fb');
  });

  it('never puts the API key or the Pen id in an error or a log line', async () => {
    const key = 'cp_user_SECRETKEY123';
    const id = 'PenId 42/x';
    const encoded = encodeURIComponent(id);
    const secretFree = (text: string) => !text.includes(key) && !text.includes(id) && !text.includes(encoded);
    const run = (routes: Record<string, Reply | Reply[]>, fetchOverride?: typeof fetch) => {
      const api = fakeApi({
        [`GET /v2/pens/${encoded}`]: { json: pen },
        [`GET /v2/pens/${encoded}/files`]: { json: [{ path: `/${id}.txt` }] },
        ...routes
      });
      const log: string[] = [];
      const result = deployPen({ apiKey: key, penId: id, files, label: `label ${id}`, fetch: fetchOverride ?? api.fetch, log: (m) => log.push(m) });
      return { result, log };
    };

    // CodePen echoes both secrets back in an error.
    const echoed = run({ [`PUT /v2/pens/${encoded}/files`]: { status: 400, json: { message: `bad key ${key} for /v2/pens/${encoded} (${id})`, code: 'BAD_USER_INPUT' } } });
    const err = (await echoed.result.catch((e: unknown) => e)) as CodePenError;
    expect(err).toBeInstanceOf(CodePenError);
    expect(err.message).toBe('Writing the files failed with 400 BAD_USER_INPUT: bad key *** for /v2/pens/*** (***).');
    expect([err.status, err.code]).toEqual([400, 'BAD_USER_INPUT']);
    // The log line named a file and a label that contain the id.
    expect(echoed.log).toEqual(['Writing 2 files and deleting ***.txt as "label ***".']);
    expect(echoed.log.every(secretFree)).toBe(true);

    // A failure below the API, such as the network, can carry a URL.
    const offline = run({}, (async (url: string) => { throw new TypeError(`fetch failed for ${url} with Bearer ${key}`); }) as unknown as typeof fetch);
    const failure = (await offline.result.catch((e: unknown) => e)) as Error;
    expect(failure.message).toBe('Could not reach CodePen: fetch failed for https://api.codepen.io/v2/pens/*** with Bearer ***');
    expect(secretFree(failure.message)).toBe(true);

    const odd = run({}, (async () => { throw 'plain ' + key; }) as unknown as typeof fetch);
    expect(((await odd.result.catch((e: unknown) => e)) as Error).message).toBe('Could not reach CodePen: plain ***');
  });
});

describe('redact', () => {
  it('replaces every secret, longest first, and leaves very short ones alone', () => {
    expect(redact('key abcd and abcdef, abc', ['abcd', 'abcdef', 'abc', ''])).toBe('key *** and ***, abc');
    expect(redact('nothing here', ['secret'])).toBe('nothing here');
  });
});
