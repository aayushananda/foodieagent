import { appendFileSync, mkdirSync } from 'node:fs';
import type { ModelRequest, Proposal } from './provider.ts';
import { Problem } from '../errors.ts';

const numeric = new Set(['count']);
/** Leaves out whatever says nothing, and reads a number that came as text. */
export function tidy(p: Proposal): Proposal {
  if (!p.args || typeof p.args !== 'object' || Array.isArray(p.args)) return p;
  return { name: p.name, args: clean(p.args) as Record<string, unknown> };
}
function clean(value: unknown, key = ''): unknown {
  if (Array.isArray(value)) return value.map(item => clean(item)).filter(item => item !== undefined && item !== '');
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, clean(v, k)]).filter(([, v]) => v !== undefined && v !== null && v !== '' && v !== false && !(Array.isArray(v) && !v.length)));
  }
  if (typeof value !== 'string') return value;
  const plain = value.trim();
  return numeric.has(key) && /^\d+$/.test(plain) ? Number(plain) : plain;
}

// Decode a single failed tool envelope. Never execute text, multiple calls,
// guessed IDs or a malformed mutation. The normal per-turn schema still applies.
export function decode(raw: string): Proposal | undefined {
  const text = raw.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/g,'');
  const wrapped = text.match(/^<function=([\w.]+)>?\s*(\{[\s\S]*\})>?\s*<\/function>$/) ??
    text.match(/^(?:functions\.)?(\w+)\s*\(\s*(\{[\s\S]*\})\s*\)$/) ??
    text.match(/^(?:<\|[^>]*\|>assistant\s+)?(?:to=)?functions\.(\w+)[^{}]*?(\{[\s\S]*\})\s*(?:<\|call\|>)?$/);
  try {
    let value = wrapped ? {name:wrapped[1],arguments:wrapped[2]} : JSON.parse(text);
    value = value.tool_calls ?? value;
    if (Array.isArray(value)) {
      if (value.length !== 1) return;
      value = value[0];
    }
    value = value.function ?? value;
    let args = value.arguments ?? value.parameters ?? value.args;
    if (typeof args === 'string') args = JSON.parse(args);
    if (typeof value.name !== 'string' || !args || typeof args !== 'object' || Array.isArray(args)) return;
    return tidy({name:value.name.replace(/^functions\./,''),args});
  } catch { return; }
}

export function failedCall(error: {message?:unknown; failed_generation?:unknown} | undefined, key:string, request:ModelRequest) {
  const raw = typeof error?.failed_generation === 'string' ? error.failed_generation.trim() : '';
  const proposal = decode(raw);
  const kind = proposal ? 'call' : !raw ? 'absent' : /[{}<>]|\bfunctions\./.test(raw) ? 'malformed' : 'text';
  const scrub = (value:unknown) => String(value ?? '').replaceAll(key,'[secret]')
    .replace(/(?:Bearer\s+\S+|(?:gsk_|sk-)[\w-]+|\b[\w.+-]+@[\w.-]+|[\w-]{32,}|\d{10,})/gi,'[private]').slice(0,3000);
  try {
    mkdirSync('.local',{recursive:true,mode:0o700});
    appendFileSync('.local/groq-failures.jsonl',JSON.stringify({
      at:Date.now(),kind,...(process.env.NODE_ENV!=='production' && {
        message:scrub(error?.message),failed_generation:scrub(raw),
      }),
    })+'\n',{mode:0o600,flush:true});
  } catch { console.warn('Could not write private Groq diagnostics.'); }
  if (proposal && request.functions.some(t=>t.name===proposal.name)) return proposal;
  throw new Problem('INVALID_CALL','One valid tool call required.');
}
