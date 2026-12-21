import type { Provider } from '../src/genie/provider.ts';

// Explicit offline demo only. Production startup never imports this adapter.
export const testProvider: Provider = {
  label: 'Test provider · offline',
  async propose(request) {
    return { name: request.functions[0]!.name, args: JSON.parse(request.intent).parameters };
  },
};
