import { randomUUID } from 'node:crypto';
import type { Controller } from '../src/genie/controller.ts';

type View = Awaited<ReturnType<Controller['snapshot']>>;
export class WebClient {
  origin: string;
  cookie = '';
  version = 0;
  tools: string[] = [];
  wire = '';
  onFrame?: (kind: string) => void;
  constructor(port: number) { this.origin = 'http://127.0.0.1:' + port; }
  async request(path: string, data?: object) {
    return fetch(this.origin + '/api/' + path, {
      method: data ? 'POST' : 'GET', redirect: 'error',
      headers: { 'Content-Type': 'application/json', 'X-Twiggy-Web': '1', Origin: this.origin, Cookie: this.cookie },
      body: data && JSON.stringify(data),
    });
  }
  async signup(profile: object = {}) {
    const credentials = { email: randomUUID() + '@example.test', password: randomUUID() };
    const res = await this.request('auth/signup', {
      ...credentials, address: 'Test location', city: 'Bengaluru', diet: 'veg', budget: 500, allergens: ['peanuts'], ...profile,
    });
    if (res.status !== 201 || !(await res.json()).signed_in) throw new Error('Signup failed');
    this.cookie = res.headers.get('set-cookie')!.split(';')[0]!;
    return credentials;
  }
  async read(): Promise<View> {
    const res = await this.request('genie');
    if (!res.ok) throw new Error('Snapshot failed ' + res.status);
    const snapshot = await res.json();
    this.version = snapshot.version;
    return snapshot;
  }
  async say(text: string, version = this.version, id: string = randomUUID()): Promise<View> {
    const res = await this.request('genie/turn', { version, text, id });
    let wire = '';
    const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
    let partial = '';
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      wire += chunk.value;
      const frames = (partial + chunk.value).split('\n\n');
      partial = frames.pop()!;
      for (const frame of frames) {
        if (frame.startsWith('event: ')) this.onFrame?.(frame.split('\n')[0]!.slice(7));
      }
    }
    this.wire = wire;
    this.tools = [];
    for (const block of wire.trim().split('\n\n')) {
      const [name, line] = block.split('\n');
      if (name?.startsWith(':')) continue;
      if (!line) break;
      const value = JSON.parse(line.slice(6));
      if (name === 'event: tool' && value.status === 'working') this.tools.push(value.tool);
      if (name === 'event: interrupted') throw new Error(value.code);
      if (name === 'event: state') {
        this.version = value.version;
        return value;
      }
    }
    throw new Error('Missing state ' + res.status);
  }
}
