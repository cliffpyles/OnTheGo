import type { Events, Settings } from '../types.ts';

export const STORAGE_PREFIX = 'onthego:';

/**
 * JSON settings in localStorage under `onthego:<namespace>:<key>`. Every
 * operation tolerates storage being unavailable (sandboxed frames, private
 * modes), in which case reads return the fallback and writes do nothing.
 */
export function createSettings(namespace: string, storage: () => Storage | null): Settings {
  const prefix = STORAGE_PREFIX + namespace + ':';
  return {
    get<T>(key: string, fallback: T): T {
      try {
        const raw = storage()?.getItem(prefix + key);
        return raw == null ? fallback : (JSON.parse(raw) as T);
      } catch {
        return fallback;
      }
    },
    set(key, value) {
      try {
        storage()?.setItem(prefix + key, JSON.stringify(value));
      } catch {
        /* ignore */
      }
    },
    remove(key) {
      try {
        storage()?.removeItem(prefix + key);
      } catch {
        /* ignore */
      }
    }
  };
}

/** A minimal event bus. A failing handler is reported and doesn't stop the others. */
export function createEvents(onError: (name: string, err: unknown) => void): Events {
  const handlers: Record<string, Array<(data: unknown) => void>> = Object.create(null);
  return {
    on(name, handler) {
      (handlers[name] ??= []).push(handler);
      return () => {
        const list = handlers[name] ?? [];
        const index = list.indexOf(handler);
        if (index >= 0) list.splice(index, 1);
      };
    },
    emit(name, data) {
      for (const handler of (handlers[name] ?? []).slice()) {
        try {
          handler(data);
        } catch (err) {
          onError(name, err);
        }
      }
    }
  };
}
