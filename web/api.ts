import type { Controller } from '../src/genie/controller.ts';
import type { publicProfile } from '../src/profile.ts';
export type Profile = ReturnType<typeof publicProfile>;
export type View = Awaited<ReturnType<Controller['snapshot']>>;
export type Tool = { tool: string; status: 'working' | 'done' | 'blocked' | 'uncertain' };

async function request(path: string, data?: object, method = data ? 'POST' : 'GET') {
  const response = await fetch('/api/' + path, {
    method, headers: { 'Content-Type': 'application/json', 'X-Twiggy-Web': '1' },
    body: data && JSON.stringify(data), redirect: 'error',
  });
  if (!response.ok) {
    if (response.status === 401 && path !== 'auth/login') throw new Error('SESSION');
    const code = (await response.json()).code;
    throw new Error(code === 'INVALID_LOGIN' ? 'Check your email and password.' :
      code === 'ACCOUNT_EXISTS' ? 'This email already has an account. Sign in instead.' :
      code === 'INVALID_INPUT' ? 'Check the information in each field.' : 'Could not complete this request.');
  }
  return response;
}
export async function api<T>(path: string, data?: object, method?: string): Promise<T> {
  const res = await request(path, data, method);
  return res.status === 204 ? undefined as T : res.json();
}
export async function streamTurn(text: string, version: number, onTool: (event: Tool) => void,
                                 onCart: (cart: View['cart']) => void, onReply: (text: string) => void) {
  const res = await request('genie/turn', { id: crypto.randomUUID(), text, version });
  const stream = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  let result: View | undefined;
  for (;;) {
    const { value, done } = await stream.read();
    if (done) break;
    buffer += value;
    const frames = buffer.split('\n\n');
    buffer = frames.pop()!;
    for (const frame of frames) {
      const [event, data] = frame.split('\n');
      if (!data?.startsWith('data: ')) continue;
      const body = JSON.parse(data.slice(6));
      if (event === 'event: tool') onTool(body);
      if (event === 'event: basket') onCart(body);
      if (event === 'event: reply') onReply(body.text);
      if (event === 'event: state') result = body;
    }
  }
  if (!result) throw new Error('CHECK_STATE');
  return result;
}
