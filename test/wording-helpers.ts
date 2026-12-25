import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { harm } from '../scripts/live-requests.ts';
import { boxes, type Plan, type Request } from '../scripts/requests.ts';
import { again, everyone, parts } from './request-helpers.ts';

// About a thousand more ways to say what the boxes in scripts/requests.ts ask for. `wordings.txt` has a line for each: plain, casual
// or Hinglish, the sentence, and a plan of its own where the plan of its box doesn't fit.

const styles = { p: 'plain', c: 'casual', h: 'hinglish' } as const;
/** Every sentence of `wordings.txt`. */
export const wordings: Request[] = [];
let box = boxes[0]!;
for (const line of readFileSync(new URL('wordings.txt', import.meta.url), 'utf8').split('\n').filter(Boolean)) {
  if (line.startsWith('# ')) { box = boxes.find(({ field, way }) => `# ${field}, ${way}` === line)!; assert.ok(box, line); continue; }
  const [style, say, own] = line.split(' | ') as [keyof typeof styles, string, string?];
  const place = Object.keys(styles).indexOf(style);
  wordings.push({ id: `${box.field}, ${box.way}, ${styles[style]}`, box, style: styles[style], say, plan: own ? JSON.parse(own) as Plan : Array.isArray(box.plan) ? box.plan[place]! : box.plan } as Request);
}
const cannotChat = ({ answer }: { answer: { table: unknown; says: string } }) => !answer.table && /^Genie (?:can't chat right now|abhi chat nahi kar sakta)/.test(answer.says);

/** Each part is a file of its own, so that they can run at the same time. */
export function askInOtherWords(part: number) {
  const mine = wordings.filter(request => boxes.indexOf(request.box) % parts === part);
  const answers = (plans: (request: Request) => Plan[]) => again(new Map(mine.map(request => [request.say, plans(request)])));
  test(`a thousand other wordings get the same answers with the right plan, part ${part + 1} of ${parts}`, async () => {
    const { wrong, doubts } = await everyone(answers(({ plan }) => [structuredClone(plan)]), mine);
    assert.equal(wrong, '');
    assert.deepEqual(doubts, []);
  });
  test(`without the model they get a right answer or an honest one, part ${part + 1} of ${parts}`, async t => {
    const { wrong, answered } = await everyone(answers(() => []), mine, cannotChat);
    assert.equal(wrong, '');
    t.diagnostic(`${answered} of ${mine.length} were answered without the model`);
  });
  test(`a model that always changes something changes nothing that they haven't asked for, part ${part + 1} of ${parts}`, async () => {
    const changes = [{ do: 'add', dish: 'S1' }, { do: 'remove', line: 'B1' }, { do: 'empty' }, { do: 'swap', line: 'B1', dish: 'S2' }, { do: 'set', line: 'B1', count: 4 }, { do: 'more', line: 'B1' }, { do: 'order' }, { do: 'cancel', order: 'R1' }];
    const plans = new Map(mine.map((request, i) => [request, { name: 'change', args: changes[i % changes.length]! } as Plan]));
    const { wrong } = await everyone(answers(request => [plans.get(request)!, plans.get(request)!]), mine, undefined, harm);
    assert.equal(wrong, '');
  });
}
