import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/client/validators/ajv';
import { tools, type ToolName, type SearchInput } from '../contract.ts';
import { toolCalled } from './metrics.ts';
import { Problem } from '../errors.ts';
import type { Guard } from '../authority.ts';
import type { Conversations, Result, Session } from './store.ts';
import { Evidence } from './verify.ts';

export type Progress = (tool: ToolName, status: 'working' | 'done' | 'blocked' | 'uncertain') => void;
export type Hooks = {
  /** Genie was about to say something that no tool has said. */
  onDoubt?: (says: string, unproven: string[]) => void;
  /** Something went wrong that Genie has no words for. */
  onFault?: (error: unknown) => void;
  onSearch?: (args: SearchInput) => void; onCall?: (name: ToolName, recovery: boolean) => void; onHttp?: () => void; afterResponse?: (name: ToolName) => void };

// Every connection would compile the checks for all eight tools again, and there is one connection for each call.
// The tools don't change while this process runs, so each check is compiled once.
const ajv = new AjvJsonSchemaValidator();
const checks = new Map<string, ReturnType<typeof ajv.getValidator>>();
const once: Pick<AjvJsonSchemaValidator, 'getValidator'> = {
  getValidator<T>(schema: Parameters<typeof ajv.getValidator>[0]) {
    const key = JSON.stringify(schema);
    const check = checks.get(key) ?? ajv.getValidator<T>(schema);
    checks.set(key, check);
    return check as ReturnType<typeof ajv.getValidator<T>>;
  },
};

/** Servers whose tools have been listed. They don't change while this process runs, so nobody has to wait for the list again. */
const listed = new Set<string>();

/** The search takes "fries" for the beginning of "fried rice". Nobody here makes french fries, and that is what they have to hear. */
export const inFull = (args: Record<string, unknown>) => Object.fromEntries(Object.entries(args).map(([name, value]) => [name, ['with', 'with_any'].includes(name) && Array.isArray(value) ? value.map(word => (/^fries?$/i.test(word) ? 'french fries' : word)) : value]));
export class Gateway {
  private url: URL;
  private repo: Conversations;
  private session: Session;
  private version: number;
  private emit: Progress;
  private hooks?: Hooks;
  /** Everything that the tools have said through this gateway. */
  readonly evidence = new Evidence();

  constructor(port: number, repo: Conversations, session: Session, version: number, emit: Progress, hooks?: Hooks) {
    // Port supplied by our own bound HTTP listener, never a client URL, host header or model argument.
    this.url = new URL('http://127.0.0.1:' + port + '/mcp');
    this.repo = repo;
    this.session = session;
    this.version = version;
    this.emit = emit;
    this.hooks = hooks;
  }

  async call<K extends ToolName>(name: K, args: Record<string, unknown> = {}, guard: Guard = {}): Promise<Result<K>> {
    const parsed = tools[name].inputSchema.parse(name === 'search_restaurants' ? inFull(args) : args);
    const token = await this.repo.permit(this.session, this.version, name, parsed, guard);
    const client = new Client({ name: 'twiggy-genie', version: '1.0.0' },
      { versionNegotiation: { mode: { pin: '2026-07-28' } }, jsonSchemaValidator: once });
    const transport = new StreamableHTTPClientTransport(this.url, {
      authProvider: { token: async () => token }, requestInit: { redirect: 'error' },
      fetch: (url, init) => {
        this.hooks?.onHttp?.();
        return fetch(url, { ...init, signal: AbortSignal.timeout(8000), redirect: 'error' });
      },
    });
    this.emit(name, 'working');
    try {
      await client.connect(transport);
      if (!listed.has(this.url.href)) {
        const known = new Set((await client.listTools()).tools.map(tool => tool.name));
        if (Object.keys(tools).every(tool => known.has(tool))) listed.add(this.url.href);
      }
      this.hooks?.onCall?.(name, !!guard.recover);
      if (name === 'search_restaurants') this.hooks?.onSearch?.(parsed as SearchInput);
      toolCalled(name);
      const result = await client.callTool({ name, arguments: parsed }, { timeout: 10_000 });
      const data = result.structuredContent;
      if (result.isError) {
        const error = data as Record<string, unknown> | undefined;
        if (!error?.code || error.code === 'SERVICE_UNAVAILABLE') throw new Error('MCP unavailable');
        throw new Problem(String(error.code), 'Tool declined the request.', 409, error);
      }
      this.hooks?.afterResponse?.(name);
      const verified = tools[name].outputSchema.parse(data);
      this.evidence.learn(verified);
      this.emit(name, 'done');
      return verified as Result<K>;
    } catch (error) {
      this.emit(name, error instanceof Problem ? 'blocked' : 'uncertain');
      throw error;
    } finally {
      await client.close().catch(() => {});
      await this.repo.revoke(token);
    }
  }
}
