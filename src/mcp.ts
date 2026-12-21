import { toNodeHandler } from '@modelcontextprotocol/node';
import { createMcpHandler, McpServer, type ToolErrorResult } from '@modelcontextprotocol/server';
import type { Commerce } from './commerce.ts';
import { pendingDescription, pendingInputs, pendingOutput, searchTool } from './contract.ts';
import { principalSchema } from './identity.ts';

function toolError(error: Record<string, string>): ToolErrorResult {
  return {
    isError: true, structuredContent: error,
    content: [{ type: 'text', text: JSON.stringify(error) }],
  };
}

export function mcpEndpoint(commerce: Commerce) {
  const handler = createMcpHandler(({ authInfo }) => {
    const user = principalSchema.parse(authInfo?.extra?.principal);
    const server = new McpServer({ name: 'twiggy', version: '0.1.0' });
    server.registerTool('search_restaurants', {
      ...searchTool, annotations: { readOnlyHint: true },
    }, async input => {
      try {
        const result = await commerce.searchRestaurants(user, input);
        return { structuredContent: result, content: [{ type: 'text', text: JSON.stringify(result) }] };
      } catch {
        return toolError({ code: 'SEARCH_UNAVAILABLE', message: 'Search failed. Try again later.' });
      }
    });
    for (const [name, inputSchema] of Object.entries(pendingInputs)) {
      server.registerTool(name, {
        description: pendingDescription, inputSchema, outputSchema: pendingOutput,
      }, () => toolError({ code: 'NOT_IMPLEMENTED', tool: name, message: pendingDescription }));
    }
    return server;
  }, { legacy: 'stateless' });
  return { handle: toNodeHandler(handler, { maxRequestBodySize: 64 * 1024 }), close: handler.close };
}
