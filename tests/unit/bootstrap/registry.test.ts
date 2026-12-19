import { createRegistry } from '../../../src/bootstrap/registry.ts';
import type { ToolContext, ToolDefinition } from '../../../src/types.ts';

function setup() {
  const report = vi.fn();
  const createContext = vi.fn((id: string) => ({ id }) as unknown as ToolContext);
  const registry = createRegistry(createContext, report);
  return { registry, report, createContext };
}

describe('createRegistry', () => {
  it('registers a tool, defaults its title to its id, and runs install with its context', () => {
    const { registry } = setup();
    const install = vi.fn();
    const tool = registry.register({ id: 'console', install });
    expect(tool).toMatchObject({ id: 'console', title: 'console' });
    expect(install).toHaveBeenCalledWith(tool?.ctx);
    expect(registry.tools().map((t) => t.id)).toEqual(['console']);
  });

  it('keeps registration order and returns copies of the list', () => {
    const { registry } = setup();
    registry.register({ id: 'b', title: 'B' });
    registry.register({ id: 'a' });
    const list = registry.tools();
    list.pop();
    expect(registry.tools().map((t) => t.title)).toEqual(['B', 'a']);
  });

  it.each([
    ['missing definition', undefined],
    ['missing id', {}],
    ['non-string id', { id: 5 }],
    ['invalid characters', { id: 'Bad Name' }]
  ])('rejects a tool with %s', (_, definition) => {
    const { registry, report } = setup();
    expect(registry.register(definition as unknown as ToolDefinition)).toBeNull();
    expect(report).toHaveBeenCalledWith('error', expect.stringContaining('valid id'));
    expect(registry.tools()).toHaveLength(0);
  });

  it('ignores a second tool with the same id', () => {
    const { registry, report } = setup();
    registry.register({ id: 'console', title: 'First' });
    expect(registry.register({ id: 'console', title: 'Second' })).toBeNull();
    expect(registry.tools()[0]?.title).toBe('First');
    expect(report).toHaveBeenCalledWith('warn', expect.stringContaining('already registered'));
  });

  it('keeps a tool whose install throws, and reports the failure', () => {
    const { registry, report } = setup();
    const tool = registry.register({
      id: 'x',
      install() {
        throw new Error('broken');
      }
    });
    expect(tool).not.toBeNull();
    expect(report).toHaveBeenCalledWith('error', 'The tool "x" failed to install: broken');
    registry.register({
      id: 'y',
      install() {
        throw 'plain';
      }
    });
    expect(report).toHaveBeenCalledWith('error', 'The tool "y" failed to install: plain');
  });

  it('replays existing tools to new listeners, then notifies them of later ones', () => {
    const { registry } = setup();
    registry.register({ id: 'a' });
    const seen: string[] = [];
    registry.onRegister((tool) => seen.push(tool.id));
    registry.register({ id: 'b' });
    expect(seen).toEqual(['a', 'b']);
  });

  it('reports a failing listener without blocking registration', () => {
    const { registry, report } = setup();
    registry.onRegister(() => {
      throw new Error('listener');
    });
    expect(registry.register({ id: 'a' })).not.toBeNull();
    expect(report).toHaveBeenCalledWith('warn', 'A registry listener failed: listener');
  });
});
