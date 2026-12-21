import { meanings, type Provider } from '../src/genie/provider.ts';
const fields = Object.fromEntries(Object.entries(meanings).map(([key, meaning]) => [meaning, key]));

// Explicit offline demo only. Production startup never imports this adapter.
export const testProvider: Provider = {
  label: 'Test provider · offline',
  async propose(request) {
    const { requirements } = JSON.parse(request.intent);
    const args = Object.fromEntries(Object.entries(requirements).map(([meaning, value]) => [fields[meaning]!, value]));
    return { name: request.functions[0]!.name, args };
  },
};
