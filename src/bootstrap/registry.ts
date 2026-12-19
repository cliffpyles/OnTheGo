import type { Tool, ToolContext, ToolDefinition } from '../types.ts';
import { ID_PATTERN } from './config.ts';

export interface Registry {
  register(definition: ToolDefinition): Tool | null;
  onRegister(listener: (tool: Tool) => void): void;
  tools(): Tool[];
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Keeps registered tools in registration order. `install` runs as soon as a
 * tool registers; listeners (the wrapper) hear about every tool, including
 * ones registered before they subscribed.
 */
export function createRegistry(
  createContext: (id: string) => ToolContext,
  report: (level: 'warn' | 'error', message: string) => void
): Registry {
  const tools: Tool[] = [];
  const listeners: Array<(tool: Tool) => void> = [];

  return {
    register(definition) {
      if (!definition || typeof definition.id !== 'string' || !ID_PATTERN.test(definition.id)) {
        report('error', 'A tool tried to register without a valid id (lowercase letters, digits, dashes).');
        return null;
      }
      if (tools.some((tool) => tool.id === definition.id)) {
        report('warn', 'The tool "' + definition.id + '" is already registered; the second copy was ignored.');
        return null;
      }
      const tool: Tool = {
        id: definition.id,
        title: definition.title || definition.id,
        definition,
        ctx: createContext(definition.id)
      };
      tools.push(tool);
      if (typeof definition.install === 'function') {
        try {
          definition.install(tool.ctx);
        } catch (err) {
          report('error', 'The tool "' + tool.id + '" failed to install: ' + message(err));
        }
      }
      for (const listener of listeners.slice()) {
        try {
          listener(tool);
        } catch (err) {
          report('warn', 'A registry listener failed: ' + message(err));
        }
      }
      return tool;
    },
    onRegister(listener) {
      tools.slice().forEach((tool) => listener(tool));
      listeners.push(listener);
    },
    tools: () => tools.slice()
  };
}
