import type { Config } from '../types.ts';

/** Every OnTheGo query parameter starts with this prefix. */
export const PARAM_PREFIX = 'otg.';

/** The tools OnTheGo ships, in the order an empty `otg.tools` loads them. */
export const ALL_TOOLS = ['console', 'elements', 'network', 'storage', 'workers', 'info'];
export const ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

function absorb(target: Config, params: URLSearchParams): void {
  params.forEach((value, key) => {
    if (key.startsWith(PARAM_PREFIX)) target[key.slice(PARAM_PREFIX.length)] = value;
  });
}

/**
 * Reads `otg.*` parameters from the bootstrap script's own URL and from the
 * page URL. Values on the page URL win. Parameters without the prefix are
 * ignored, so unrelated query strings (cache busters, the page's own
 * parameters) never change OnTheGo's behavior.
 */
export function readConfig(scriptSrc: string, pageSearch: string): Config {
  const config: Config = {};
  if (scriptSrc) {
    try {
      absorb(config, new URL(scriptSrc).searchParams);
    } catch {
      /* ignore a malformed src */
    }
  }
  absorb(config, new URLSearchParams(pageSearch));
  return config;
}

function withTrailingSlash(url: string): string {
  return url.endsWith('/') ? url : url + '/';
}

/**
 * The URL other files are loaded relative to: the `base` parameter when
 * given, otherwise the directory the bootstrap script was loaded from.
 * Returns null when neither is available (bootstrap pasted inline).
 */
export function resolveBase(config: Config, scriptSrc: string, pageHref: string): string | null {
  try {
    if (config.base) return withTrailingSlash(new URL(config.base, pageHref).href);
    if (scriptSrc) return new URL('.', scriptSrc).href;
  } catch {
    /* fall through */
  }
  return null;
}

/**
 * The URL of one file: `src.<name>` when given (resolved against the base,
 * or the page when there is no base), otherwise defaultPath under the base.
 */
export function fileUrl(
  config: Config,
  base: string | null,
  name: string,
  defaultPath: string,
  pageHref: string
): string | null {
  const override = config['src.' + name];
  try {
    if (override) return new URL(override, base || pageHref).href;
    if (base) return new URL(defaultPath, base).href;
  } catch {
    /* fall through */
  }
  return null;
}

export interface ToolList {
  ids: string[];
  /** Names that were dropped because they are not valid tool ids. */
  invalid: string[];
}

/**
 * Parses the `tools` parameter: comma-separated, lowercased, de-duplicated.
 * Returns null when the parameter is absent, which means OnTheGo stays off.
 * A parameter that lists no names (`otg.tools` or `otg.tools=`) means every
 * tool OnTheGo ships.
 */
export function parseTools(value: string | undefined): ToolList | null {
  if (value == null) return null;
  const requested = value
    .split(',')
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
  const ids: string[] = [];
  const invalid: string[] = [];
  for (const id of requested.length ? requested : ALL_TOOLS) {
    if (!ID_PATTERN.test(id)) invalid.push(id);
    else if (!ids.includes(id)) ids.push(id);
  }
  return { ids, invalid };
}

/** True for values that turn an option off: 0, false, no, off. */
export function isOff(value: string | undefined): boolean {
  return value != null && /^(0|false|no|off|hidden|hide)$/i.test(value.trim());
}
