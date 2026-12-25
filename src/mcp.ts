import type { z } from 'zod';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { createMcpHandler, McpServer, type CallToolResult } from '@modelcontextprotocol/server';
import type { Commerce } from './commerce.ts';
import { tools, type ToolName } from './contract.ts';
import { Problem } from './errors.ts';

function response(facts: object, isError = false): CallToolResult {
  return {
    isError, structuredContent: facts,
    content: [{ type: 'text', text: JSON.stringify(facts) }],
  };
}

export function mcpEndpoint(commerce: Commerce) {
  const handler = createMcpHandler(({ authInfo }) => {
    const owner = authInfo?.extra?.owner;
    if (typeof owner !== 'string') throw new Error('Missing verified identity.');
    const grant = authInfo?.extra?.grant;
    const server = new McpServer({ name: 'twiggy', version: '0.1.0' });
    for (const name of Object.keys(tools) as ToolName[]) {
      const readOnlyHint = ['search_restaurants', 'get_menu', 'view_cart', 'track_order'].includes(name);
      server.registerTool<z.ZodObject, z.ZodObject>(name, { ...tools[name], annotations: { readOnlyHint } },
        async (input: unknown): Promise<CallToolResult> => {
          try {
            return response(await commerce.execute(name, owner, input, typeof grant === 'string' ? grant : undefined));
          } catch (error) {
            if (error instanceof Problem) return response(error.body(), true);
            return response({ code: 'SERVICE_UNAVAILABLE', message: 'Something went wrong. Call view_cart or track_order to see where things stand before you try again.' }, true);
          }
        });
    }
    return server;
  }, { legacy: 'stateless' });
  return { handle: toNodeHandler(handler, { maxRequestBodySize: 64 * 1024 }), close: handler.close };
}
