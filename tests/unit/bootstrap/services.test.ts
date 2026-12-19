import { createEvents, createSettings, STORAGE_PREFIX } from '../../../src/bootstrap/services.ts';
import { memoryStorage } from '../../helpers/fake-window.ts';

describe('createSettings', () => {
  it('round-trips JSON values under a namespaced key', () => {
    const storage = memoryStorage();
    const settings = createSettings('tool:console', () => storage);
    settings.set('history', ['a', 'b']);
    expect(storage.getItem(STORAGE_PREFIX + 'tool:console:history')).toBe('["a","b"]');
    expect(settings.get('history', [])).toEqual(['a', 'b']);
    settings.remove('history');
    expect(settings.get('history', 'fallback')).toBe('fallback');
  });

  it('returns the fallback for corrupt JSON', () => {
    const storage = memoryStorage();
    storage.setItem('onthego:x:k', '{not json');
    expect(createSettings('x', () => storage).get('k', 7)).toBe(7);
  });

  it('works without storage at all', () => {
    const settings = createSettings('x', () => null);
    settings.set('k', 1);
    settings.remove('k');
    expect(settings.get('k', 'none')).toBe('none');
  });

  it('swallows storage errors (quota, sandboxed frames)', () => {
    const throwing = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('denied');
      }
    } as unknown as Storage;
    const settings = createSettings('x', () => throwing);
    expect(() => settings.set('k', 1)).not.toThrow();
    expect(() => settings.remove('k')).not.toThrow();
    expect(settings.get('k', 'fb')).toBe('fb');
  });
});

describe('createEvents', () => {
  it('delivers data to handlers of the named event only', () => {
    const events = createEvents(vi.fn());
    const a = vi.fn();
    const b = vi.fn();
    events.on('a', a);
    events.on('b', b);
    events.emit('a', 1);
    expect(a).toHaveBeenCalledWith(1);
    expect(b).not.toHaveBeenCalled();
  });

  it('stops delivering after unsubscribe, and unsubscribing unknown handlers is harmless', () => {
    const events = createEvents(vi.fn());
    const handler = vi.fn();
    const off = events.on('a', handler);
    off();
    off();
    events.emit('a');
    events.emit('never-registered');
    expect(handler).not.toHaveBeenCalled();
  });

  it('reports a failing handler and keeps calling the rest', () => {
    const onError = vi.fn();
    const events = createEvents(onError);
    const after = vi.fn();
    events.on('a', () => {
      throw new Error('boom');
    });
    events.on('a', after);
    events.emit('a');
    expect(after).toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith('a', expect.objectContaining({ message: 'boom' }));
  });
});
